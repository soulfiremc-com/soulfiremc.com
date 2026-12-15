import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowRight, CircleCheck, RotateCw, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { Image } from "@/components/image";
import { ReviewForm, ReviewSubmitButton } from "@/components/review-composer";
import { ReviewTurnstileProvider } from "@/components/review-turnstile-provider";
import { SignInRequiredCredenza } from "@/components/sign-in-required-credenza";
import { SiteShell } from "@/components/site-shell";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useRestoredReviewDraft,
  useSaveReview,
} from "@/hooks/use-review-editor";
import { useReviews } from "@/hooks/use-reviews";
import { useSession } from "@/lib/auth-hooks";
import { isLocale } from "@/lib/i18n";
import { useT } from "@/lib/i18n-react";
import { translate } from "@/lib/messages";
import type { ReviewDraft } from "@/lib/review-draft";
import { getReviewTarget, type ReviewTarget } from "@/lib/review-links";
import { getPageMeta } from "@/lib/seo";

// The page a shop sends its customers to. Reviews from here carry the
// Invited label.
export const Route = createFileRoute("/{-$lang}/review/$slug")({
  loader: ({ params }) => {
    const target = getReviewTarget(params.slug);
    // oxlint-disable-next-line effect-native/no-throw -- TanStack consumes this synchronous route signal. Returning it fails Start serialization.
    if (!target) throw notFound();
    return target;
  },
  head: ({ loaderData, params }) => {
    if (!loaderData) return { meta: [] };
    const locale = isLocale(params.lang) ? params.lang : "en";
    return {
      meta: [
        ...getPageMeta({
          title: translate(locale, "reviews.composer.title", {
            name: loaderData.name,
          }),
          description: translate(locale, "reviews.page.metaDescription", {
            name: loaderData.name,
          }),
          path: `/review/${loaderData.slug}`,
          locale,
        }),
        // The listing page is the indexed home of its reviews.
        { name: "robots", content: "noindex, follow" },
      ],
    };
  },
  component: ReviewPage,
});

function ReviewPage() {
  const target = Route.useLoaderData();
  return (
    <SiteShell>
      <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-12">
        <ReviewTurnstileProvider>
          <ReviewPageContent
            key={`${target.itemType}:${target.slug}`}
            target={target}
          />
        </ReviewTurnstileProvider>
      </main>
    </SiteShell>
  );
}

function ItemLogo({ name, logo }: { name: string; logo?: string | undefined }) {
  const t = useT();
  return (
    <div className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-muted">
      {logo ? (
        <Image
          src={logo}
          alt={t("providers.accounts.logo", { provider: name })}
          fill
          sizes="56px"
          breakpoints={[56, 112, 168]}
          className="size-full object-contain p-2"
        />
      ) : (
        <div className="flex size-full items-center justify-center bg-linear-to-br from-primary/20 to-primary/5 text-2xl font-bold text-primary">
          {name.charAt(0).toUpperCase()}
        </div>
      )}
    </div>
  );
}

function ReviewPageContent({ target }: { target: ReviewTarget }) {
  const t = useT();
  const { lang } = Route.useParams();
  const { itemType, slug, name } = target;
  const slugs = useMemo(() => [slug], [slug]);
  const { data: session, isPending: sessionPending } = useSession();
  const {
    userReviews,
    loading,
    failed,
    retrying,
    retryReviews,
    pendingBySlug,
    upsertReview,
  } = useReviews(itemType, slugs);
  const signedIn = Boolean(session?.user);
  const currentReview = userReviews[slug];
  const pending = pendingBySlug[slug] ?? false;
  const editing = currentReview !== undefined;

  const [draft, setDraft] = useState<ReviewDraft | null>(null);
  const [saved, setSaved] = useState<{ held: boolean } | null>(null);
  const [showSignInPrompt, setShowSignInPrompt] = useState(false);
  useRestoredReviewDraft(itemType, slug, setDraft);
  const sendReview = useSaveReview({
    itemType,
    slug,
    invited: true,
    signedIn,
    upsertReview,
    onSignInRequired: () => {
      setShowSignInPrompt(true);
    },
    onSaved: (result) => {
      setDraft(null);
      setSaved(result);
    },
  });

  const listingLink = (label: string, variant: "default" | "muted") => (
    <Button
      render={
        <Link
          to={
            itemType === "account"
              ? "/{-$lang}/get-accounts/$slug"
              : "/{-$lang}/get-proxies/$slug"
          }
          params={{ lang, slug }}
          hash="reviews"
        >
          {label}
          <ArrowRight data-icon="inline-end" />
        </Link>
      }
      nativeButton={false}
      variant={variant}
      className={variant === "muted" ? "self-start" : undefined}
    />
  );

  let body;
  // Signed-out visitors have no saved review to wait for.
  if (sessionPending || (signedIn && loading)) {
    body = (
      <Card>
        <CardContent className="flex flex-col gap-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-36 w-full" />
        </CardContent>
      </Card>
    );
  } else if (signedIn && failed) {
    body = (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TriangleAlert className="size-5 text-destructive" />
            {t("reviews.errors.loadFailed")}
          </CardTitle>
          <CardDescription>
            {t("reviews.errors.connectionDescription")}
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button
            type="button"
            variant="outline"
            onClick={retryReviews}
            disabled={retrying}
          >
            <RotateCw data-icon="inline-start" />
            {t("errors.tryAgain")}
          </Button>
        </CardFooter>
      </Card>
    );
  } else if (saved) {
    body = (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CircleCheck className="size-5 text-success" />
            {t("reviews.page.thanksTitle")}
          </CardTitle>
          <CardDescription>
            {t(
              saved.held
                ? "reviews.own.held.description"
                : "reviews.savedDescription",
            )}
          </CardDescription>
        </CardHeader>
        <CardFooter className="flex-wrap gap-2">
          {listingLink(t("reviews.page.seeAllReviews"), "default")}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSaved(null);
            }}
          >
            {t("reviews.editReview")}
          </Button>
        </CardFooter>
      </Card>
    );
  } else {
    body = (
      <ReviewForm
        // A restored draft replaces the saved review in the form.
        key={draft ? "draft" : "saved"}
        initial={{
          rating: draft?.rating ?? currentReview?.rating ?? null,
          body: draft?.body ?? currentReview?.body ?? "",
        }}
        pending={pending}
        onSubmit={sendReview}
      >
        {({ fields, canSubmit }) => (
          <Card>
            <CardContent>{fields}</CardContent>
            <CardFooter className="flex-col items-stretch gap-3">
              <ReviewSubmitButton
                canSubmit={canSubmit}
                pending={pending}
                editing={editing}
                signedIn={signedIn}
                className="w-full"
              />
              <p className="text-center text-xs text-muted-foreground">
                {t(
                  signedIn
                    ? "reviews.composer.description"
                    : "reviews.page.signInHint",
                )}
              </p>
            </CardFooter>
          </Card>
        )}
      </ReviewForm>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <ItemLogo name={name} logo={target.logo} />
          {/* One heading for new and edited reviews, so it does not change
              when the saved review loads. */}
          <h1 className="min-w-0 text-3xl font-bold tracking-tight wrap-break-word">
            {t("reviews.composer.title", { name })}
          </h1>
        </div>
        <p className="text-muted-foreground">
          {t("reviews.invite.bannerDescription", { name })}
        </p>
      </header>
      {body}
      {saved
        ? null
        : listingLink(t("reviews.page.viewListing", { name }), "muted")}
      <SignInRequiredCredenza
        open={showSignInPrompt}
        onOpenChange={setShowSignInPrompt}
        title={t("reviews.signInToLeaveAReview")}
        description={t("reviews.signInPrompt.description")}
      />
    </>
  );
}
