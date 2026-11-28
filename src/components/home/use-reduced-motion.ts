import { useSyncExternalStore } from "react";

const query = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const media = globalThis.matchMedia(query);
  media.addEventListener("change", onChange);
  return () => {
    media.removeEventListener("change", onChange);
  };
}

function getPreference() {
  return globalThis.matchMedia(query).matches;
}

function getServerPreference() {
  return null;
}

export function useReducedMotion() {
  return useSyncExternalStore(subscribe, getPreference, getServerPreference);
}
