import { NodeCrypto, NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import type { Digest } from "effect/crypto";

/** The Node file system, path, child process and digest services for scripts. */
export const scriptLayer = Layer.merge(
  NodeServices.layer,
  NodeCrypto.layerDigest,
);

/**
 * Runs a script's Effect program as the Node process entry point with
 * `scriptLayer`. A failure is logged with its cause and sets a non-zero exit
 * code. SIGINT and SIGTERM interrupt the program.
 */
export function runMain<A, E>(
  program: Effect.Effect<A, E, NodeServices.NodeServices | Digest.Digest>,
) {
  NodeRuntime.runMain(program.pipe(Effect.provide(scriptLayer)));
}
