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

/** One prebuilt index per language. Keep search terms on the device. */
export default function StaticSearchDialog({
  api = "/api/search",
  delayMs,
  ...dialog
}: DefaultSearchDialogProps) {
  const { locale = "en" } = useI18n();
  const search = useStaticSearch({
    from: api,
    locale,
    ...(delayMs === undefined ? {} : { delayMs }),
  });
  return (
    <SearchDialog {...search} {...dialog}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList />
        <SearchDialogFooter />
      </SearchDialogContent>
    </SearchDialog>
  );
}
