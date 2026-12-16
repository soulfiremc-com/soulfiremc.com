import type { MessageKey } from "@/lib/messages";
import { type PartnerLink, partnerLinkProps } from "@/lib/outbound-links";
import { useT } from "@/lib/i18n-react";
import { isLimitedCouponActive, type LimitedCoupon } from "@/lib/proxies-data";
import { useDeadline } from "@/lib/use-deadline";
import { useHydrated } from "@tanstack/react-router";
import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CouponCode({
  code,
  discount,
  label,
}: {
  code: string;
  discount?: MessageKey | undefined;
  /** Replaces the "Use code for" label with a complete offer description. */
  label?: MessageKey;
}) {
  const t = useT();
  const [copied, handleCopy] = useCopyButton(() =>
    navigator.clipboard.writeText(code),
  );

  return (
    <div className="flex items-center gap-2 rounded-lg bg-offer/10 p-3">
      <div className="flex-1">
        <p className="text-xs text-muted-foreground">
          {label
            ? t(label)
            : discount
              ? t("offers.useCodeFor", { discount: t(discount) })
              : t("offers.couponCode")}
        </p>
        <p className="font-mono font-semibold text-offer">{code}</p>
      </div>
      <Button
        type="button"
        variant="muted"
        size="icon"
        onClick={handleCopy}
        className="hover:bg-offer/10"
        aria-label={t("offers.copyCouponCode")}
      >
        {copied ? <Check className="text-success" /> : <Copy />}
      </Button>
      <span className="sr-only" aria-live="polite">
        {copied ? t("offers.couponCopied") : ""}
      </span>
    </div>
  );
}

/**
 * A campaign code that disappears once it expires. Prerendered HTML cannot
 * know the visit time, so the expiry check runs after hydration.
 */
export function LimitedCouponCode({ coupon }: { coupon: LimitedCoupon }) {
  const hydrated = useHydrated();
  const passed = useDeadline(Date.parse(coupon.endsAt));
  if (
    hydrated &&
    passed !== undefined &&
    !isLimitedCouponActive(coupon, passed)
  )
    return null;
  return <CouponCode code={coupon.code} label={coupon.discount} />;
}

/** A discount that applies when the visitor registers through the provider link. */
export function LinkDiscountNotice({
  message,
  href,
  partnerLink,
}: {
  message: MessageKey;
  href: string;
  partnerLink: PartnerLink;
}) {
  const t = useT();
  return (
    <a
      href={href}
      {...partnerLinkProps(partnerLink)}
      className="flex items-center justify-between gap-2 rounded-lg bg-offer/10 p-3 text-sm font-medium text-offer transition-colors outline-none hover:bg-offer/15 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {t(message)}
      <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
    </a>
  );
}
