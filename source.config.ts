import { defineConfig } from "fumadocs-mdx/config";
import { createShikiHighlighter } from "fumadocs-core/highlight/shiki";
import { rehypeCodeFromHighlighter } from "fumadocs-core/mdx-plugins/rehype-code.core";
import { createHighlighter } from "shiki";
import { remarkMdxMermaid } from "fumadocs-core/mdx-plugins";
import { codeColorReplacements, codeThemes } from "./src/lib/code-theme";
import { remarkSdkRelease } from "./src/lib/docs/remark-sdk-release";

export default defineConfig({
  mdxOptions: {
    // Keep public image paths so `Image` finds their size and optimized
    // variants in the static image manifest. Imports become hashed URLs.
    remarkImageOptions: { useImport: false },
    remarkPlugins: [remarkSdkRelease, remarkMdxMermaid],
    rehypeCodeOptions: false,
    rehypePlugins: [
      // Match the high-contrast palette of our interactive samples.
      () =>
        rehypeCodeFromHighlighter(
          ({ transformers }) =>
            createShikiHighlighter(
              () => createHighlighter({ themes: [], langs: [] }),
              {
                themes: codeThemes,
                colorReplacements: codeColorReplacements,
                defaultColor: false,
                transformers,
              },
            ),
          { inline: "tailing-curly-colon" },
        ),
    ],
  },
});
