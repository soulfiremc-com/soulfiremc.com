import { Result } from "effect";

/** Reads a required item, preserving falsy values and rejecting missing indexes. */
export function itemAt<T>(
  items: ArrayLike<T>,
  index: number,
): Result.Result<T, RangeError> {
  const item = items[index];
  return item === undefined
    ? Result.fail(
        new RangeError(
          `Index ${index} is out of range for length ${items.length}`,
        ),
      )
    : Result.succeed(item);
}
