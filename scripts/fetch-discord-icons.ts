import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Client, GatewayIntentBits } from "discord.js";
import { Effect } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { printError, printLine } from "./lib/output";

const DISCORD_TOKEN = process.env["DISCORD_TOKEN"];

if (!DISCORD_TOKEN) {
  printError("Error: DISCORD_TOKEN environment variable is required");
  process.exit(1);
}

const [inviteArg, outputArg] = process.argv.slice(2);
if (inviteArg === undefined || outputArg === undefined) {
  printError(
    "Usage: tsx scripts/fetch-discord-icons.ts <invite_code> <output_name>",
  );
  printError("Example: tsx scripts/fetch-discord-icons.ts ravealts ravealts");
  process.exit(1);
}

const inviteCode: string = inviteArg;
const outputName: string = outputArg;
const OUTPUT_DIR = path.join(process.cwd(), "public", "accounts");

async function downloadIcon(url: string, outputPath: string): Promise<void> {
  const { status, buffer } = await Effect.runPromise(
    HttpClient.get(url).pipe(
      Effect.flatMap((response) =>
        Effect.map(response.arrayBuffer, (body) => ({
          status: response.status,
          buffer: body,
        })),
      ),
      Effect.provide(FetchHttpClient.layer),
    ),
  );
  if (status < 200 || status >= 300) {
    throw new Error(`Failed to download icon: HTTP ${status}`);
  }
  await writeFile(outputPath, Buffer.from(buffer));
}

async function optimizeGif(filePath: string): Promise<void> {
  const tmpPath = `${filePath}.tmp.gif`;
  execFileSync("ffmpeg", [
    "-y",
    "-i",
    filePath,
    "-filter_complex",
    "[0:v] fps=15,scale=128:128:flags=lanczos,split [a][b];[a] palettegen=max_colors=128:stats_mode=diff [p];[b][p] paletteuse=dither=bayer:bayer_scale=3",
    "-loop",
    "0",
    tmpPath,
  ]);
  const { rename } = await import("node:fs/promises");
  await rename(tmpPath, filePath);
}

async function main() {
  // Ensure output directory exists
  if (!existsSync(OUTPUT_DIR)) {
    await mkdir(OUTPUT_DIR, { recursive: true });
  }

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  await client.login(DISCORD_TOKEN);
  printLine(`Logged in as ${client.user?.tag}`);

  try {
    printLine(`Fetching invite: ${inviteCode}`);
    const invite = await client.fetchInvite(inviteCode);

    if (!invite.guild) {
      printError(`No guild found for invite ${inviteCode}`);
      process.exit(1);
    }

    const animated = invite.guild.icon?.startsWith("a_") ?? false;
    const extension = animated ? "gif" : "png";
    const iconUrl = invite.guild.iconURL({ size: 256, extension });
    if (!iconUrl) {
      printError(`No icon found for guild ${invite.guild.name}`);
      process.exit(1);
    }

    const outputPath = path.join(OUTPUT_DIR, `${outputName}.${extension}`);
    printLine(
      `Downloading ${animated ? "animated " : ""}icon for ${invite.guild.name}...`,
    );
    await downloadIcon(iconUrl, outputPath);
    printLine(`Saved to ${outputPath}`);

    if (animated) {
      printLine("Optimizing GIF...");
      await optimizeGif(outputPath);
      printLine("GIF optimized");
    }
  } catch (error) {
    printError(`Error fetching ${inviteCode}:`, error);
    process.exit(1);
  }

  await client.destroy();
  printLine("Done!");
}

try {
  await main();
} catch (error) {
  printError(error);
  process.exitCode = 1;
}
