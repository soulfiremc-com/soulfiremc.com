import { increment } from "effect/Number";
import { useStaticSearch } from "fumadocs-core/search/client";
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogFooter,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
} from "fumadocs-ui/components/dialog/search";
import type { DefaultSearchDialogProps } from "fumadocs-ui/components/dialog/search-default";
import { useI18n } from "fumadocs-ui/contexts/i18n";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { createDocsSearchIndex } from "@/lib/docs/search-client";
import { useT } from "@/lib/i18n-react";

/** One prebuilt index per language. Keep search terms on the device. */
export default function StaticSearchDialog({
  api = "/api/search",
  delayMs,
  ...dialog
}: DefaultSearchDialogProps) {
  const { locale = "en" } = useI18n();
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [attempt, setAttempt] = useState(0);
  // Fumadocs caches rejected index requests by URL. Only a deliberate retry
  // should download the index again. The search term stays in the dialog.
  const search = useStaticSearch({
    from: attempt === 0 ? api : `${api}?retry=${attempt}`,
    locale,
    initDB: createDocsSearchIndex,
    ...(delayMs === undefined ? {} : { delayMs }),
  });
  return (
    <SearchDialog {...search} {...dialog}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput ref={input} />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList />
        {search.error && (
          <div className="flex justify-end px-3 pb-3">
            <Button
              variant="outline"
              disabled={search.isLoading}
              onClick={() => {
                input.current?.focus();
                setAttempt(increment);
              }}
            >
              {t("errors.tryAgain")}
            </Button>
          </div>
        )}
        <SearchDialogFooter />
      </SearchDialogContent>
    </SearchDialog>
  );
}
