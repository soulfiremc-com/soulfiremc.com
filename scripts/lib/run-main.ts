import { Runtime } from "effect";

/**
 * Runs a script's Effect program as the Node process entry point.
 *
 * This is a small stand-in for `NodeRuntime.runMain`, because the repository
 * does not depend on `@effect/platform-node`. A failure is logged with its
 * cause and sets a non-zero exit code. SIGINT and SIGTERM interrupt the program.
 */
export const runMain = Runtime.makeRunMain(({ fiber, teardown }) => {
  const interrupt = () => {
    fiber.interruptUnsafe(fiber.id);
  };
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  fiber.addObserver((exit) => {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
    teardown(exit, (code) => {
      process.exitCode = code;
    });
  });
});
