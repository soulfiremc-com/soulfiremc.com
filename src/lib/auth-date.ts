import { DateTime, Option } from "effect";

type Input = Date | string | number;

export const formatAuthDate = (
  input: Input,
  options?: Parameters<typeof DateTime.formatLocal>[1],
) =>
  Option.match(DateTime.make(input), {
    onSome: (instant) => DateTime.formatLocal(instant, options),
    onNone: () => "–",
  });

/** Keep invalid dates out of the table's numeric sort values. */
export const authTimestamp = (input: Input) =>
  DateTime.make(input).pipe(
    Option.map(DateTime.toEpochMillis),
    Option.getOrUndefined,
  );
