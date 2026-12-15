import { Result, Schema } from "effect";
import type { Plugin } from "vite";

const link = Schema.decodeUnknownResult(Schema.NonEmptyString);

/** Validate Vite's resolved values once, before compiling either side of the app. */
export function publicLinks(): Plugin {
  return {
    name: "soulfire:public-links",
    buildStart() {
      const { env } = this.environment.config;
      for (const name of ["VITE_DISCORD_LINK", "VITE_GITHUB_LINK"] as const) {
        if (Result.isFailure(link(env[name]))) {
          this.error(`Environment variable ${name} is not defined.`);
        }
      }
    },
  };
}
