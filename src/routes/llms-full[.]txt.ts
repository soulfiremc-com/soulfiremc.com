import { createFileRoute } from "@tanstack/react-router";
import { Effect } from "effect";
import { importDocsModule } from "@/lib/content-workflows";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import { absoluteUrl, siteName } from "@/lib/site";

const textHeaders = { "Content-Type": "text/plain; charset=utf-8" };

const preamble = [
  `# ${siteName} documentation`,
  `This file holds every ${siteName} guide page as Markdown. The HTTP API reference is not included. Read the OpenAPI spec at ${absoluteUrl("/sf-openapi.json")} or the endpoint list in ${absoluteUrl("/llms.txt")} instead.`,
].join("\n\n");

export const Route = createFileRoute("/llms-full.txt")({
  server: {
    handlers: {
      HEAD: () => new Response(null, { headers: textHeaders }),
      GET: ({ request }) =>
        runWebsiteEffect(
          Effect.gen(function* () {
            const { fullLLMText } = yield* importDocsModule(
              () => import("@/lib/get-llm-text"),
            );
            const text = yield* fullLLMText;
            return new Response(`${preamble}\n\n${text}`, {
              headers: textHeaders,
            });
          }),
          request.signal,
        ),
    },
  },
});
