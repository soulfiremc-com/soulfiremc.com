import type { Deferred } from "effect";
import { Config, ConfigProvider, Effect, Schema, Result } from "effect";
import {
  FetchHttpClient,
  HttpBody,
  HttpClient,
  HttpClientRequest,
} from "effect/http";
import { AsyncLocalStorage } from "node:async_hooks";
import { requestJson, requestVoid } from "@/lib/backend-http";
import { getCachedValue } from "@/lib/edge-cache";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class DiscordRequestError extends Schema.TaggedError<
  DiscordRequestError,
  { readonly brand: unique symbol }
>()("DiscordRequestError", { cause: Schema.Unknown }) {}

const DISCORD_API_BASE = "https://discord.com/api/v10";
const DISCORD_INVITE_URL_PATTERN =
  /(?:discord\.gg\/|discord\.com\/invite\/)([a-zA-Z0-9-]+)/iu;
const RAW_DISCORD_INVITE_CODE_PATTERN = /^[a-zA-Z0-9-]+$/u;
const DISCORD_CACHE_KEY_BASE =
  "https://soulfiremc.com/__internal/cache/discord/v1";
const DISCORD_INVITE_CACHE_TTL_SECONDS = 10 * 60;
const DISCORD_INVITE_RESOLUTION_CACHE_TTL_SECONDS = 24 * 60 * 60;
const DISCORD_NEGATIVE_CACHE_TTL_SECONDS = 60;
const DISCORD_REQUEST_TIMEOUT_MS = 5000;

const discordOAuthTokensSchema = Schema.Struct({
  access_token: Schema.String,
  token_type: Schema.String,
  expires_in: Schema.Finite,
  refresh_token: Schema.String,
  scope: Schema.String,
});
const discordUserSchema = Schema.Struct({
  id: Schema.String,
  username: Schema.String,
  discriminator: Schema.String,
  avatar: Schema.NullOr(Schema.String),
});
const discordInviteSchema = Schema.Struct({
  code: Schema.String,
  guild: Schema.optionalKey(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      icon: Schema.NullOr(Schema.String),
      description: Schema.NullOr(Schema.String),
    }),
  ),
  approximate_member_count: Schema.optionalKey(Schema.Finite),
  approximate_presence_count: Schema.optionalKey(Schema.Finite),
});

export type DiscordInviteResponse = typeof discordInviteSchema.Type;

const linkedRoleMetadataSchema = Schema.Struct({
  platform_name: Schema.String,
  platform_username: Schema.NullOr(Schema.String),
  metadata: Schema.Record(
    Schema.String,
    Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]),
  ),
});
const encodeLinkedRoleMetadata = Schema.encodeEffect(
  Schema.fromJsonString(linkedRoleMetadataSchema),
);

type LinkedRoleMetadata = typeof linkedRoleMetadataSchema.Type;

function createLookupScope() {
  return {
    resolutions: new Map<string, Deferred.Deferred<string | null>>(),
    invites: new Map<string, Deferred.Deferred<DiscordInviteResponse | null>>(),
  };
}

const lookupStorage = new AsyncLocalStorage<
  ReturnType<typeof createLookupScope>
>();

// Workers cannot share pending I/O between requests. Only completed cache
// entries may be shared; coalesce lookups within the current request instead.
export function runWithDiscordLookupScope<T>(callback: () => T): T {
  return lookupStorage.run(createLookupScope(), callback);
}

/** Reads an optional Worker variable. A missing or invalid value is empty. */
export function readEnvString(name: string) {
  return Config.String(name).pipe(
    Config.withDefault(""),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv(),
    ),
    Effect.orElseSucceed(() => ""),
  );
}

export const exchangeDiscordCodeEffect = Effect.fn("exchangeDiscordCode")(
  function* (code: string, redirectUri: string) {
    const clientId = yield* readEnvString("DISCORD_CLIENT_ID");
    const clientSecret = yield* readEnvString("DISCORD_CLIENT_SECRET");
    return yield* requestJson(
      HttpClientRequest.post(`${DISCORD_API_BASE}/oauth2/token`, {
        body: HttpBody.urlParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
        }),
      }),
      discordOAuthTokensSchema,
    );
  },
);

export function getDiscordUserEffect(accessToken: string) {
  return requestJson(
    HttpClientRequest.get(`${DISCORD_API_BASE}/users/@me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
    discordUserSchema,
  );
}

export const pushLinkedRoleMetadataEffect = Effect.fn("pushLinkedRoleMetadata")(
  function* (accessToken: string, metadata: LinkedRoleMetadata) {
    const appId = yield* readEnvString("DISCORD_CLIENT_ID");
    const body = yield* encodeLinkedRoleMetadata(metadata);
    return yield* requestVoid(
      HttpClientRequest.put(
        `${DISCORD_API_BASE}/users/@me/applications/${appId}/role-connection`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          body: HttpBody.text(body, "application/json"),
        },
      ),
    );
  },
);

function normalizeInviteUrl(url: string): string | null {
  return Result.try(() => new URL(url).toString()).pipe(
    Result.getOrElse(() => null),
  );
}

function getDiscordCacheKey(namespace: string, key: string): string {
  return `${DISCORD_CACHE_KEY_BASE}/${namespace}/${encodeURIComponent(key)}`;
}

function followInviteRedirects(initialUrl: string, maxRedirects: number) {
  return Effect.gen(function* () {
    // Each scoped request closes its response body once the headers are read.
    const client = yield* HttpClient.HttpClient.pipe(
      Effect.map(HttpClient.withScope),
    );
    let currentUrl = initialUrl;
    for (let step = 0; step < maxRedirects; step++) {
      const resolvedCode = extractInviteCode(currentUrl);
      if (resolvedCode !== currentUrl) return resolvedCode;

      const response = yield* Effect.scoped(client.get(currentUrl));
      const location = response.headers["location"];
      if (response.status < 300 || response.status >= 400 || !location)
        return null;
      const from = currentUrl;
      currentUrl = yield* Effect.try({
        try: () => new URL(location, from).toString(),
        catch: (cause) => DiscordRequestError.make({ cause }),
      });
    }
    const finalCode = extractInviteCode(currentUrl);
    return finalCode !== currentUrl ? finalCode : null;
  }).pipe(
    // Inspect each redirect instead of letting fetch follow it.
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
    Effect.timeoutOrElse({
      duration: DISCORD_REQUEST_TIMEOUT_MS,
      orElse: () => Effect.succeed(null),
    }),
    Effect.orElseSucceed(() => null),
  );
}

export function resolveDiscordInviteCodeEffect(
  inviteUrlOrCode: string,
  maxRedirects = 5,
) {
  const directCode = extractInviteCode(inviteUrlOrCode);
  if (
    directCode !== inviteUrlOrCode ||
    RAW_DISCORD_INVITE_CODE_PATTERN.test(inviteUrlOrCode)
  ) {
    return Effect.succeed(directCode);
  }
  const initialUrl = normalizeInviteUrl(inviteUrlOrCode);
  if (!initialUrl) return Effect.succeed(null);

  return getCachedValue({
    cacheKey: getDiscordCacheKey(
      "invite-resolution",
      `${maxRedirects}:${initialUrl}`,
    ),
    negativeTtlSeconds: DISCORD_NEGATIVE_CACHE_TTL_SECONDS,
    load: followInviteRedirects(initialUrl, maxRedirects),
    pendingLoads:
      lookupStorage.getStore()?.resolutions ??
      new Map<string, Deferred.Deferred<string | null>>(),
    successTtlSeconds: DISCORD_INVITE_RESOLUTION_CACHE_TTL_SECONDS,
    schema: Schema.String,
  });
}

export const fetchDiscordInviteEffect = Effect.fn("fetchDiscordInvite")(
  function* (inviteUrlOrCode: string) {
    const inviteCode = yield* resolveDiscordInviteCodeEffect(inviteUrlOrCode);
    if (!inviteCode) return null;

    return yield* getCachedValue({
      cacheKey: getDiscordCacheKey("invite", inviteCode),
      negativeTtlSeconds: DISCORD_NEGATIVE_CACHE_TTL_SECONDS,
      load: Effect.gen(function* () {
        const token = yield* readEnvString("DISCORD_BOT_TOKEN");
        return yield* requestJson(
          HttpClientRequest.get(
            `${DISCORD_API_BASE}/invites/${inviteCode}?with_counts=true`,
            { headers: token ? { Authorization: `Bot ${token}` } : {} },
          ),
          discordInviteSchema,
        );
      }).pipe(Effect.orElseSucceed(() => null)),
      pendingLoads:
        lookupStorage.getStore()?.invites ??
        new Map<string, Deferred.Deferred<DiscordInviteResponse | null>>(),
      successTtlSeconds: DISCORD_INVITE_CACHE_TTL_SECONDS,
      schema: discordInviteSchema,
    });
  },
);

/** Extract the invite code from discord.gg and discord.com/invite URLs. */
export function extractInviteCode(url: string): string {
  return DISCORD_INVITE_URL_PATTERN.exec(url)?.[1] ?? url;
}
