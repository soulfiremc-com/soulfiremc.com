import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { defined } from "./support/defined";
import { createRecoverableErrorHandler } from "../src/lib/react-error-reporting";

await test("recoverable errors retain the original error and React component stack", () => {
  const captureException = mock.fn();
  const report = createRecoverableErrorHandler(captureException);
  const cause = new Error("Server and client markup differ");
  const error = new Error("Hydration failed", { cause });
  report(error, {
    componentStack: "\n    at ProviderCard\n    at GetAccountsPage",
  });

  assert.equal(captureException.mock.callCount(), 1);
  assert.deepEqual(defined(captureException.mock.calls[0]).arguments, [
    error,
    {
      react_error_type: "recoverable",
      react_component_stack: "\n    at ProviderCard\n    at GetAccountsPage",
    },
  ]);
  assert.equal(error.cause, cause);
});

await test("missing component stacks do not discard recoverable errors", () => {
  const captureException = mock.fn();
  createRecoverableErrorHandler(captureException)("recoverable failure", {});
  assert.deepEqual(defined(captureException.mock.calls[0]).arguments, [
    "recoverable failure",
    { react_error_type: "recoverable", react_component_stack: null },
  ]);
});

await test("analytics failures fall back to the console without interrupting recovery", (t) => {
  const log = t.mock.method(console, "error", () => {});
  // Analytics transports using structured cloning cannot serialize functions.
  const error = { message: "Hydration failed", retry() {} };
  const capture = t.mock.fn((event: unknown) => structuredClone(event));
  const report = createRecoverableErrorHandler(capture);
  assert.doesNotThrow(() => {
    report(error, {});
  });
  assert.equal(capture.mock.callCount(), 1);
  const logged = defined(log.mock.calls[0]).arguments;
  assert.equal(logged.length, 1);
  assert.equal(logged[0], error);
});

await test("recoverable errors remain visible when analytics is not configured", (t) => {
  const log = t.mock.method(console, "error", () => {});
  const error = new Error("Hydration failed");
  createRecoverableErrorHandler()(error, {});
  assert.deepEqual(defined(log.mock.calls[0]).arguments, [error]);
});
