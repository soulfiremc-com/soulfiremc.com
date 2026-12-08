import { createAuthPlugin } from "@better-auth-ui/core";
import {
  usernamePlugin as coreUsernamePlugin,
  type UsernamePluginOptions,
} from "@better-auth-ui/core/plugins/username";

import { lazyAuthUi } from "@/lib/auth/lazy-auth-ui";

const SignInUsername = lazyAuthUi("SignInUsername");
const UsernameField = lazyAuthUi("UsernameField");

type CoreUsernameField = ReturnType<
  typeof coreUsernamePlugin
>["additionalFields"][number];

/**
 * The core plugin's declarations type an absent `required` as
 * `required?: undefined`, which `AdditionalField` rejects. Leave the key out
 * when it has no value.
 */
function withoutUndefinedRequired({ required, ...field }: CoreUsernameField) {
  return required === undefined ? field : { ...field, required };
}

export const usernamePlugin = createAuthPlugin(
  coreUsernamePlugin.id,
  (options: UsernamePluginOptions = {}) => {
    const { _localizationResolver: resolveCoreLocalization, ...core } =
      coreUsernamePlugin(options);

    return {
      ...core,
      additionalFields: core.additionalFields
        ?.map(withoutUndefinedRequired)
        .map((field) =>
          field.name === "username"
            ? {
                ...field,
                render: UsernameField,
              }
            : field,
        ),
      _localizationResolver: (
        ...args: Parameters<typeof resolveCoreLocalization>
      ) => {
        const resolved = resolveCoreLocalization(...args);
        return {
          ...resolved,
          additionalFields: resolved.additionalFields.map(
            withoutUndefinedRequired,
          ),
        };
      },
      views: {
        auth: { signIn: SignInUsername },
      },
    };
  },
);
