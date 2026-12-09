import { eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { ExternalRequestError, requestBytes } from "@/lib/backend-http";
import { db } from "@/lib/db";
import { user } from "@/lib/db/auth-schema";

const AVATAR_SIZE = 160;

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class AvatarLookupError extends Schema.TaggedError<
  AvatarLookupError,
  { readonly brand: unique symbol }
>()("AvatarLookupError", { cause: Schema.Unknown }) {}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** Gravatar's avatar URL for an email address, hashed as Gravatar requires. */
export async function getGravatarUrl(email: string) {
  const hash = await sha256Hex(email.trim().toLowerCase());
  return `https://www.gravatar.com/avatar/${hash}?d=404&s=${AVATAR_SIZE}`;
}

/**
 * A generated avatar seeded by the user ID. `f=y` makes Gravatar return the
 * default image even if the hash happens to match an account.
 */
export async function getGeneratedAvatarUrl(userId: string) {
  const hash = await sha256Hex(`soulfire-user:${userId}`);
  return `https://www.gravatar.com/avatar/${hash}?d=retro&f=y&s=${AVATAR_SIZE}`;
}

const fetchImage = (url: string) =>
  requestBytes(url, { maxBytes: 1024 * 1024 }).pipe(
    Effect.flatMap(({ body, contentType }) =>
      contentType?.startsWith("image/")
        ? Effect.succeed({ body, contentType })
        : Effect.fail(
            ExternalRequestError.make({
              url,
              reason: "decode",
              retryable: false,
            }),
          ),
    ),
  );

const isNotFound = (error: ExternalRequestError) =>
  error.reason === "status" && error.status === 404;

/** Loads the Gravatar for an email, or a generated avatar when it has none. */
export const fetchAvatar = Effect.fn("Avatar.fetch")(function* (
  email: string,
  userId: string,
) {
  const gravatarUrl = yield* Effect.promise(() => getGravatarUrl(email));
  return yield* fetchImage(gravatarUrl).pipe(
    Effect.catchIf(isNotFound, () =>
      Effect.promise(() => getGeneratedAvatarUrl(userId)).pipe(
        Effect.flatMap(fetchImage),
      ),
    ),
  );
});

/** Loads a user's avatar. Succeeds with `null` for an unknown user. */
export const loadAvatar = Effect.fn("Avatar.load")(function* (userId: string) {
  const row = yield* Effect.tryPromise({
    try: () =>
      db
        .select({ email: user.email })
        .from(user)
        .where(eq(user.id, userId))
        .get(),
    catch: (cause) => AvatarLookupError.make({ cause }),
  });
  if (!row) return null;
  return yield* fetchAvatar(row.email, userId);
});
