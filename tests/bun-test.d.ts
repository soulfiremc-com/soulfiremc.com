// Load only the `bun:test` declarations for the tests. The full Bun types would replace the
// Workers and Node globals that the rest of the project checks against.
// oxlint-disable-next-line typescript/triple-slash-reference -- An import would load the full Bun types.
/// <reference path="../node_modules/bun-types/test.d.ts" />
