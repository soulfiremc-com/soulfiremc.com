import { createFileRoute } from "@tanstack/react-router";
import { Effect } from "effect";
import { DocsOgImage } from "@/components/og/soulfire";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import { createOgImageResponse, soulfireLogoDataUri } from "@/lib/og-image";
import { loadDocsSource } from "@/lib/source";

export const Route = createFileRoute("/og/docs/image.webp")({
  server: {
    handlers: {
      GET: ({ request }) =>
        runWebsiteEffect(
          loadDocsSource.pipe(
            Effect.map((source) => {
              const page = source.getPage([]);
              return createOgImageResponse(
                <DocsOgImage
                  title={page?.data.title ?? "Docs"}
                  description={page?.data.description}
                  logoSrc={soulfireLogoDataUri}
                />,
              );
            }),
          ),
          request.signal,
        ),
    },
  },
});
