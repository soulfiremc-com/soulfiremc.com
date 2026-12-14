import { Effect, Schema } from "effect";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class ScriptError extends Schema.TaggedError<
  ScriptError,
  { readonly brand: unique symbol }
>()("ScriptError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

/** Fails a script with a message for the person who runs it. */
export const scriptError = (message: string) => ScriptError.make({ message });

/** Keeps the message of a thrown error, so the script reports it unchanged. */
const toScriptError = (cause: unknown) =>
  ScriptError.make({
    message: cause instanceof Error ? cause.message : String(cause),
    cause,
  });

/** Runs synchronous Node or parser work that reports failures by throwing. */
export const trySync = <A>(run: () => A) =>
  Effect.try({ try: run, catch: toScriptError });

/** Runs promise-based Node or library work as an Effect. */
export const tryPromise = <A>(run: () => PromiseLike<A>) =>
  Effect.tryPromise({ try: run, catch: toScriptError });

const prettyJson = Schema.encodeEffect(
  Schema.fromJsonString(Schema.Unknown, { space: 2 }),
);

/** Formats a value as JSON with two-space indentation. */
export const encodePrettyJson = (value: unknown) =>
  prettyJson(value).pipe(Effect.mapError(toScriptError));

const compactJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** Formats a value as compact JSON, such as a string literal for generated code. */
export const encodeJson = (value: unknown) =>
  compactJson(value).pipe(Effect.mapError(toScriptError));

const parseJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown),
);

/** Parses JSON text without assuming its shape. */
export const decodeJson = (text: string) =>
  parseJson(text).pipe(Effect.mapError(toScriptError));
