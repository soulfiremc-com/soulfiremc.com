"use client";

import { fileToBase64 } from "@better-auth-ui/core";
import type { OrganizationAuthClient } from "@better-auth-ui/core/plugins/organization";
import { useAuth, useAuthPlugin } from "@better-auth-ui/react";
import {
  useActiveOrganization,
  useHasPermission,
  useUpdateOrganization,
} from "@better-auth-ui/react/plugins/organization";
import { useAtomSet } from "@effect/atom-react";
import { Trash2, Upload } from "lucide-react";
import { type ChangeEvent, useRef, useState } from "react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { deleteImageAtom, uploadImageAtom } from "@/lib/auth/image-actions";
import { organizationPlugin } from "@/lib/auth/organization-plugin";
import { cn } from "@/lib/utils";
import { OrganizationLogo } from "./organization-logo";

export type ChangeOrganizationLogoProps = {
  className?: string;
};

export function ChangeOrganizationLogo({
  className,
}: ChangeOrganizationLogoProps) {
  const { authClient, localization } = useAuth<OrganizationAuthClient>();
  const { logo, localization: organizationLocalization } =
    useAuthPlugin(organizationPlugin);

  const { data: activeOrganization, isPending: activeOrganizationPending } =
    useActiveOrganization(authClient);
  const canUpdate = useHasPermission(authClient, {
    permissions: { organization: ["update"] },
  });

  const { mutate: updateOrganization, isPending: updatePending } =
    useUpdateOrganization(authClient);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const isPending = updatePending || isUploading || isDeleting;

  const uploadImage = useAtomSet(uploadImageAtom);
  const deleteImage = useAtomSet(deleteImageAtom);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !activeOrganization || !canUpdate.data?.success) return;

    e.target.value = "";

    setIsUploading(true);
    uploadImage({
      file,
      config: logo,
      encode: fileToBase64,
      onUploaded: (image) =>
        updateOrganization(
          { data: { logo: image } },
          {
            onSuccess: () =>
              toast.success(organizationLocalization.logoChangedSuccess),
            onSettled: () => setIsUploading(false),
          },
        ),
      onFailed: () => {
        setIsUploading(false);
        toast.error(localization.errors.imageUploadFailed);
      },
    });
  }

  function handleDelete() {
    if (!canUpdate.data?.success) return;
    const currentLogo = activeOrganization?.logo;

    updateOrganization(
      { data: { logo: "" } },
      {
        onSuccess: () => {
          if (!currentLogo) {
            toast.success(organizationLocalization.logoDeletedSuccess);
            return;
          }

          setIsDeleting(true);
          deleteImage({
            url: currentLogo,
            remove: logo.delete,
            onDeleted: () =>
              toast.success(organizationLocalization.logoDeletedSuccess),
            onFailed: () => toast.error(localization.errors.imageDeleteFailed),
            onSettled: () => setIsDeleting(false),
          });
        },
      },
    );
  }

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label aria-disabled={!activeOrganization}>
        {organizationLocalization.logo}
      </Label>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="flex items-center gap-4">
        {canUpdate.data?.success ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-auto w-auto rounded-full p-0"
            disabled={!activeOrganization || isPending}
            onClick={() => fileInputRef.current?.click()}
          >
            <OrganizationLogo
              size="lg"
              isPending={activeOrganizationPending}
              organization={activeOrganization}
            />
          </Button>
        ) : (
          <OrganizationLogo
            size="lg"
            isPending={activeOrganizationPending}
            organization={activeOrganization}
          />
        )}

        {(canUpdate.isPending || canUpdate.data?.success) && (
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                buttonVariants({ size: "sm", variant: "secondary" }),
              )}
              disabled={!activeOrganization || isPending || canUpdate.isPending}
            >
              {isPending && <Spinner />}

              {organizationLocalization.changeLogo}
            </DropdownMenuTrigger>

            <DropdownMenuContent align="start" className="min-w-fit">
              <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>
                <Upload className="text-muted-foreground" />

                {organizationLocalization.uploadLogo}
              </DropdownMenuItem>

              <DropdownMenuItem
                disabled={!activeOrganization?.logo}
                onClick={handleDelete}
                variant="destructive"
              >
                <Trash2 />

                {organizationLocalization.deleteLogo}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}
