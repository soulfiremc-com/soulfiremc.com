"use client";

import { MailOpen } from "lucide-react";
import { type SubmitEvent, useId, useState } from "react";
import { ReviewStarInput } from "@/components/review-stars";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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

export type ReviewComposerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemName: string;
  /** The saved review or an unsent draft. Read only when the dialog opens. */
  initial: { rating: number | null; body: string };
  editing: boolean;
  invited: boolean;
  pending: boolean;
  onSubmit: (review: ReviewDraft) => void;
};

/** The dialog for writing or editing a review. */
export function ReviewComposer(props: ReviewComposerProps) {
  const t = useT();
  return (
    <Credenza open={props.open} onOpenChange={props.onOpenChange}>
      <CredenzaContent className="sm:max-w-lg" closeLabel={t("common.close")}>
        {/* The form mounts with the dialog, so each opening starts from the
            saved review instead of an abandoned edit. */}
        {props.open ? <ReviewComposerForm {...props} /> : null}
      </CredenzaContent>
    </Credenza>
  );
}

function ReviewComposerForm({
  itemName,
  initial,
  editing,
  invited,
  pending,
  onSubmit,
}: ReviewComposerProps) {
  const t = useT();
  const [rating, setRating] = useState(initial.rating);
  const [body, setBody] = useState(initial.body);
  const ratingLabelId = useId();
  const bodyId = useId();
  const missingCharacters = Math.max(
    0,
    REVIEW_BODY_MIN_LENGTH - body.trim().length,
  );
  const valid = rating !== null && missingCharacters === 0;
  const ratingLabel = rating === null ? undefined : ratingLabelKeys[rating - 1];

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (rating === null || !valid || pending) return;
    onSubmit({ rating, body });
  };

  return (
    <form onSubmit={submit} className="contents">
      <CredenzaHeader>
        <CredenzaTitle>
          {t(
            editing ? "reviews.composer.editTitle" : "reviews.composer.title",
            {
              name: itemName,
            },
          )}
        </CredenzaTitle>
        <CredenzaDescription>
          {t("reviews.composer.description")}
        </CredenzaDescription>
      </CredenzaHeader>
      <CredenzaBody>
        <FieldGroup>
          {invited ? (
            <Alert>
              <MailOpen />
              <AlertTitle>{t("reviews.invite.noticeTitle")}</AlertTitle>
              <AlertDescription>
                {t("reviews.invite.noticeDescription")}
              </AlertDescription>
            </Alert>
          ) : null}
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
            <div className="flex items-start justify-between gap-4">
              <FieldDescription>
                {t("reviews.composer.bodyHint", {
                  min: REVIEW_BODY_MIN_LENGTH,
                })}
              </FieldDescription>
              <span
                className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums"
                aria-live="polite"
              >
                {missingCharacters > 0
                  ? t("reviews.composer.charactersNeeded", {
                      count: missingCharacters,
                    })
                  : `${body.length}/${REVIEW_BODY_MAX_LENGTH}`}
              </span>
            </div>
          </Field>
        </FieldGroup>
      </CredenzaBody>
      <CredenzaFooter>
        <CredenzaClose
          render={
            <Button type="button" variant="outline">
              {t("common.cancel")}
            </Button>
          }
        />
        <Button type="submit" disabled={!valid || pending}>
          {pending ? <Spinner data-icon="inline-start" /> : null}
          {t(editing ? "reviews.updateReview" : "reviews.submitReview")}
        </Button>
      </CredenzaFooter>
    </form>
  );
}
