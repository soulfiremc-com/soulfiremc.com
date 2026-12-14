import { Client, GatewayIntentBits } from "discord.js";
import { Config, Console, Effect, FileSystem, Path } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { commandOutput } from "./lib/command";
import { runMain } from "./lib/run-main";
import { ScriptError, scriptError, tryPromise } from "./lib/script-error";

const downloadIcon = Effect.fn("downloadIcon")(function* (
  url: string,
  outputPath: string,
) {
  const response = yield* HttpClient.get(url);
  if (response.status < 200 || response.status >= 300) {
    return yield* scriptError(
      `Failed to download icon: HTTP ${response.status}`,
    );
  }
  const buffer = yield* response.arrayBuffer;
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.writeFile(outputPath, new Uint8Array(buffer));
});

const optimizeGif = Effect.fn("optimizeGif")(function* (filePath: string) {
  const tmpPath = `${filePath}.tmp.gif`;
  yield* commandOutput("ffmpeg", [
    "-y",
    "-i",
    filePath,
    "-filter_complex",
    "[0:v] fps=15,scale=128:128:flags=lanczos,split [a][b];[a] palettegen=max_colors=128:stats_mode=diff [p];[b][p] paletteuse=dither=bayer:bayer_scale=3",
    "-loop",
    "0",
    tmpPath,
  ]);
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.rename(tmpPath, filePath);
});

/** Logs in for the scope and destroys the client when the scope closes. */
const discordClient = Effect.fn("discordClient")(function* (token: string) {
  const client = yield* Effect.acquireRelease(
    Effect.sync(() => new Client({ intents: [GatewayIntentBits.Guilds] })),
    (discord) => Effect.promise(() => discord.destroy()),
  );
  yield* tryPromise(() => client.login(token));
  yield* Console.log(`Logged in as ${client.user?.tag}`);
  return client;
});

const saveGuildIcon = Effect.fn("saveGuildIcon")(function* (
  token: string,
  inviteCode: string,
  outputName: string,
  outputDir: string,
) {
  const path = yield* Path.Path;
  const client = yield* discordClient(token);
  yield* Console.log(`Fetching invite: ${inviteCode}`);
  const invite = yield* tryPromise(() => client.fetchInvite(inviteCode));

  if (!invite.guild) {
    return yield* scriptError(`No guild found for invite ${inviteCode}`);
  }

  const animated = invite.guild.icon?.startsWith("a_") ?? false;
  const extension = animated ? "gif" : "png";
  const iconUrl = invite.guild.iconURL({ size: 256, extension });
  if (!iconUrl) {
    return yield* scriptError(`No icon found for guild ${invite.guild.name}`);
  }

  const outputPath = path.join(outputDir, `${outputName}.${extension}`);
  yield* Console.log(
    `Downloading ${animated ? "animated " : ""}icon for ${invite.guild.name}...`,
  );
  yield* downloadIcon(iconUrl, outputPath);
  yield* Console.log(`Saved to ${outputPath}`);

  if (!animated) return yield* Effect.void;
  yield* Console.log("Optimizing GIF...");
  yield* optimizeGif(outputPath);
  return yield* Console.log("GIF optimized");
}, Effect.scoped);

const fetchDiscordIcons = Effect.fn("fetchDiscordIcons")(function* () {
  const token = yield* Config.String("DISCORD_TOKEN").pipe(
    Config.withDefault(""),
  );
  if (!token) {
    return yield* scriptError("DISCORD_TOKEN environment variable is required");
  }

  const [inviteCode, outputName] = process.argv.slice(2);
  if (inviteCode === undefined || outputName === undefined) {
    return yield* scriptError(
      "Usage: tsx scripts/fetch-discord-icons.ts <invite_code> <output_name>\nExample: tsx scripts/fetch-discord-icons.ts ravealts ravealts",
    );
  }

  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const outputDir = path.resolve("public", "accounts");
  yield* fs.makeDirectory(outputDir, { recursive: true });

  yield* saveGuildIcon(token, inviteCode, outputName, outputDir).pipe(
    Effect.mapError((error) =>
      ScriptError.make({
        message: `Error fetching ${inviteCode}: ${error.message}`,
        cause: error,
      }),
    ),
  );
  return yield* Console.log("Done!");
});

// oxlint-disable-next-line effecttsgo/strict-effect-provide -- The script entry point provides its HTTP client once.
runMain(fetchDiscordIcons().pipe(Effect.provide(FetchHttpClient.layer)));
