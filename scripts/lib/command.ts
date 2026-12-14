import { Effect, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { scriptError } from "./script-error";

type CommandOptions = { readonly cwd?: string | undefined };

const describe = (command: string, args: readonly string[]) =>
  [command, ...args].join(" ");

/**
 * Runs a command with the terminal's standard streams, like `execFileSync`
 * with `stdio: "inherit"`. Fails when the command exits with another code than 0.
 */
export const runCommand = Effect.fn("runCommand")(function* (
  command: string,
  args: readonly string[],
  options: CommandOptions = {},
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const code = yield* spawner.exitCode(
    ChildProcess.make(command, args, {
      cwd: options.cwd,
      // Share the terminal's process group, so Ctrl+C reaches the command too.
      detached: false,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    }),
  );
  return code === 0
    ? undefined
    : yield* scriptError(
        `Command failed with exit code ${code}: ${describe(command, args)}`,
      );
});

/**
 * Runs a command and returns its trimmed standard output. Fails with the
 * command's error output when it exits with another code than 0.
 */
export const commandOutput = Effect.fn("commandOutput")(function* (
  command: string,
  args: readonly string[],
  options: CommandOptions = {},
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const handle = yield* spawner.spawn(
    ChildProcess.make(command, args, { cwd: options.cwd, stdin: "ignore" }),
  );
  const [stdout, stderr, code] = yield* Effect.all(
    [
      handle.stdout.pipe(Stream.decodeText, Stream.mkString),
      handle.stderr.pipe(Stream.decodeText, Stream.mkString),
      handle.exitCode,
    ],
    { concurrency: "unbounded" },
  );
  if (code !== 0)
    return yield* scriptError(
      stderr.trim() ||
        `Command failed with exit code ${code}: ${describe(command, args)}`,
    );
  return stdout.trim();
}, Effect.scoped);
