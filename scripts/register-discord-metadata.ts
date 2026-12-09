import { Effect } from "effect";
import { FetchHttpClient, HttpBody, HttpClient } from "effect/http";
import { printError, printLine } from "./lib/output";

const DISCORD_BOT_TOKEN = process.env["DISCORD_BOT_TOKEN"];
const DISCORD_CLIENT_ID = process.env["DISCORD_CLIENT_ID"];

if (!DISCORD_BOT_TOKEN || !DISCORD_CLIENT_ID) {
  printError(
    "Error: DISCORD_BOT_TOKEN and DISCORD_CLIENT_ID environment variables are required",
  );
  process.exit(1);
}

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

async function main() {
  const { status, body } = await Effect.runPromise(
    HttpClient.put(
      `https://discord.com/api/v10/applications/${DISCORD_CLIENT_ID}/role-connections/metadata`,
      {
        headers: { Authorization: `Bot ${DISCORD_BOT_TOKEN}` },
        body: HttpBody.text(JSON.stringify(metadata), "application/json"),
      },
    ).pipe(
      Effect.flatMap((response) =>
        Effect.map(response.text, (text) => ({
          status: response.status,
          body: text,
        })),
      ),
      Effect.provide(FetchHttpClient.layer),
    ),
  );

  if (status < 200 || status >= 300) {
    printError(`Failed to register metadata: ${status} ${body}`);
    process.exit(1);
  }

  printLine(
    "Metadata registered successfully:",
    JSON.stringify(JSON.parse(body), null, 2),
  );
}

try {
  await main();
} catch (error) {
  printError(error);
  process.exitCode = 1;
}
