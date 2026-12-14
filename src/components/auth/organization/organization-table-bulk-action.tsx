"use client";

import { useAtomSet } from "@effect/atom-react";
import { Effect, Result } from "effect";
import { Trash2 } from "lucide-react";
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { websiteRuntime } from "@/lib/atom-runtime";
import { authRequest } from "@/lib/auth/auth-action";

/**
 * Sends one request per selected row at once and counts the ones that
 * succeeded. The error toaster reports each failure.
 */
const bulkActionAtom = websiteRuntime.fn(
  Effect.fn("organizationBulkAction")(function* ({
    requests,
    onSettled,
  }: {
    requests: ReadonlyArray<() => Promise<unknown>>;
    onSettled: (succeeded: number) => void;
  }) {
    const results = yield* Effect.forEach(
      requests,
      (request) => Effect.result(authRequest(request)),
      { concurrency: "unbounded" },
    );
    onSettled(results.filter(Result.isSuccess).length);
  }),
);

export function OrganizationTableBulkAction({
  actionLabel,
  cancelLabel,
  count,
  description,
  disabled,
  isPending,
  requests,
  onSettled,
  selectedLabel,
}: {
  actionLabel: string;
  cancelLabel: string;
  count: number;
  description: string;
  disabled?: boolean;
  isPending: boolean;
  /** One request for each selected row. */
  requests: () => ReadonlyArray<() => Promise<unknown>>;
  onSettled: (succeeded: number) => void;
  selectedLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const runBulkAction = useAtomSet(bulkActionAtom);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground text-sm tabular-nums">
        {selectedLabel.replace("{{count}}", String(count))}
      </span>
      <AlertDialog
        open={open}
        onOpenChange={(nextOpen) => !isPending && setOpen(nextOpen)}
      >
        <AlertDialogTrigger
          className={buttonVariants({ size: "sm", variant: "destructive" })}
          disabled={disabled || count === 0}
        >
          <Trash2 data-icon="inline-start" />
          {actionLabel}
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <Trash2 />
            </AlertDialogMedia>
            <AlertDialogTitle>{actionLabel}</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>
              {cancelLabel}
            </AlertDialogCancel>
            <Button
              disabled={isPending}
              onClick={() =>
                runBulkAction({
                  requests: requests(),
                  onSettled: (succeeded) => {
                    onSettled(succeeded);
                    setOpen(false);
                  },
                })
              }
              variant="destructive"
            >
              {isPending && <Spinner data-icon="inline-start" />}
              {actionLabel}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
