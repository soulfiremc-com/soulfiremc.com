import { Config, ConfigProvider, Effect, Option } from "effect";

/**
 * Reads an optional setting for a test run, such as the URL of a running site.
 * Returns `undefined` when the variable is missing or empty.
 */
export const optionalEnv = (name: string): string | undefined =>
  // oxlint-disable-next-line eslint/no-restricted-properties -- Bun registers or skips each test synchronously while it loads the file, so the setting must be known before any Effect runs.
  Effect.runSync(
    Effect.gen(function* () {
      const value = yield* Config.option(Config.String(name));
      return Option.getOrUndefined(value);
    }),
  );

// The code under test reads Worker variables through ConfigProvider.fromEnv(),
// and Bun takes the Date and Intl time zone from TZ, so tests change the real variables.
const write = (name: string, value: string | undefined) => {
  if (value === undefined) Reflect.deleteProperty(process.env, name);
  // oxlint-disable-next-line effecttsgo/process-env -- ConfigProvider.fromEnv() in the code under test and Bun's TZ handling read process.env, and Effect has no API that writes it.
  else process.env[name] = value;
};

const read = (name: string) =>
  Config.option(Config.String(name)).pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({ preserveEmptyStrings: true }),
    ),
    Effect.map(Option.getOrUndefined),
  );

/**
 * Sets an environment variable, or removes it when `value` is undefined, and
 * restores the previous value when the scope closes.
 */
export const withEnv = (name: string, value: string | undefined) =>
  Effect.acquireRelease(
    read(name).pipe(
      Effect.tap(() =>
        Effect.sync(() => {
          write(name, value);
        }),
      ),
    ),
    (previous) =>
      Effect.sync(() => {
        write(name, previous);
      }),
  );
