import { FetchHttpClient } from "effect/http";
import { Atom } from "effect/reactivity";

/**
 * The shared Effect runtime for React code. Function atoms built with
 * `websiteRuntime.fn` run their effects here, so components never call
 * `Effect.runPromise` themselves. Add browser services to this layer.
 * Tests replace the layer with `initialValues: [[websiteRuntime.layer, layer]]`.
 */
export const websiteRuntime = Atom.runtime(FetchHttpClient.layer);
