import { Generator, getConfig } from "@tanstack/router-generator";
import { Effect, FileSystem, Path } from "effect";
import { runMain } from "./lib/run-main";
import { tryPromise } from "./lib/script-error";

const registrationSnippet = `
import type { getRouter } from './router.tsx'
declare module '@tanstack/react-start' {
  interface Register {
    ssr: true
    router: Awaited<ReturnType<typeof getRouter>>
  }
}
`;

const generateRoutes = Effect.fn("generateRoutes")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve();
  const generator = new Generator({ config: getConfig(), root });
  yield* tryPromise(() => generator.run());

  const routeTreePath = path.join(root, "src/routeTree.gen.ts");
  const generated = (yield* fs.readFileString(routeTreePath)).replace(
    registrationSnippet,
    "",
  );
  yield* fs.writeFileString(
    routeTreePath,
    `${generated}${registrationSnippet}`,
  );
});

runMain(generateRoutes());
