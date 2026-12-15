import { type ComponentType, Suspense } from "react";
import { preloadedModule } from "@/lib/preloaded-module";

type AuthUiComponents = typeof import("./ui-components");

export const { preload: preloadAuthUi, useModule: useAuthUi } = preloadedModule(
  () => import("./ui-components"),
);

/**
 * Returns a component that renders the named auth UI component once its chunk
 * has loaded. Plugins register these so the shared entry chunk does not carry
 * the auth forms and settings cards that only auth, account, and admin pages
 * render.
 */
export function lazyAuthUi<Name extends keyof AuthUiComponents>(
  name: Name,
): AuthUiComponents[Name] {
  function LoadedAuthUi(props: object) {
    const Component = useAuthUi()[name] as ComponentType<object>;
    return <Component {...props} />;
  }

  function LazyAuthUi(props: object) {
    return (
      <Suspense fallback={null}>
        <LoadedAuthUi {...props} />
      </Suspense>
    );
  }
  LazyAuthUi.displayName = `LazyAuthUi(${name})`;

  return LazyAuthUi as unknown as AuthUiComponents[Name];
}
