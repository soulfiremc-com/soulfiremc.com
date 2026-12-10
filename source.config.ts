import { defineConfig } from "fumadocs-mdx/config";
import { remarkMdxMermaid } from "fumadocs-core/mdx-plugins";
import { codeColorReplacements, codeThemes } from "./src/lib/code-theme";
import { remarkSdkRelease } from "./src/lib/docs/remark-sdk-release";

export default defineConfig({
  mdxOptions: {
    // Keep public image paths so `Image` finds their size and optimized
    // variants in the static image manifest. Imports become hashed URLs.
    remarkImageOptions: { useImport: false },
    remarkPlugins: [remarkSdkRelease, remarkMdxMermaid],
    rehypeCodeOptions: {
      themes: codeThemes,
      colorReplacements: codeColorReplacements,
      inline: "tailing-curly-colon",
    },
  },
});
