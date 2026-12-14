import assert from "node:assert/strict";
import test from "node:test";
import { Effect, Exit } from "effect";
import { type AsyncResult, type Atom, AtomRegistry } from "effect/reactivity";
import {
  authErrorCause,
  passwordSignInAtom,
  reportedAuthMutationAtom,
} from "@/lib/auth/auth-action";
import { deleteImageAtom, uploadImageAtom } from "@/lib/auth/image-actions";

function run<A, E, Arg>(
  atom: Atom.Writable<AsyncResult.AsyncResult<A, E>, Arg>,
  arg: Arg,
) {
  const registry = AtomRegistry.make();
  registry.mount(atom);
  registry.set(atom, arg);
  return Effect.runPromiseExit(
    AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true }),
  );
}

/** Better Auth errors carry their code in `error.code`. */
function authFailure(code: string) {
  return Object.assign(new Error(code), { error: { code } });
}

const file = (name: string) => new File(["image"], name, { type: "image/png" });

await test("an unverified email continues to verification", async () => {
  const events: string[] = [];
  const exit = await run(passwordSignInAtom, {
    signIn: () => Promise.reject(authFailure("email_not_verified")),
    onEmailNotVerified: () => events.push("verify"),
  });

  assert.ok(Exit.isSuccess(exit));
  assert.deepEqual(events, ["verify"]);
});

await test("other sign-in failures reach the form with the Better Auth error", async () => {
  const rejection = authFailure("INVALID_EMAIL_OR_PASSWORD");
  const events: string[] = [];
  const exit = await run(passwordSignInAtom, {
    signIn: () => Promise.reject(rejection),
    onEmailNotVerified: () => events.push("verify"),
  });

  assert.ok(Exit.isFailure(exit));
  const error = exit.cause.reasons[0];
  assert.ok(error?._tag === "Fail");
  assert.equal(authErrorCause(error.error), rejection);
  assert.deepEqual(events, []);
});

await test("a reported mutation failure does not fail the form again", async () => {
  const exit = await run(reportedAuthMutationAtom("test"), () =>
    Promise.reject(new Error("toasted")),
  );

  assert.ok(Exit.isSuccess(exit));
});

await test("an image is resized, then uploaded or stored inline", async () => {
  const steps: string[] = [];
  const upload = (uploaded: string) =>
    run(uploadImageAtom, {
      file: file("original.png"),
      config: {
        size: 64,
        extension: "webp",
        resize: (input, size, extension) => {
          steps.push(`resize ${input.name} ${size} ${extension}`);
          return Promise.resolve(file("resized.webp"));
        },
        upload: (input) => {
          steps.push(`upload ${input.name}`);
          return Promise.resolve(uploaded);
        },
      },
      encode: (input) => {
        steps.push(`encode ${input.name}`);
        return Promise.resolve("data:inline");
      },
      onUploaded: (image) => {
        steps.push(`saved ${image}`);
      },
      onFailed: () => {
        steps.push("failed");
      },
    });

  await upload("https://cdn.example/avatar.webp");
  assert.deepEqual(steps.splice(0), [
    "resize original.png 64 webp",
    "upload resized.webp",
    "saved https://cdn.example/avatar.webp",
  ]);

  // An upload without a URL falls back to the inline image.
  await upload("");
  assert.deepEqual(steps, [
    "resize original.png 64 webp",
    "upload resized.webp",
    "encode resized.webp",
    "saved data:inline",
  ]);
});

await test("image failures are reported and the delete always settles", async () => {
  const events: string[] = [];
  await run(uploadImageAtom, {
    file: file("broken.png"),
    config: {},
    encode: () => Promise.reject(new Error("unreadable")),
    onUploaded: () => events.push("saved"),
    onFailed: () => events.push("upload failed"),
  });
  await run(deleteImageAtom, {
    url: "https://cdn.example/old.png",
    remove: () => Promise.reject(new Error("storage down")),
    onDeleted: () => events.push("deleted"),
    onFailed: () => events.push("delete failed"),
    onSettled: () => events.push("settled"),
  });

  assert.deepEqual(events, ["upload failed", "delete failed", "settled"]);
});
