export function getRequiredEnv(
  value: string | undefined,
  name: string,
): string {
  if (value === undefined || value === "") {
    // oxlint-disable-next-line effect-native/no-throw -- Static link targets must exist when the application module initializes.
    throw new Error(`Environment variable ${name} is not defined.`);
  }

  return value;
}
