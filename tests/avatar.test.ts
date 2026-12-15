import assert from "node:assert/strict";
import test from "node:test";
import { Effect } from "effect";
import { getOwnAvatarUrl, getPublicAvatarUrl } from "@/lib/avatar";
import { fetchAvatar, getGravatarUrl } from "@/lib/avatar-proxy";
import { effectTest } from "./effect-test";
import { assertFails } from "./support/effect";
import { mockFetchScoped, mockHttpClient } from "./support/http";

const LEGACY_GRAVATAR =
  "https://www.gravatar.com/avatar/0bc83cb571cd1c50ba6f3e8a78ef1346?d=retro&s=160";

await test("public avatars never expose a value derived from the email", () => {
  const github = "https://avatars.githubusercontent.com/u/1?v=4";
  assert.equal(getPublicAvatarUrl(github, "u1"), github);
  for (const image of [
    LEGACY_GRAVATAR,
    "data:image/webp;base64,AAAA",
    "https://tracker.example/pixel.png",
    null,
  ]) {
    assert.equal(getPublicAvatarUrl(image, "u1"), "/api/avatar/u1");
  }
  assert.equal(getPublicAvatarUrl(null, "a/b"), "/api/avatar/a%2Fb");
});

await test("the user's own avatar keeps uploads and replaces stored Gravatar URLs", () => {
  const upload = "data:image/webp;base64,AAAA";
  assert.equal(getOwnAvatarUrl(upload, "u1"), upload);
  assert.equal(getOwnAvatarUrl(LEGACY_GRAVATAR, "u1"), "/api/avatar/u1");
  assert.equal(getOwnAvatarUrl(null, "u1"), "/api/avatar/u1");
  assert.equal(getOwnAvatarUrl(null, undefined), undefined);
});

effectTest("Gravatar URLs use the SHA-256 hash of the normalized email", () =>
  Effect.gen(function* () {
    const url = yield* getGravatarUrl(" MyEmailAddress@example.com ");
    // The example hash from Gravatar's email hashing guide.
    assert.equal(
      url,
      "https://www.gravatar.com/avatar/84059b07d4be67b806386c0aad8070a23f18836bbaae342275dc0a83414c32ee?d=404&s=160",
    );
  }),
);

const png = (bytes: number[]) =>
  new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/png" },
  });

effectTest(
  "avatars serve the Gravatar image when the email has one",
  () =>
    Effect.gen(function* () {
      const fetch = yield* mockFetchScoped(() =>
        Promise.resolve(png([1, 2, 3])),
      );
      const avatar = yield* fetchAvatar("user@example.com", "u1");
      assert.deepEqual(avatar, {
        body: new Uint8Array([1, 2, 3]),
        contentType: "image/png",
      });
      assert.equal(fetch.mock.callCount(), 1);
      assert.match(fetch.mock.calls[0]?.arguments[0] ?? "", /d=404/u);
    }),
  { layer: mockHttpClient },
);

effectTest(
  "avatars fall back to an image seeded by the user ID",
  () =>
    Effect.gen(function* () {
      const fetch = yield* mockFetchScoped((url) =>
        Promise.resolve(
          url.includes("d=404")
            ? new Response(null, { status: 404 })
            : png([4, 5]),
        ),
      );
      const avatar = yield* fetchAvatar("user@example.com", "u1");
      assert.deepEqual(avatar.body, new Uint8Array([4, 5]));

      const fallbackUrl = fetch.mock.calls[1]?.arguments[0] ?? "";
      assert.match(fallbackUrl, /d=retro&f=y/u);
      // The fallback hash is not the email hash.
      const emailUrl = fetch.mock.calls[0]?.arguments[0] ?? "";
      assert.notEqual(
        new URL(fallbackUrl).pathname,
        new URL(emailUrl).pathname,
      );
    }),
  { layer: mockHttpClient },
);

effectTest(
  "avatars reject responses that are not images",
  () =>
    Effect.gen(function* () {
      yield* mockFetchScoped(() =>
        Promise.resolve(
          new Response("<html>", { headers: { "content-type": "text/html" } }),
        ),
      );
      yield* assertFails(fetchAvatar("user@example.com", "u1"), {
        reason: "decode",
      });
    }),
  { layer: mockHttpClient },
);
