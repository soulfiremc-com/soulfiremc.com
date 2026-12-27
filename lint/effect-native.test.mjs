import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import plugin from "./effect-native.mjs";

test("distinguishes Effect imports from shadowed and computed Promise chains", () => {
  const dir = mkdtempSync(join(tmpdir(), "effect-native-"));
  const file = join(dir, "chains.ts");
  writeFileSync(
    file,
    `import { Effect, Stream, Effect as Task, Stream as Feed } from "effect";
import * as Flow from "effect/Stream";
Effect.catch(handler);
Stream["catch"](handler);
Task.catch(handler);
Feed.catch(handler);
Flow.catch(handler);
function shadow(Effect) { return Effect.catch(handler); }
function hidden(Feed) { return Feed["catch"](handler); }
promise.then(handler);
promise["finally"](cleanup);`,
  );
  const result = spawnSync(
    "node_modules/.bin/oxlint",
    ["-f", "unix", "-c", ".oxlint-effect.json", file],
    { encoding: "utf8" },
  );
  rmSync(dir, { recursive: true });
  assert.equal(result.status, 1, result.stderr);
  const violations = Array.from(
    result.stdout.matchAll(
      /chains\.ts:(\d+):\d+: .*effect-native\(no-promise-chain\)/gu,
    ),
    (match) => Number(match[1]),
  );
  assert.deepEqual(violations, [8, 9, 10, 11]);
});

test("Oxlint checks reasons and direct body reads but accepts typed reads", () => {
  const dir = mkdtempSync(join(tmpdir(), "effect-native-"));
  const file = join(dir, "probe.ts");
  writeFileSync(
    file,
    [
      "// oxlint-disable-next-line effect-native/no-throw",
      "function bad() { throw new Error('x') }",
      "// oxlint-disable-next-line effect-native/no-throw -- Render boundary.",
      "function render() { throw new Error('x') }",
      "Effect.promise(() => response.json());",
      "Effect.promise(() => file.arrayBuffer());",
      "Effect.tryPromise(() => response.json());",
      "Effect.promise(() => ready());",
    ].join("\n"),
  );
  const result = spawnSync(
    "node_modules/.bin/oxlint",
    ["-f", "unix", "-c", ".oxlint-effect.json", file],
    { encoding: "utf8" },
  );
  rmSync(dir, { recursive: true });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(
    result.stdout.match(/effect-native\([a-z-]+\)/gu)?.toSorted(),
    [
      "effect-native(no-fallible-promise)",
      "effect-native(no-fallible-promise)",
      "effect-native(require-disable-reason)",
    ],
  );
});

test("only explicit true throw options are rejected", () => {
  let reports = 0;
  const visitor = plugin.rules["no-throw-option"].create({
    report: () => {
      reports++;
    },
  });
  const value = { type: "Literal", value: true };
  visitor.Property({
    computed: false,
    key: { name: "throw" },
    value: { type: "Literal", value: false },
  });
  visitor.Property({ computed: true, key: { name: "dynamic" }, value });
  visitor.Property({ computed: false, key: { name: "enabled" }, value });
  assert.equal(reports, 0);
  visitor.Property({ computed: false, key: { name: "throw" }, value });
  visitor.Property({ computed: true, key: { value: "throw" }, value });
  assert.equal(reports, 2);
});

test("the failure and lifetime rules cover operator references and respect the owner", () => {
  let reports = 0;
  const context = {
    report: () => {
      reports++;
    },
  };
  for (const [entry, owner, member] of /** @type {const} */ ([
    [plugin.rules["no-get-or-throw"], "Option", "getOrThrowWith"],
    [plugin.rules["no-detached-fork"], "Effect", "forkDetach"],
    [plugin.rules["no-effect-deferred-die"], "Deferred", "die"],
    [plugin.rules["no-effect-deferred-die"], "Deferred", "dieSync"],
    [plugin.rules["no-effect-stream-die"], "Stream", "die"],
    [plugin.rules["no-effect-ignore-cause"], "Effect", "ignoreCause"],
    [plugin.rules["no-stream-or-die"], "Stream", "orDie"],
    [plugin.rules["no-stream-ignore"], "Stream", "ignore"],
    [plugin.rules["no-stream-ignore-cause"], "Stream", "ignoreCause"],
    [plugin.rules["no-layer-or-die"], "Layer", "orDie"],
    [plugin.rules["no-channel-die"], "Channel", "die"],
    [plugin.rules["no-channel-or-die"], "Channel", "orDie"],
    [plugin.rules["no-channel-ignore"], "Channel", "ignore"],
    [plugin.rules["no-channel-ignore-cause"], "Channel", "ignoreCause"],
    [plugin.rules["no-cause-make-die-reason"], "Cause", "makeDieReason"],
    [plugin.rules["no-sink-die"], "Sink", "die"],
    [plugin.rules["no-unsafe-body-json"], "HttpBody", "jsonUnsafe"],
    [plugin.rules["no-unsafe-cookie-encoding"], "Cookies", "makeCookieUnsafe"],
    [
      plugin.rules["no-unsafe-request-json"],
      "HttpClientRequest",
      "bodyJsonUnsafe",
    ],
    [
      plugin.rules["no-unsafe-response-json"],
      "HttpServerResponse",
      "jsonUnsafe",
    ],
    [plugin.rules["no-promise-reject"], "Promise", "reject"],
    [plugin.rules["no-promise-with-resolvers"], "Promise", "withResolvers"],
    [plugin.rules["no-queue-offer-unsafe"], "Queue", "offerUnsafe"],
    [plugin.rules["no-queue-offer-all-unsafe"], "Queue", "offerAllUnsafe"],
    [plugin.rules["no-queue-shutdown-unsafe"], "Queue", "shutdownUnsafe"],
    [plugin.rules["no-queue-take-unsafe"], "Queue", "takeUnsafe"],
    [plugin.rules["no-queue-flush-unsafe"], "Queue", "flushUnsafe"],
    [plugin.rules["no-queue-fail-cause-unsafe"], "Queue", "failCauseUnsafe"],
    [plugin.rules["no-queue-end-unsafe"], "Queue", "endUnsafe"],
    [
      plugin.rules["no-secure-random-bytes-unsafe"],
      "SecureRandom",
      "randomBytesUnsafe",
    ],
    [
      plugin.rules["no-secure-random-uuid-v4-unsafe"],
      "SecureRandom",
      "uuidV4Unsafe",
    ],
    [
      plugin.rules["no-duration-from-input-unsafe"],
      "Duration",
      "fromInputUnsafe",
    ],
    [
      plugin.rules["no-date-time-set-zone-named-unsafe"],
      "DateTime",
      "setZoneNamedUnsafe",
    ],
    [plugin.rules["no-date-time-make-unsafe"], "DateTime", "makeUnsafe"],
    [plugin.rules["no-date-time-now-unsafe"], "DateTime", "nowUnsafe"],
    [
      plugin.rules["no-date-time-from-date-unsafe"],
      "DateTime",
      "fromDateUnsafe",
    ],
    [
      plugin.rules["no-date-time-make-zoned-unsafe"],
      "DateTime",
      "makeZonedUnsafe",
    ],
    [plugin.rules["no-deferred-done-unsafe"], "Deferred", "doneUnsafe"],
    [plugin.rules["no-deferred-make-unsafe"], "Deferred", "makeUnsafe"],
    [plugin.rules["no-semaphore-make-unsafe"], "Semaphore", "makeUnsafe"],
    [plugin.rules["no-fiber-handle-get-unsafe"], "FiberHandle", "getUnsafe"],
    [plugin.rules["no-fiber-handle-set-unsafe"], "FiberHandle", "setUnsafe"],
    [plugin.rules["no-fiber-set-add-unsafe"], "FiberSet", "addUnsafe"],
    [plugin.rules["no-fiber-map-set-unsafe"], "FiberMap", "setUnsafe"],
    [plugin.rules["no-pub-sub-end-unsafe"], "PubSub", "endUnsafe"],
    [
      plugin.rules["no-pub-sub-is-shutdown-unsafe"],
      "PubSub",
      "isShutdownUnsafe",
    ],
    [plugin.rules["no-pub-sub-remaining-unsafe"], "PubSub", "remainingUnsafe"],
    [
      plugin.rules["no-subscription-ref-get-unsafe"],
      "SubscriptionRef",
      "getUnsafe",
    ],
    [
      plugin.rules["no-layer-make-memo-map-unsafe"],
      "Layer",
      "makeMemoMapUnsafe",
    ],
    [
      plugin.rules["no-layer-fork-memo-map-unsafe"],
      "Layer",
      "forkMemoMapUnsafe",
    ],
    [plugin.rules["no-metric-snapshot-unsafe"], "Metric", "snapshotUnsafe"],
    [plugin.rules["no-effect-request-unsafe"], "Effect", "requestUnsafe"],
    [plugin.rules["no-fiber-poll-unsafe"], "Fiber", "pollUnsafe"],
    [plugin.rules["no-fiber-interrupt-unsafe"], "Fiber", "interruptUnsafe"],
    [
      plugin.rules["no-clock-current-time-millis-unsafe"],
      "Clock",
      "currentTimeMillisUnsafe",
    ],
    [
      plugin.rules["no-random-next-double-unsafe"],
      "Random",
      "nextDoubleUnsafe",
    ],
    [
      plugin.rules["no-reactivity-register-unsafe"],
      "Reactivity",
      "registerUnsafe",
    ],
    [plugin.rules["no-latch-make-unsafe"], "Latch", "makeUnsafe"],
    [plugin.rules["no-latch-open-unsafe"], "Latch", "openUnsafe"],
    [plugin.rules["no-latch-close-unsafe"], "Latch", "closeUnsafe"],
    [plugin.rules["no-fiber-map-has-unsafe"], "FiberMap", "hasUnsafe"],
    [plugin.rules["no-fiber-map-get-unsafe"], "FiberMap", "getUnsafe"],
    [plugin.rules["no-ref-make-unsafe"], "Ref", "makeUnsafe"],
    [plugin.rules["no-ref-get-unsafe"], "Ref", "getUnsafe"],
    [
      plugin.rules["no-synchronized-ref-make-unsafe"],
      "SynchronizedRef",
      "makeUnsafe",
    ],
    [plugin.rules["no-scope-fork-unsafe"], "Scope", "forkUnsafe"],
    [plugin.rules["no-scope-close-unsafe"], "Scope", "closeUnsafe"],
    [plugin.rules["no-deferred-is-done-unsafe"], "Deferred", "isDoneUnsafe"],
    [plugin.rules["no-queue-size-unsafe"], "Queue", "sizeUnsafe"],
    [plugin.rules["no-queue-is-full-unsafe"], "Queue", "isFullUnsafe"],
    [plugin.rules["no-pub-sub-publish-unsafe"], "PubSub", "publishUnsafe"],
    [plugin.rules["no-pub-sub-size-unsafe"], "PubSub", "sizeUnsafe"],
    [
      plugin.rules["no-date-time-zone-make-named-unsafe"],
      "DateTime",
      "zoneMakeNamedUnsafe",
    ],
    [
      plugin.rules["no-date-time-is-future-unsafe"],
      "DateTime",
      "isFutureUnsafe",
    ],
    [plugin.rules["no-date-time-is-past-unsafe"], "DateTime", "isPastUnsafe"],
    [plugin.rules["no-duration-divide-unsafe"], "Duration", "divideUnsafe"],
    [plugin.rules["no-duration-to-nanos-unsafe"], "Duration", "toNanosUnsafe"],
    [
      plugin.rules["no-secure-random-uuid-v7-unsafe"],
      "SecureRandom",
      "uuidV7Unsafe",
    ],
    [
      plugin.rules["no-secure-random-ulid-unsafe"],
      "SecureRandom",
      "ulidUnsafe",
    ],
    [plugin.rules["no-get-or-throw"], "AsyncResult", "getOrThrow"],
    [plugin.rules["no-scope-make-unsafe"], "Scope", "makeUnsafe"],
    [plugin.rules["no-promise-all"], "Promise", "all"],
    [plugin.rules["no-promise-any"], "Promise", "any"],
    [plugin.rules["no-effect-die"], "Effect", "die"],
    [plugin.rules["no-effect-die-sync"], "Effect", "dieSync"],
    [plugin.rules["no-effect-exit-die"], "Exit", "die"],
    [plugin.rules["no-effect-exit-die"], "Cause", "die"],
    [plugin.rules["no-effect-or-die"], "Effect", "orDie"],
    [plugin.rules["no-effect-ignore"], "Effect", "ignore"],
    [plugin.rules["no-promise-race"], "Promise", "race"],
    [plugin.rules["no-promise-all-settled"], "Promise", "allSettled"],
  ])) {
    const visitor = entry.create(context);
    visitor.MemberExpression({
      computed: false,
      object: { name: owner },
      property: { name: member },
    });
    visitor.MemberExpression({
      computed: false,
      object: { name: "other" },
      property: { name: member },
    });
  }
  assert.equal(reports, 96);
  const check = plugin.rules["no-throw-on-error"].create(context);
  check.Property({
    computed: false,
    key: { name: "throwOnError" },
    value: { type: "Literal", value: true },
  });
  assert.equal(reports, 97);
});
