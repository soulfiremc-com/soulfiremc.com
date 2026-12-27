import type { ClientDownloadArch, ClientDownloadOs } from "./download-links";

/**
 * Every custom PostHog event and its properties. Names use `object_action` in
 * the past tense and properties use snake_case. Older events keep their
 * original names so existing insights continue to work.
 */
export type AnalyticsEventCatalog = {
  installer_download_clicked: InstallerEventProperties & {
    release_version: string;
  };
  installer_store_opened: Omit<InstallerEventProperties, "architecture">;
  installer_releases_opened: InstallerEventProperties;
  on_rate_docs: { opinion: "good" | "bad"; message: string };
  outbound_link_clicked: OutboundLinkClickedProperties;
  account_provider_viewed: { partner_id: string; position: number };
  account_provider_selected: { partner_id: string; position: number };
  account_filters_changed: { result_count: number; active_filters: number };
  browser_demo_clicked: { source: DownloadSource };
  mobile_handoff_selected: { method: "copy" | "demo" };
  partner_list_viewed: PartnerListViewedProperties;
};

export type AnalyticsEventName = keyof AnalyticsEventCatalog;

/** The page whose button started the download. */
export type DownloadSource = "download_page" | "home_page";

type InstallerEventProperties = {
  operating_system: ClientDownloadOs;
  architecture: ClientDownloadArch;
  source: DownloadSource;
  retry: boolean;
};

export type OutboundLinkCategory =
  | "proxy"
  | "account"
  | "sponsor"
  | "social"
  | "docs"
  | "other";

/** Partner lists that report `partner_list_viewed`. */
export type PartnerListCategory = Extract<
  OutboundLinkCategory,
  "proxy" | "account"
>;

export type OutboundLinkClickedProperties = {
  /** A stable slug from the site data. Null for links to non-partners. */
  partner_id: string | null;
  link_domain: string;
  category: OutboundLinkCategory;
  placement: string;
  /** The 1-based index in a list, or null outside a list. */
  position: number | null;
  /** Null when the shop publishes no stock. */
  in_stock: boolean | null;
  is_affiliate: boolean;
};

export type PartnerListViewedProperties = {
  category: PartnerListCategory;
  placement: string;
  partner_ids: string[];
  partner_count: number;
};
