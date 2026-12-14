"use client";

import {
  type AuthView,
  authMutationKeys,
  authQueryKeys,
} from "@better-auth-ui/core";
import type { PasskeyAuthClient } from "@better-auth-ui/core/plugins/passkey";
import { useAuth } from "@better-auth-ui/react";
import {
  usePasskeyAutoFill,
  useSignInPasskey,
} from "@better-auth-ui/react/plugins/passkey";
import { useAtomSet } from "@effect/atom-react";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { Fingerprint } from "lucide-react";
import { Effect } from "effect";
import { useCallback, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { websiteRuntime } from "@/lib/atom-runtime";
import { authRequest } from "@/lib/auth/auth-action";
import { useT } from "@/lib/i18n-react";
import { cn } from "@/lib/utils";

/** Loads the new session, then resumes the original destination. */
const finishPasskeySignInAtom = websiteRuntime.fn(
  Effect.fn("finishPasskeySignIn")(function* ({
    refreshSession,
    resume,
  }: {
    refreshSession: () => Promise<void>;
    resume: () => void;
  }) {
    yield* authRequest(refreshSession);
    resume();
  }),
);

export type PasskeyButtonProps = {
  /** @remarks `AuthView` */
  view?: AuthView;
};

/**
 * "Continue with Passkey" button rendered alongside the password sign-in form.
 *
 * Hidden on the sign-up view where passkey sign-in isn't applicable.
 *
 * @param view - Current auth view. Hides the button on `"signUp"`.
 */
export function PasskeyButton({ view }: PasskeyButtonProps) {
  const { authClient, redirectTo, navigate } =
    useAuth<PasskeyAuthClient>();
  const t = useT();
  const queryClient = useQueryClient();

  const finishSignIn = useAtomSet(finishPasskeySignInAtom, {
    mode: "promise",
  });
  const handleSuccess = useCallback(
    () =>
      finishSignIn({
        refreshSession: () =>
          queryClient.invalidateQueries(
            { queryKey: authQueryKeys.session },
            { cancelRefetch: false },
          ),
        resume: () => navigate({ to: redirectTo }),
      }),
    [finishSignIn, navigate, queryClient, redirectTo],
  );
  const fetchOptions = useMemo(
    () => ({ onSuccess: handleSuccess }),
    [handleSuccess],
  );

  const { mutate: signInPasskey, isPending: passkeyPending } =
    useSignInPasskey(authClient);

  // Surface passkeys in the browser's autofill dropdown on every view where
  // this button is shown.
  usePasskeyAutoFill(authClient, {
    enabled: view !== "signUp",
    fetchOptions,
  });

  const signInMutating = useIsMutating({
    mutationKey: authMutationKeys.signIn.all,
  });
  const signUpMutating = useIsMutating({
    mutationKey: authMutationKeys.signUp.all,
  });
  const isPending = signInMutating + signUpMutating > 0;

  // Passkey sign-in isn't relevant on the sign-up flow.
  if (view === "signUp") return null;

  return (
    <Button
      type="button"
      variant="outline"
      disabled={isPending}
      className={cn("w-full", isPending && "pointer-events-none opacity-50")}
      onClick={() => signInPasskey({ autoFill: false, fetchOptions })}
    >
      {passkeyPending ? <Spinner /> : <Fingerprint />}
      {t("auth.continueWithPasskey")}
    </Button>
  );
}
