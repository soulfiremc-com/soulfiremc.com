import assert from "node:assert/strict";
import { test } from "bun:test";
import { AuthProvider } from "@better-auth-ui/react";
import { createEip1193WalletConnector } from "@better-auth-ui/core/plugins/siwe";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Admin } from "@/components/auth/admin/admin";
import { Auth } from "@/components/auth/auth";
import { Organization } from "@/components/auth/organization/organization";
import { OrganizationMembers } from "@/components/auth/organization/organization-members";
import { Settings } from "@/components/auth/settings/settings";
import { WalletAccounts } from "@/components/auth/siwe/wallet-accounts";
import { authUiLocale } from "@/lib/auth/auth-ui-locale";
import { authClient } from "@/lib/auth-client";
import { organizationPlugin } from "@/lib/auth/organization-plugin";
import { siwePlugin } from "@/lib/auth/siwe-plugin";
import { AUTH_UI_VIEW_PATHS } from "@/lib/auth-ui-config";

const plugins = [
  organizationPlugin(),
  siwePlugin({
    connector: createEip1193WalletConnector(),
    domain: "localhost",
    uri: "http://localhost",
  }),
];

function render(view: ReactNode, configuredPlugins = plugins) {
  return renderToStaticMarkup(
    <AuthProvider
      navigate={() => undefined}
      authClient={authClient}
      plugins={configuredPlugins}
      locale={authUiLocale("de", configuredPlugins)}
      viewPaths={AUTH_UI_VIEW_PATHS}
    >
      {view}
    </AuthProvider>,
  );
}

function expectAlert(view: ReactNode, configuredPlugins = plugins) {
  const html = render(view, configuredPlugins);
  assert.match(html, /role="alert"/u);
  assert.match(html, /Etwas ist schiefgelaufen/u);
  assert.doesNotMatch(html, /private-path|sign-in|<form|<button/u);
}

test("unavailable views show a localized alert without reflecting the path or listing configured views", () => {
  expectAlert(<Auth path="" />);
  expectAlert(<Auth path="private-path" />);
  expectAlert(<Settings path="private-path" />);
  expectAlert(<Settings path="activity" />);
  expectAlert(<Admin path="" />);
  expectAlert(<Organization path="private-path" />);
  expectAlert(<Organization view="roles" />);
  expectAlert(<WalletAccounts />);
});

test("plugin components report missing plugins before invoking their hooks", () => {
  expectAlert(<Organization path="settings" />, []);
  expectAlert(<OrganizationMembers />, []);
  expectAlert(<Admin path="users" />, []);
  expectAlert(<WalletAccounts />, []);
});

test("invalid member table limits never mount the table", () => {
  for (const pageSize of [0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    const html = render(<OrganizationMembers pageSize={pageSize} />);
    assert.match(html, /role="alert"/u);
    assert.doesNotMatch(html, /<table|<button/u);
  }
});

test("the built-in auth error view still renders its recovery action", () => {
  const html = render(<Auth path="error" />);
  assert.match(html, /<button/u);
  assert.doesNotMatch(html, /role="alert"/u);
});
