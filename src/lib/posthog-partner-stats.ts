import type { Deferred } from "effect";
import { Config, ConfigProvider, Effect, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { HttpBody, HttpClientRequest } from "effect/http";
import { requestJson } from "@/lib/backend-http";
import { getCachedValue } from "@/lib/edge-cache";
import type {
  PartnerListStats,
  PartnerListStatsStatus,
} from "@/lib/partner-click-report";

/** The soulfiremc.com project in PostHog's EU region. */
const POSTHOG_QUERY_URL = "https://eu.posthog.com/api/projects/101553/query/";
const CACHE_KEY_BASE =
  "https://soulfiremc.com/__internal/cache/admin/v1/partner-list-stats";
const CACHE_TTL_SECONDS = 600;
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Per partner: sessions that saw a list containing it, the average card
 * position in those lists, and sessions that clicked its card in a list.
 * Only list cards send a `position`, so other partner links do not count.
 */
const PARTNER_LIST_STATS_QUERY = `
WITH views AS (
  SELECT
    arrayJoin(arrayDistinct(JSONExtract(toString(properties.partner_ids), 'Array(String)'))) AS partner_id,
    properties.$session_id AS session_id,
    indexOf(JSONExtract(toString(properties.partner_ids), 'Array(String)'), partner_id) AS position
  FROM events
  WHERE event = 'partner_list_viewed'
    AND timestamp >= toDateTime({start}) AND timestamp < toDateTime({end})
),
clicks AS (
  SELECT toString(properties.partner_id) AS partner_id, uniq(properties.$session_id) AS click_sessions
  FROM events
  WHERE event = 'outbound_link_clicked'
    AND properties.partner_id IS NOT NULL
    AND properties.position IS NOT NULL
    AND timestamp >= toDateTime({start}) AND timestamp < toDateTime({end})
  GROUP BY partner_id
)
SELECT v.partner_id, uniq(v.session_id), avg(v.position), any(c.click_sessions)
FROM views v
LEFT JOIN clicks c ON c.partner_id = v.partner_id
GROUP BY v.partner_id
LIMIT 1000
`;

const queryResponseSchema = Schema.Struct({
  results: Schema.Array(
    Schema.Tuple([
      Schema.String,
      Schema.Finite,
      Schema.NullOr(Schema.Finite),
      Schema.NullOr(Schema.Finite),
    ]),
  ),
});

const cachedStatsSchema = Schema.Array(
  Schema.Struct({
    partnerId: Schema.String,
    listViews: Schema.Finite,
    listClicks: Schema.Finite,
    averagePosition: Schema.NullOr(Schema.Finite),
  }),
);

const readApiKey = Config.String("POSTHOG_QUERY_API_KEY").pipe(
  Config.withDefault(""),
  Effect.provideService(
    ConfigProvider.ConfigProvider,
    ConfigProvider.fromEnv(),
  ),
  Effect.orElseSucceed(() => ""),
);

const queryRequestSchema = Schema.fromJsonString(
  Schema.Struct({
    query: Schema.Struct({
      kind: Schema.Literal("HogQLQuery"),
      query: Schema.String,
      values: Schema.Struct({ start: Schema.String, end: Schema.String }),
    }),
  }),
);

const loadListStats = Effect.fn("PartnerClicks.posthogListStats")(function* (
  apiKey: string,
  startDay: string,
  endDay: string,
) {
  const body = yield* Schema.encodeEffect(queryRequestSchema)({
    query: {
      kind: "HogQLQuery",
      query: PARTNER_LIST_STATS_QUERY,
      values: { start: `${startDay} 00:00:00`, end: `${endDay} 00:00:00` },
    },
  });
  const response = yield* requestJson(
    HttpClientRequest.post(POSTHOG_QUERY_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
      body: HttpBody.text(body, "application/json"),
    }),
    queryResponseSchema,
    { timeoutMs: REQUEST_TIMEOUT_MS, retries: 0 },
  );
  return response.results.map(
    ([
      partnerId,
      listViews,
      averagePosition,
      listClicks,
    ]): PartnerListStats => ({
      partnerId,
      listViews,
      listClicks: listClicks ?? 0,
      averagePosition,
    }),
  );
});

/**
 * Reads list views and list clicks per partner from PostHog for the UTC days
 * from `startDay` up to, but not including, `endDay`. PostHog only sees
 * visitors who answered the consent banner, so these numbers are a sample.
 * A missing key or a failed query leaves the stats out instead of failing
 * the report.
 */
export const getPartnerListStats = Effect.fn("PartnerClicks.listStats")(
  function* (
    startDay: string,
    endDay: string,
  ): Effect.fn.Return<
    {
      status: PartnerListStatsStatus;
      stats: readonly PartnerListStats[];
    },
    never,
    HttpClient.HttpClient
  > {
    const apiKey = yield* readApiKey;
    if (!apiKey) {
      return { status: "not_configured", stats: [] };
    }
    const stats = yield* getCachedValue({
      cacheKey: `${CACHE_KEY_BASE}/${startDay}/${endDay}`,
      load: loadListStats(apiKey, startDay, endDay).pipe(
        Effect.orElseSucceed(() => null),
      ),
      // A Worker request cannot await work owned by another request.
      pendingLoads: new Map<
        string,
        Deferred.Deferred<readonly PartnerListStats[] | null>
      >(),
      successTtlSeconds: CACHE_TTL_SECONDS,
      negativeTtlSeconds: 60,
      schema: cachedStatsSchema,
    });
    return stats === null
      ? { status: "unavailable", stats: [] }
      : { status: "ok", stats };
  },
);
