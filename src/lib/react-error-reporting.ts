import { Result } from "effect";
import type { ErrorInfo } from "react";

type CaptureException = (
  error: unknown,
  properties: Record<string, unknown>,
) => unknown;

export function createRecoverableErrorHandler(
  captureException?: CaptureException,
) {
  return (error: unknown, errorInfo: ErrorInfo) => {
    // Reporting failures must not interrupt React recovery.
    if (
      captureException &&
      Result.isSuccess(
        Result.try(() => {
          captureException(error, {
            react_error_type: "recoverable",
            react_component_stack: errorInfo.componentStack ?? null,
          });
        }),
      )
    )
      return;

    // oxlint-disable-next-line eslint/no-console, effecttsgo/global-console -- React calls onRecoverableError synchronously outside any Effect runtime; without a reporter, the error still needs to reach the console
    console.error(error);
  };
}
