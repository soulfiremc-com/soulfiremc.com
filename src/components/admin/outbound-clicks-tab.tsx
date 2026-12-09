"use client";

import { ADMIN_OUTBOUND_CLICKS_PATH } from "@/lib/auth-ui-config";
import {
  OutboundClicksTab,
  OutboundClicksTabLabel,
} from "./outbound-clicks-panel";

export const outboundClicksAdminTab = {
  id: "partner-clicks",
  path: ADMIN_OUTBOUND_CLICKS_PATH,
  label: <OutboundClicksTabLabel />,
  component: OutboundClicksTab,
};
