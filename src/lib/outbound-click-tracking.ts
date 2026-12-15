import { Result } from "effect";
import { locales } from "@/lib/i18n";
import { captureAnalyticsEvent } from "@/lib/integrations/posthog";
import { buildOutboundLinkClickedProperties } from "@/lib/outbound-links";

/**
 * Firefox ignores the `ping` attribute by default (`browser.send_pings`), so
 * it sends the count as a beacon. Other browsers send the ping themselves, and
 * a beacon there would count the click twice.
 */
function browserSendsPings() {
  return !/\bFirefox\//u.test(navigator.userAgent);
}

function onLinkActivated(event: MouseEvent) {
  // Middle clicks arrive as `auxclick`. Other buttons do not follow links.
  if (event.button !== 0 && event.button !== 1) return;
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest("a[href]");
  if (!(link instanceof HTMLAnchorElement)) return;

  // Measurement must never stop the visitor from following a link.
  Result.try(() => {
    const properties = buildOutboundLinkClickedProperties({
      href: link.href,
      dataset: link.dataset,
      pageUrl: location.href,
      locales,
    });
    if (!properties) return;
    captureAnalyticsEvent("outbound_link_clicked", properties);
    if (link.ping && !browserSendsPings()) {
      navigator.sendBeacon(link.ping);
    }
  });
}

/**
 * Reports every link that leaves the site. One listener on the document covers
 * links rendered before hydration and links added later. It never cancels the
 * click, so navigation does not wait for analytics.
 */
export function installOutboundClickTracking() {
  document.addEventListener("click", onLinkActivated, { capture: true });
  document.addEventListener("auxclick", onLinkActivated, { capture: true });
}
