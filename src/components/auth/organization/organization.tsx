"use client";

import { AuthViewError } from "@/components/auth/auth-view-error";
import { type AuthTarget, hasAuthTarget } from "@/lib/auth-ui-config";
import { Record as EffectRecord } from "effect";
import type {
  OrganizationAuthClient,
  OrganizationView,
} from "@better-auth-ui/core/plugins/organization";
import { useAuth, useAuthenticate, useAuthPlugin } from "@better-auth-ui/react";
import {
  useActiveOrganization,
  useHasPermission,
} from "@better-auth-ui/react/plugins/organization";
import {
  ShieldCheck as RolesIcon,
  Settings as SettingsIcon,
  UsersRound as TeamsIcon,
  User2 as UserIcon,
} from "lucide-react";
import { useEffect, useMemo } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { organizationPlugin } from "@/lib/auth/organization-plugin";
import { cn } from "@/lib/utils";
import { OrganizationPeople } from "./organization-people";
import { OrganizationRoles } from "./organization-roles";
import { OrganizationSettings } from "./organization-settings";
import { OrganizationTeams } from "./organization-teams";

export type OrganizationProps = AuthTarget<OrganizationView | string> & {
  className?: string;
  hideNav?: boolean;
};

/**
 * Organization management shell: tabs for profile / danger zone and for
 * people (members / invitations). Path segments come from
 * `useAuthPlugin(organizationPlugin).viewPaths.organization`.
 */
export function Organization(props: OrganizationProps) {
  const { plugins } = useAuth();
  if (!hasAuthTarget(props.view, props.path) || !plugins.some((plugin) => plugin.id === organizationPlugin.id))
    return <AuthViewError />;
  return <OrganizationContent {...props} />;
}

function OrganizationContent({
  className,
  hideNav,
  path,
  view,
}: OrganizationProps) {
  const { authClient, basePaths, localization, navigate, plugins } =
    useAuth<OrganizationAuthClient>();
  useAuthenticate(authClient);

  const {
    localization: organizationLocalization,
    viewPaths: organizationViewPaths,
    slug,
    slugPrefix,
    teams,
    dynamicAccessControl,
  } = useAuthPlugin(organizationPlugin);

  const { data: activeOrganization, isPending } =
    useActiveOrganization(authClient);
  const extensionTabs = useMemo(
    () => plugins.flatMap((plugin) => plugin.organizationTabs ?? []),
    [plugins],
  );
  const rolesEnabled = dynamicAccessControl?.enabled === true;
  const currentView = useMemo(() => {
    const matches = (id: string, segment: string | undefined) =>
      view ? id === view : segment === path;
    const builtin = EffectRecord.toEntries(organizationViewPaths.organization)
      .find(([id, segment]) =>
        (id !== "roles" || rolesEnabled) &&
        (id !== "teams" || teams) &&
        matches(id, segment),
      );
    return builtin?.[0] ?? extensionTabs.find((tab) => matches(tab.id, tab.path))?.id;
  }, [extensionTabs, view, path, organizationViewPaths.organization, rolesEnabled, teams]);

  const canReadRoles = useHasPermission(authClient, {
    organizationId: activeOrganization?.id,
    permissions: { ac: ["read"] },
    enabled: Boolean(currentView) && rolesEnabled && Boolean(activeOrganization?.id),
  });

  useEffect(() => {
    if (currentView && !isPending && !activeOrganization) {
      navigate({
        to: `${basePaths.settings}/${organizationViewPaths.settings?.organizations}`,
        replace: true,
      });
    }
  }, [
    basePaths.settings,
    currentView,
    isPending,
    navigate,
    organizationViewPaths.settings?.organizations,
    activeOrganization,
  ]);

  if (!currentView) return <AuthViewError />;

  if (!isPending && !activeOrganization) {
    return null;
  }

  const selectedView =
    currentView === "roles" &&
    !canReadRoles.isPending &&
    !canReadRoles.data?.success
      ? "settings"
      : currentView;

  return (
    <Tabs
      value={selectedView}
      className={cn("w-full gap-4 md:gap-6", className)}
    >
      <div className={cn(hideNav && "hidden")}>
        <TabsList aria-label={localization.settings.settings}>
          <TabsTrigger
            value="settings"
            className="gap-1"
            onClick={() =>
              navigate({
                to: slug
                  ? `${basePaths.organization}/${slugPrefix}${slug}/${organizationViewPaths.organization.settings}`
                  : `${basePaths.organization}/${organizationViewPaths.organization.settings}`,
              })
            }
          >
            <SettingsIcon className="text-muted-foreground" />

            {localization.settings.settings}
          </TabsTrigger>

          {teams && (
            <TabsTrigger
              value="teams"
              className="gap-1"
              onClick={() =>
                navigate({
                  to: slug
                    ? `${basePaths.organization}/${slugPrefix}${slug}/${organizationViewPaths.organization.teams}`
                    : `${basePaths.organization}/${organizationViewPaths.organization.teams}`,
                })
              }
            >
              <TeamsIcon className="text-muted-foreground" />
              {organizationLocalization.teams}
            </TabsTrigger>
          )}

          {rolesEnabled && (
            <TabsTrigger
              disabled={canReadRoles.isPending || !canReadRoles.data?.success}
              value="roles"
              className="gap-1"
              onClick={() =>
                navigate({
                  to: slug
                    ? `${basePaths.organization}/${slugPrefix}${slug}/${organizationViewPaths.organization.roles}`
                    : `${basePaths.organization}/${organizationViewPaths.organization.roles}`,
                })
              }
            >
              <RolesIcon className="text-muted-foreground" />
              {organizationLocalization.roles}
            </TabsTrigger>
          )}

          {extensionTabs.map((tab) => (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              onClick={() =>
                navigate({
                  to: slug
                    ? `${basePaths.organization}/${slugPrefix}${slug}/${tab.path}`
                    : `${basePaths.organization}/${tab.path}`,
                })
              }
            >
              {tab.label}
            </TabsTrigger>
          ))}

          <TabsTrigger
            value="people"
            className="gap-1"
            onClick={() =>
              navigate({
                to: slug
                  ? `${basePaths.organization}/${slugPrefix}${slug}/${organizationViewPaths.organization.people}`
                  : `${basePaths.organization}/${organizationViewPaths.organization.people}`,
              })
            }
          >
            <UserIcon className="text-muted-foreground" />

            {organizationLocalization.people}
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="settings" tabIndex={-1}>
        {activeOrganization && (
          <OrganizationSettings
            organizationId={activeOrganization.id}
            organizationSlug={activeOrganization.slug}
          />
        )}
      </TabsContent>

      <TabsContent value="people" tabIndex={-1}>
        <OrganizationPeople />
      </TabsContent>

      {teams && (
        <TabsContent value="teams" tabIndex={-1}>
          <OrganizationTeams />
        </TabsContent>
      )}

      {rolesEnabled && (
        <TabsContent value="roles" tabIndex={-1}>
          {canReadRoles.data?.success ? (
            <OrganizationRoles organizationId={activeOrganization?.id ?? ""} />
          ) : null}
        </TabsContent>
      )}

      {extensionTabs.map((tab) => {
        const Extension = tab.component;
        return (
          <TabsContent key={tab.id} value={tab.id} tabIndex={-1}>
            <Extension
              organizationId={activeOrganization?.id ?? ""}
              organizationSlug={activeOrganization?.slug ?? ""}
            />
          </TabsContent>
        );
      })}
    </Tabs>
  );
}
