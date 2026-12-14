import { translate } from "@/lib/messages";
import { isLocale, localizePath } from "@/lib/i18n";
import { createFileRoute } from "@tanstack/react-router";
import { Effect } from "effect";
import { DocsOgImage } from "@/components/og/soulfire";
import { stripOgSuffix } from "@/lib/og";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import { createOgImageResponse, soulfireLogoDataUri } from "@/lib/og-image";
import { loadDocsSource } from "@/lib/source";

export const Route = createFileRoute("/og/docs/{$}/image.webp")({
  server: {
    handlers: {
      GET: ({ params, request }) =>
        runWebsiteEffect(
          Effect.gen(function* () {
            const slugs = params._splat?.split("/").filter(Boolean) ?? [];
            const source = yield* loadDocsSource;
            const locale = isLocale(slugs[0]) ? slugs[0] : "en";
            if (isLocale(slugs[0])) slugs.shift();
            const page = source.getPage(stripOgSuffix(slugs), locale);

            if (!page) return new Response(null, { status: 404 });

            return createOgImageResponse(
              <DocsOgImage
                title={page.data.title}
                description={page.data.description}
                slugs={page.slugs}
                section={
                  page.slugs.length === 0
                    ? translate(locale, "common.documentation")
                    : page.slugs[0] === "start-here"
                      ? translate(locale, "docs.getStarted")
                      : undefined
                }
                siteLabel={`soulfiremc.com${localizePath("/docs", locale)}`}
                logoSrc={soulfireLogoDataUri}
              />,
            );
          }),
          request.signal,
        ),
    },
  },
});
