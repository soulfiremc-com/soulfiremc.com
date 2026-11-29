"use client";

import { type ReactNode, type SubmitEvent, useId, useState } from "react";
import { ReviewStarInput } from "@/components/review-stars";
import { Button } from "@/components/ui/button";
import {
  Credenza,
  CredenzaBody,
  CredenzaClose,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@/components/ui/credenza";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n-react";
import type { MessageKey } from "@/lib/messages";
import {
  REVIEW_BODY_MAX_LENGTH,
  REVIEW_BODY_MIN_LENGTH,
} from "@/lib/review-core";
import type { ReviewDraft } from "@/lib/review-draft";

const ratingLabelKeys = [
  "reviews.ratingLabel.1",
  "reviews.ratingLabel.2",
  "reviews.ratingLabel.3",
  "reviews.ratingLabel.4",
  "reviews.ratingLabel.5",
] as const satisfies MessageKey[];

export type ReviewFormInitial = { rating: number | null; body: string };

/**
 * The rating and text fields of a review. The caller lays out the fields and
 * the submit button. `initial` is read only on mount.
 */
export function ReviewForm({
  initial,
  pending,
  onSubmit,
  className,
  children,
}: {
  initial: ReviewFormInitial;
  pending: boolean;
  onSubmit: (review: ReviewDraft) => void;
  className?: string;
  children: (form: { fields: ReactNode; canSubmit: boolean }) => ReactNode;
}) {
  const t = useT();
  const [rating, setRating] = useState(initial.rating);
  const [body, setBody] = useState(initial.body);
  const ratingLabelId = useId();
  const bodyId = useId();
  const missingCharacters = Math.max(
    0,
    REVIEW_BODY_MIN_LENGTH - body.trim().length,
  );
  const canSubmit = rating !== null && missingCharacters === 0 && !pending;
  const ratingLabel = rating === null ? undefined : ratingLabelKeys[rating - 1];

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (rating === null || !canSubmit) return;
    onSubmit({ rating, body });
  };

  const fields = (
    <FieldGroup>
      <Field>
        <FieldLabel id={ratingLabelId}>
          {t("reviews.composer.ratingLabel")}
        </FieldLabel>
        <div className="flex flex-wrap items-center gap-3">
          <ReviewStarInput
            value={rating ?? 0}
            onChange={setRating}
            disabled={pending}
            labelledBy={ratingLabelId}
            large
          />
          <span
            className="text-sm font-medium text-muted-foreground"
            aria-live="polite"
          >
            {ratingLabel ? t(ratingLabel) : ""}
          </span>
        </div>
      </Field>
      <Field>
        <FieldLabel htmlFor={bodyId}>
          {t("reviews.composer.bodyLabel")}
        </FieldLabel>
        <Textarea
          id={bodyId}
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
          }}
          disabled={pending}
          rows={6}
          maxLength={REVIEW_BODY_MAX_LENGTH}
          placeholder={t("reviews.comment.placeholder")}
          className="min-h-36 resize-y"
        />
        <span
          className="self-end text-xs text-muted-foreground tabular-nums"
          aria-live="polite"
        >
          {missingCharacters > 0
            ? t("reviews.composer.charactersNeeded", {
                count: missingCharacters,
              })
            : `${body.length}/${REVIEW_BODY_MAX_LENGTH}`}
        </span>
        <FieldDescription>
          {t("reviews.composer.bodyHint", { min: REVIEW_BODY_MIN_LENGTH })}
        </FieldDescription>
      </Field>
    </FieldGroup>
  );

  return (
    <form onSubmit={submit} className={className}>
      {children({ fields, canSubmit })}
    </form>
  );
}

export function ReviewSubmitButton({
  canSubmit,
  pending,
  editing,
  signedIn,
  className,
}: {
  canSubmit: boolean;
  pending: boolean;
  editing: boolean;
  /** Signed-out visitors sign in first. Their text is kept. */
  signedIn: boolean;
  className?: string;
}) {
  const t = useT();
  let label: MessageKey = "reviews.submitReview";
  if (!signedIn) label = "reviews.signInToSubmit";
  else if (editing) label = "reviews.updateReview";
  return (
    <Button type="submit" disabled={!canSubmit} className={className}>
      {pending ? <Spinner data-icon="inline-start" /> : null}
      {t(label)}
    </Button>
  );
}

/** The dialog for writing or editing a review on a listing page. */
export function ReviewComposer({
  open,
  onOpenChange,
  itemName,
  initial,
  editing,
  signedIn,
  pending,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemName: string;
  /** The saved review or an unsent draft. Read only when the dialog opens. */
  initial: ReviewFormInitial;
  editing: boolean;
  signedIn: boolean;
  pending: boolean;
  onSubmit: (review: ReviewDraft) => void;
}) {
  const t = useT();
  return (
    <Credenza open={open} onOpenChange={onOpenChange}>
      <CredenzaContent className="sm:max-w-lg" closeLabel={t("common.close")}>
        {/* The form mounts with the dialog, so each opening starts from the
            saved review instead of an abandoned edit. */}
        {open ? (
          <ReviewForm
            initial={initial}
            pending={pending}
            onSubmit={onSubmit}
            className="contents"
          >
            {({ fields, canSubmit }) => (
              <>
                <CredenzaHeader>
                  <CredenzaTitle>
                    {t(
                      editing
                        ? "reviews.composer.editTitle"
                        : "reviews.composer.title",
                      { name: itemName },
                    )}
                  </CredenzaTitle>
                  <CredenzaDescription>
                    {t("reviews.composer.description")}
                  </CredenzaDescription>
                </CredenzaHeader>
                <CredenzaBody>{fields}</CredenzaBody>
                <CredenzaFooter>
                  <CredenzaClose
                    render={
                      <Button type="button" variant="outline">
                        {t("common.cancel")}
                      </Button>
                    }
                  />
                  <ReviewSubmitButton
                    canSubmit={canSubmit}
                    pending={pending}
                    editing={editing}
                    signedIn={signedIn}
                  />
                </CredenzaFooter>
              </>
            )}
          </ReviewForm>
        ) : null}
      </CredenzaContent>
    </Credenza>
  );
}
