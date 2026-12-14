"use client";

import { useAuth, useAuthPlugin } from "@better-auth-ui/react";
import { DateTime } from "effect";
import { Fingerprint, Pencil, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { passkeyPlugin } from "@/lib/auth/passkey-plugin";
import { useLocale } from "@/lib/i18n-react";

import {
  DeletePasskeyDialog,
  type ListedPasskey,
} from "./delete-passkey-dialog";
import { RenamePasskeyDialog } from "./rename-passkey-dialog";

export type PasskeyProps = {
  passkey: ListedPasskey;
};

export function Passkey({ passkey }: PasskeyProps) {
  const { localization } = useAuth();
  const { localization: passkeyLocalization } = useAuthPlugin(passkeyPlugin);
  const locale = useLocale();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);

  const passkeyName = passkey.name || passkeyLocalization.passkey;

  return (
    <Item>
      <ItemMedia variant="icon">
        <Fingerprint />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{passkeyName}</ItemTitle>
        <ItemDescription>
          {DateTime.formatLocal(DateTime.makeUnsafe(passkey.createdAt), {
            locale,
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button variant="outline" size="sm" onClick={() => setRenameOpen(true)}>
          <Pencil />
          {passkeyLocalization.renamePasskey}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setDeleteOpen(true)}
          aria-label={passkeyLocalization.deletePasskey.replace(
            "{{name}}",
            passkeyName,
          )}
        >
          <X />

          {localization.settings.delete}
        </Button>

        <DeletePasskeyDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          passkey={passkey}
        />
        <RenamePasskeyDialog
          open={renameOpen}
          onOpenChange={setRenameOpen}
          passkey={passkey}
        />
      </ItemActions>
    </Item>
  );
}
