"use client";

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { Effect, Schema } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ReviewRemoveDialog } from "@/components/review-remove-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useSession } from "@/lib/auth-hooks";
import { websiteRuntime } from "@/lib/atom-runtime";
import { hasAdminRole } from "@/lib/auth/roles";
import { useT } from "@/lib/i18n-react";
import { removeReviewServerFn } from "@/lib/reviews-actions";

type RemoveReviewInput = {
  queryClient: QueryClient;
  t: ReturnType<typeof useT>;
  onRemoved: (() => void) | undefined;
};

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class AdminReviewRemovalError extends Schema.TaggedError<
  AdminReviewRemovalError,
  { readonly brand: unique symbol }
>()("AdminReviewRemovalError", {
  cause: Schema.Unknown,
}) {}

const removeReview = Effect.fn("adminRemoveReview")(
  function* (
    reviewId: string,
    { queryClient, t, onRemoved }: RemoveReviewInput,
  ) {
    yield* Effect.tryPromise({
      try: () => removeReviewServerFn({ data: { reviewId } }),
      catch: (cause) => AdminReviewRemovalError.make({ cause }),
    }).pipe(
      Effect.filterOrFail(
        (result) => result.ok,
        (result) => AdminReviewRemovalError.make({ cause: result }),
      ),
    );
    onRemoved?.();
    void queryClient.invalidateQueries({ queryKey: ["reviews"] });
    toast(t("reviews.reviewRemoved"));
  },
  (effect, _reviewId, { t }) =>
    effect.pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          toast.error(t("admin.reviews.removeFailed"), {
            description: t("reviews.errors.connectionDescription"),
          });
        }),
      ),
    ),
);

/** Removes one review. A removal finishes even when the button unmounts. */
const adminRemoveReviewAtom = Atom.family((reviewId: string) =>
  websiteRuntime
    .fn((input: RemoveReviewInput) => removeReview(reviewId, input))
    .pipe(Atom.keepAlive),
);

/** Lets an admin delete someone else's review, including its rating. */
export function AdminRemoveReviewButton({
  reviewId,
  onRemoved,
  size = "sm",
}: {
  reviewId: string;
  onRemoved?: () => void;
  size?: "sm" | "default";
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const removalAtom = adminRemoveReviewAtom(reviewId);
  const removing = AsyncResult.isWaiting(useAtomValue(removalAtom));
  const remove = useAtomSet(removalAtom);

  // The server checks the role again. This only hides the button.
  // The client session type does not include admin plugin fields.
  const role = session && "role" in session.user ? session.user.role : null;
  if (!hasAdminRole(typeof role === "string" ? role : null)) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={size}
        onClick={() => {
          setConfirmOpen(true);
        }}
        disabled={removing}
      >
        {removing ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <Trash2 data-icon="inline-start" />
        )}
        {t("admin.reviews.remove")}
      </Button>
      <ReviewRemoveDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        onConfirm={() => {
          remove({ queryClient, t, onRemoved });
        }}
        title={t("admin.reviews.removeConfirm.title")}
        description={t("admin.reviews.removeConfirm.description")}
      />
    </>
  );
}
