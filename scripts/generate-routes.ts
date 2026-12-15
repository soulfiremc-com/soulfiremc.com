import { Generator, getConfig } from "@tanstack/router-generator";
import { Effect, Path } from "effect";
import { runMain } from "./lib/run-main";
import { tryPromise } from "./lib/script-error";

// Match the footer the TanStack Start Vite plugin writes during builds, so both
// generators write the same file. The generator puts a blank line between footer
// items, so the footer is one item.
const routeTreeFileFooter = [
  [
    "import type { getRouter } from './router.tsx'",
    "import type { createStart } from '@tanstack/react-start'",
    "declare module '@tanstack/react-start' {",
    "  interface Register {",
    "    ssr: true",
    "    router: Awaited<ReturnType<typeof getRouter>>",
    "  }",
    "}",
  ].join("\n"),
];

const generateRoutes = Effect.fn("generateRoutes")(function* () {
  const path = yield* Path.Path;
  const root = path.resolve();
  const generator = new Generator({
    config: getConfig({ routeTreeFileFooter }),
    root,
  });
  yield* tryPromise(() => generator.run());
});

runMain(generateRoutes());
