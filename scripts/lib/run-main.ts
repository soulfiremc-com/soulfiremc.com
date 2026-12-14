import { NodeCrypto, NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import type { Digest } from "effect/crypto";
import { FetchHttpClient, type HttpClient } from "effect/http";

/** The Node file system, path, child process, digest and HTTP client services for scripts. */
export const scriptLayer = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layerDigest,
  FetchHttpClient.layer,
);

/**
 * Runs a script's Effect program as the Node process entry point with
 * `scriptLayer`. A failure is logged with its cause and sets a non-zero exit
 * code. SIGINT and SIGTERM interrupt the program.
 */
export function runMain<A, E>(
  program: Effect.Effect<
    A,
    E,
    NodeServices.NodeServices | Digest.Digest | HttpClient.HttpClient
  >,
) {
  NodeRuntime.runMain(program.pipe(Effect.provide(scriptLayer)));
}
