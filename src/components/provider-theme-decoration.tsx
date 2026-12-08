export type ProviderThemeDecorationName =
  | "localts"
  | "fernan"
  | "alts-fast"
  | "shibamc"
  | "g2g";

export function ProviderThemeDecoration({
  theme,
}: {
  theme?: ProviderThemeDecorationName | undefined;
}) {
  if (!theme) {
    return null;
  }

  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {theme === "localts" ? (
        <div className="absolute top-3 -right-4 flex rotate-[-24deg] flex-col gap-2">
          <div className="h-3 w-32 bg-localts-blue/10 dark:bg-localts-sky/10" />
          <div className="ml-6 h-2 w-32 bg-localts-sky/20 dark:bg-localts-blue/15" />
        </div>
      ) : null}
      {theme === "fernan" ? (
        <div className="absolute top-2 right-2 flex size-8 flex-col items-end gap-1.5 pt-1">
          <div className="h-[3px] w-7 bg-fernan-gold/70 dark:bg-fernan-gold-light/60" />
          <div className="h-[3px] w-4 bg-fernan-red/60 dark:bg-fernan-red-light/55" />
        </div>
      ) : null}
      {theme === "alts-fast" ? (
        <div className="absolute top-2 right-2 size-8 text-alts-fast-cyan/55 dark:text-alts-fast-cyan-light/45">
          <div className="absolute right-1 bottom-0 size-2 bg-current" />
          <div className="absolute right-0 bottom-3 size-1.5 bg-current" />
          <div className="absolute right-2 bottom-6 size-1 bg-current" />
        </div>
      ) : null}
      {theme === "shibamc" ? (
        <div className="absolute top-3 right-3 flex gap-2 text-shibamc-ink/40 dark:text-shibamc-lime/50">
          <div className="h-1.5 w-3 skew-y-20 bg-current" />
          <div className="h-1.5 w-3 skew-y-[-20deg] bg-current" />
        </div>
      ) : null}
      {theme === "g2g" ? (
        <div className="absolute top-2 right-2 size-8 text-g2g-red/45 dark:text-g2g-red/50">
          <div className="absolute top-1 right-0 h-1.5 w-6 bg-current" />
          <div className="absolute top-1 right-0 h-4 w-1.5 bg-current" />
          <div className="absolute top-3.5 right-0 h-1.5 w-4 bg-current" />
        </div>
      ) : null}
    </div>
  );
}
