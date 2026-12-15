import assert from "node:assert/strict";
import { Effect } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { websiteRuntime } from "@/lib/atom-runtime";
import { copyPageAtom, copyPageStatusAtom } from "@/lib/copy-page-atoms";
import { effectTest, runTestPromise } from "./effect-test";
import { mockFetchScoped, mockHttpClient } from "./support/http";
import { mockTimers, tick } from "./support/timers";

type Clipboard = {
  write: (items: { text: Promise<string> }[]) => Promise<void>;
  writeText: (text: string) => Promise<void>;
};

const copied: string[] = [];
const clipboard: Clipboard = {
  write: ([item]) =>
    runTestPromise(
      Effect.gen(function* () {
        if (!item) return;
        const text = yield* Effect.promise(() => item.text);
        copied.push(text);
      }),
    ),
  writeText: (text) => {
    copied.push(text);
    return Promise.resolve();
  },
};
Object.defineProperty(globalThis.navigator, "clipboard", {
  configurable: true,
  get: () => clipboard,
});
Object.defineProperty(globalThis, "ClipboardItem", {
  configurable: true,
  value: class {
    readonly text: Promise<string>;
    constructor(items: { "text/plain": Promise<string> }) {
      this.text = items["text/plain"];
    }
  },
});

function setup() {
  const registry = AtomRegistry.make({
    initialValues: [[websiteRuntime.layer, mockHttpClient]],
  });
  return registry;
}

/** Waits for the copy to finish, then checks the feedback status. */
const assertSettled = (
  registry: AtomRegistry.AtomRegistry,
  url: string,
  expected: string,
) =>
  AtomRegistry.getResult(registry, copyPageAtom(url), {
    suspendOnWaiting: true,
  }).pipe(
    Effect.exit,
    Effect.andThen(
      Effect.sync(() => {
        assert.equal(
          AsyncResult.getOrElse(
            registry.get(copyPageStatusAtom(url)),
            () => "missing",
          ),
          expected,
        );
      }),
    ),
  );

effectTest("copying fetches the page once and reports success", () =>
  Effect.gen(function* () {
    const fetch = yield* mockFetchScoped(() =>
      Promise.resolve(new Response("# Page", { status: 200 })),
    );
    const registry = setup();
    const url = "https://example.test/page.md";
    registry.mount(copyPageStatusAtom(url));
    copied.length = 0;

    registry.set(copyPageAtom(url), undefined);
    yield* assertSettled(registry, url, "copied");
    registry.set(copyPageAtom(url), undefined);
    yield* assertSettled(registry, url, "copied");

    assert.deepEqual(copied, ["# Page", "# Page"]);
    assert.equal(fetch.mock.callCount(), 1);
  }),
);

effectTest("a failed fetch reports the failure", () =>
  Effect.gen(function* () {
    yield* mockFetchScoped(() =>
      Promise.resolve(new Response("Not found", { status: 404 })),
    );
    const registry = setup();
    const url = "https://example.test/missing.md";
    registry.mount(copyPageStatusAtom(url));
    copied.length = 0;

    registry.set(copyPageAtom(url), undefined);
    yield* assertSettled(registry, url, "failed");
    assert.deepEqual(copied, []);
  }),
);

effectTest("the copy feedback returns to idle after a short time", () =>
  Effect.gen(function* () {
    yield* mockFetchScoped(() =>
      Promise.resolve(new Response("# Timed", { status: 200 })),
    );
    yield* mockTimers({ apis: ["setTimeout"] });
    const registry = setup();
    const url = "https://example.test/timed.md";
    registry.mount(copyPageStatusAtom(url));
    registry.set(copyPageAtom(url), undefined);
    yield* assertSettled(registry, url, "copied");

    yield* tick(1499);
    assert.equal(
      AsyncResult.getOrElse(registry.get(copyPageStatusAtom(url)), () => ""),
      "copied",
    );
    yield* tick(1);
    assert.equal(
      AsyncResult.getOrElse(registry.get(copyPageStatusAtom(url)), () => ""),
      "idle",
    );
  }),
);
