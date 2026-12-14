import { Config, Console, Effect } from "effect";
import { FetchHttpClient, HttpBody, HttpClient } from "effect/http";
import { runMain } from "./lib/run-main";
import {
  decodeJson,
  encodeJson,
  encodePrettyJson,
  scriptError,
} from "./lib/script-error";

const metadata = [
  {
    key: "verified_account",
    name: "SoulFire Account",
    description: "Has a verified SoulFire account",
    type: 7, // boolean_equal
  },
  {
    key: "email_verified",
    name: "Email Verified",
    description: "Has a verified email address",
    type: 7, // boolean_equal
  },
  {
    key: "account_created",
    name: "Account Created",
    description: "Account creation date",
    type: 6, // datetime_greater_than_or_equal
  },
];

const optionalEnv = (name: string) =>
  Config.String(name).pipe(Config.withDefault(""));

const registerDiscordMetadata = Effect.fn("registerDiscordMetadata")(
  function* () {
    const botToken = yield* optionalEnv("DISCORD_BOT_TOKEN");
    const clientId = yield* optionalEnv("DISCORD_CLIENT_ID");
    if (!botToken || !clientId) {
      return yield* scriptError(
        "DISCORD_BOT_TOKEN and DISCORD_CLIENT_ID environment variables are required",
      );
    }

    const requestBody = yield* encodeJson(metadata);
    const response = yield* HttpClient.put(
      `https://discord.com/api/v10/applications/${clientId}/role-connections/metadata`,
      {
        headers: { Authorization: `Bot ${botToken}` },
        body: HttpBody.text(requestBody, "application/json"),
      },
    );
    const body = yield* response.text;

    if (response.status < 200 || response.status >= 300) {
      return yield* scriptError(
        `Failed to register metadata: ${response.status} ${body}`,
      );
    }

    const registered = yield* decodeJson(body).pipe(
      Effect.flatMap(encodePrettyJson),
    );
    return yield* Console.log("Metadata registered successfully:", registered);
  },
);

// oxlint-disable-next-line effecttsgo/strict-effect-provide -- The script entry point provides its HTTP client once.
runMain(registerDiscordMetadata().pipe(Effect.provide(FetchHttpClient.layer)));
