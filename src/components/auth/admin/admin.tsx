"use client";

import { AuthViewError } from "@/components/auth/auth-view-error";
import { type AuthTarget, hasAuthTarget } from "@/lib/auth-ui-config";
import type { AdminView } from "@better-auth-ui/core";
import { useAuth, useAuthenticate, useAuthPlugin } from "@better-auth-ui/react";
import { ShieldAlertIcon, UsersIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { adminPlugin } from "@/lib/auth/admin-plugin";
import { cn } from "@/lib/utils";

import { AdminUsers } from "./admin-users";

export type AdminProps = AuthTarget<AdminView | string> & {
  className?: string;
  hideNav?: boolean;
};

/** Render a finite, static administration route and plugin-contributed tabs. */
export function Admin(props: AdminProps) {
  const { plugins } = useAuth();
  if (!hasAuthTarget(props.view, props.path) || !plugins.some((plugin) => plugin.id === adminPlugin.id))
    return <AuthViewError />;
  return <AdminViewContent {...props} />;
}

function AdminViewContent({ className, hideNav, path, view }: AdminProps) {
  const { authClient, basePaths, Link, plugins, viewPaths } = useAuth();
  const { localization } = useAuthPlugin(adminPlugin);
  useAuthenticate(authClient);

  const contributedTabs = plugins.flatMap((plugin) => plugin.adminTabs ?? []);
  const currentView =
    view ??
    (viewPaths.admin.users === path ? "users" : undefined) ??
    contributedTabs.find((tab) => tab.path === path)?.id;
  const contributedView = contributedTabs.find((tab) => tab.id === currentView);

  return (
    <div className={cn("flex w-full flex-col gap-6", className)}>
      <h1 className="text-2xl font-semibold tracking-tight">
        {localization.admin}
      </h1>

      {!hideNav && (
        <nav
          aria-label={localization.admin}
          className="flex gap-1 overflow-x-auto border-b"
        >
          <Button
            aria-current={currentView === "users" ? "page" : undefined}
            render={
              <Link href={`${basePaths.admin}/${viewPaths.admin.users}`}>
                <UsersIcon />
                {localization.users}
              </Link>
            }
            nativeButton={false}
            className="rounded-b-none"
            variant={currentView === "users" ? "secondary" : "ghost"}
          />

          {contributedTabs.map((tab) => (
            <Button
              key={`${tab.id}-${tab.path}`}
              aria-current={currentView === tab.id ? "page" : undefined}
              render={
                <Link href={`${basePaths.admin}/${tab.path}`}>
                  {tab.label}
                </Link>
              }
              nativeButton={false}
              className="rounded-b-none"
              variant={currentView === tab.id ? "secondary" : "ghost"}
            />
          ))}
        </nav>
      )}

      {currentView === "users" ? (
        <AdminUsers />
      ) : contributedView ? (
        <contributedView.component />
      ) : (
        <div className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-8 text-center">
          <ShieldAlertIcon className="size-8 text-muted-foreground" />
          <div className="flex flex-col gap-1">
            <h2 className="font-medium">{localization.unknownView}</h2>
            <p className="max-w-md text-sm text-muted-foreground">
              {localization.unknownViewDescription} &quot;{path ?? view}&quot;
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
