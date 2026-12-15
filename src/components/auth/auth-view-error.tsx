"use client";

import { useAuth } from "@better-auth-ui/react";
import { Alert, AlertDescription } from "@/components/ui/alert";

export function AuthViewError() {
  const { localization } = useAuth();
  return (
    <Alert variant="destructive">
      <AlertDescription>{localization.errors.generic}</AlertDescription>
    </Alert>
  );
}
