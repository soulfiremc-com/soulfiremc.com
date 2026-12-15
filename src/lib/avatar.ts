import { Result } from "effect";

const ALLOWED_AVATAR_HOSTNAMES = new Set([
  "avatars.githubusercontent.com",
  "cdn.discordapp.com",
  "github.com",
  "media.discordapp.net",
]);

// Accounts created before the avatar proxy stored a Gravatar URL with an
// email hash in `user.image`.
const GRAVATAR_HOSTNAMES = new Set(["www.gravatar.com", "gravatar.com"]);

function parseUrl(value: string): URL | null {
  return Result.try(() => new URL(value)).pipe(Result.getOrElse(() => null));
}

function isAllowedRemoteAvatarUrl(value: string) {
  const url = parseUrl(value);
  return (
    url !== null &&
    (url.protocol === "https:" || url.protocol === "http:") &&
    ALLOWED_AVATAR_HOSTNAMES.has(url.hostname)
  );
}

function isGravatarUrl(value: string) {
  const url = parseUrl(value);
  return url !== null && GRAVATAR_HOSTNAMES.has(url.hostname);
}

/**
 * Our server looks up the user's Gravatar, so pages never contain a value
 * derived from their email address.
 */
export function getAvatarProxyPath(userId: string) {
  return `/api/avatar/${encodeURIComponent(userId)}`;
}

/** The avatar other visitors see. Only known image hosts pass through. */
export function getPublicAvatarUrl(
  image: string | null | undefined,
  userId: string,
) {
  return image && isAllowedRemoteAvatarUrl(image)
    ? image
    : getAvatarProxyPath(userId);
}

/** The signed-in user's own avatar, including an image they uploaded. */
export function getOwnAvatarUrl(
  image: string | null | undefined,
  userId: string | undefined,
) {
  if (image && !isGravatarUrl(image)) return image;
  return userId ? getAvatarProxyPath(userId) : undefined;
}
