import { Result } from "effect";
import { getClientDownloadMeasurement } from "./download-measurement";
import { captureAnalyticsEvent } from "./integrations/posthog";

export function trackClientDownload(
  selection: Parameters<typeof getClientDownloadMeasurement>[0],
) {
  // Analytics must not prevent an installer or store from opening.
  Result.try(() => {
    const measurement = getClientDownloadMeasurement(selection);
    if (measurement) {
      captureAnalyticsEvent(measurement.event, measurement.properties);
    }
  });
}
