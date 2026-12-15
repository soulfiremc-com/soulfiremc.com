import assert from "node:assert/strict";
import test from "node:test";
import { Effect } from "effect";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { websiteRuntime } from "@/lib/atom-runtime";
import { copyPageAtom, copyPageStatusAtom } from "@/lib/copy-page-atoms";
import { mockFetch, mockHttpClient } from "./support/http";

type Clipboard = {
  write: (items: { text: Promise<string> }[]) => Promise<void>;
  writeText: (text: string) => Promise<void>;
};

const copied: string[] = [];
const clipboard: Clipboard = {
  write: async ([item]) => {
    if (item) copied.push(await item.text);
  },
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

/** Waits for the copy to finish, then reads the feedback status. */
const settled = (registry: AtomRegistry.AtomRegistry, url: string) =>
  AtomRegistry.getResult(registry, copyPageAtom(url), {
    suspendOnWaiting: true,
  }).pipe(
    Effect.exit,
    Effect.map(() =>
      AsyncResult.getOrElse(
        registry.get(copyPageStatusAtom(url)),
        () => "missing",
      ),
    ),
    Effect.runPromise,
  );

await test("copying fetches the page once and reports success", async (t) => {
  const fetch = mockFetch(t, () =>
    Promise.resolve(new Response("# Page", { status: 200 })),
  );
  const registry = setup();
  const url = "https://example.test/page.md";
  registry.mount(copyPageStatusAtom(url));
  copied.length = 0;

  registry.set(copyPageAtom(url), undefined);
  assert.equal(await settled(registry, url), "copied");
  registry.set(copyPageAtom(url), undefined);
  assert.equal(await settled(registry, url), "copied");

  assert.deepEqual(copied, ["# Page", "# Page"]);
  assert.equal(fetch.mock.callCount(), 1);
});

await test("a failed fetch reports the failure", async (t) => {
  mockFetch(t, () =>
    Promise.resolve(new Response("Not found", { status: 404 })),
  );
  const registry = setup();
  const url = "https://example.test/missing.md";
  registry.mount(copyPageStatusAtom(url));
  copied.length = 0;

  registry.set(copyPageAtom(url), undefined);
  assert.equal(await settled(registry, url), "failed");
  assert.deepEqual(copied, []);
});

await test("the copy feedback returns to idle after a short time", async (t) => {
  mockFetch(t, () => Promise.resolve(new Response("# Timed", { status: 200 })));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const registry = setup();
  const url = "https://example.test/timed.md";
  registry.mount(copyPageStatusAtom(url));
  registry.set(copyPageAtom(url), undefined);
  assert.equal(await settled(registry, url), "copied");

  t.mock.timers.tick(1499);
  await Promise.resolve();
  assert.equal(
    AsyncResult.getOrElse(registry.get(copyPageStatusAtom(url)), () => ""),
    "copied",
  );
  t.mock.timers.tick(1);
  await Promise.resolve();
  assert.equal(
    AsyncResult.getOrElse(registry.get(copyPageStatusAtom(url)), () => ""),
    "idle",
  );
});
