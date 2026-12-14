import {
  authMutationKeys,
  authQueryKeys,
  getAuthErrorCode,
  getAuthErrorPresentation,
  isPasswordCompromisedError,
} from "@better-auth-ui/core";
import { oneTapMutationKeys } from "@better-auth-ui/core/plugins/one-tap";
import { useAtomSet } from "@effect/atom-react";
import {
  matchMutation,
  matchQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";

import { logAuthUiErrorAtom } from "@/lib/auth/auth-action";
import { useAuthErrorMessage } from "@/lib/auth/use-auth-error-message";

export function ErrorToaster() {
  const getErrorMessage = useAuthErrorMessage();
  const queryClient = useQueryClient();
  const logAuthUiError = useAtomSet(logAuthUiErrorAtom);

  useEffect(() => {
    const queryCache = queryClient.getQueryCache();
    const previousQueryOnError = queryCache.config.onError;

    queryCache.config.onError = (error, query) => {
      previousQueryOnError?.(error, query);

      if (!matchQuery({ queryKey: authQueryKeys.all }, query)) return;
      if (getAuthErrorPresentation(query.meta) !== "toast") return;

      if (getAuthErrorCode(error) === "EMAIL_NOT_VERIFIED") return;
      const message = getErrorMessage(error);
      if (message) {
        logAuthUiError({ message: "[Better Auth UI]", error });
        toast.error(message);
      }
    };

    const mutationCache = queryClient.getMutationCache();
    const previousMutationOnError = mutationCache.config.onError;

    mutationCache.config.onError = (
      error,
      variables,
      onMutateResult,
      mutation,
      context,
    ) => {
      previousMutationOnError?.(
        error,
        variables,
        onMutateResult,
        mutation,
        context,
      );

      if (!matchMutation({ mutationKey: authMutationKeys.all }, mutation)) {
        return;
      }
      if (getAuthErrorPresentation(mutation.meta) !== "toast") return;
      // Every form that sets a new password renders this one against the
      // password field, so a toast would just repeat it.
      if (isPasswordCompromisedError(error)) return;

      if (
        getAuthErrorCode(error) === "EMAIL_NOT_VERIFIED" &&
        !matchMutation({ mutationKey: oneTapMutationKeys.prompt }, mutation)
      ) {
        return;
      }
      const message = getErrorMessage(error, mutation.options.mutationKey);
      if (message) {
        logAuthUiError({ message: "[Better Auth UI]", error });
        toast.error(message);
      }
    };

    return () => {
      if (previousQueryOnError) {
        queryCache.config.onError = previousQueryOnError;
      } else {
        delete queryCache.config.onError;
      }
      if (previousMutationOnError) {
        mutationCache.config.onError = previousMutationOnError;
      } else {
        delete mutationCache.config.onError;
      }
    };
  }, [queryClient, getErrorMessage, logAuthUiError]);

  return null;
}
