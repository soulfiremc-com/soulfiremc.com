import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";

/** A random UUID from Web Crypto, for keys that no other test or run shares. */
export const randomUuid = SecureRandom.SecureRandom.pipe(
  Effect.flatMap((random) => random.uuidV4()),
);
