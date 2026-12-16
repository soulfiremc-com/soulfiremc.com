import assert from "node:assert/strict";
import { Effect } from "effect";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  isRedirect,
  RouterProvider,
  type ParsedLocation,
} from "@tanstack/react-router";
import { LocaleLink } from "@/components/locale-link";
import { LocaleProvider } from "@/components/locale-provider";
import { Route as LangRoute } from "@/routes/{-$lang}/route";
import { effectTest } from "./effect-test";
import { rejection } from "./support/effect";

function parse(href: string): ParsedLocation {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: [href] }),
  });
  return router.parseLocation(router.history.location);
}

const englishRedirect = Effect.fn("englishRedirect")(function* (href: string) {
  const beforeLoad = LangRoute.options.beforeLoad;
  assert.ok(beforeLoad);
  const error = yield* rejection(() =>
    Promise.resolve(
      beforeLoad(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- beforeLoad reads only params and location
        {
          params: { lang: "en" },
          location: parse(href),
        } as unknown as Parameters<typeof beforeLoad>[0],
      ),
    ),
  );
  assert.ok(isRedirect(error));
  assert.equal(error.status, 308);
  return error.headers.get("Location");
});

effectTest(
  "/en URLs redirect to the unprefixed URL with an encoded path, query and fragment",
  () =>
    Effect.gen(function* () {
      for (const [path, target] of [
        ["/en", "/"],
        ["/en/download?os=linux#build", "/download?os=linux#build"],
        // Keep non-ASCII characters and reserved delimiters encoded in Location.
        ["/en/docs/%D0%BF%D1%80%D0%B8", "/docs/%D0%BF%D1%80%D0%B8"],
        ["/en/docs/a%3Fb", "/docs/a%3Fb"],
      ] as const) {
        const location = yield* englishRedirect(path);
        assert.equal(location, target);
      }
    }),
);

const renderLinks = Effect.fn("renderLinks")(function* (hrefs: string[]) {
  const root = createRootRoute({
    component: () =>
      createElement(LocaleProvider, {
        locale: "de",
        // oxlint-disable-next-line react/no-children-prop -- LocaleProvider types children as a required prop, which createElement's child arguments do not satisfy
        children: hrefs.map((href) =>
          createElement(LocaleLink, { key: href, href }, href),
        ),
      }),
  });
  const page = createRoute({ getParentRoute: () => root, path: "/$" });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({
      initialEntries: ["/de/docs/troubleshooting"],
    }),
  });
  yield* Effect.promise(() => router.load());
  const html = renderToString(createElement(RouterProvider, { router }));
  return [...html.matchAll(/<a ([^>]*)>/gu)].map((match) => ({
    href: /href="([^"]*)"/u.exec(match[1] ?? "")?.[1],
    active: (match[1] ?? "").includes('data-status="active"'),
  }));
});

effectTest("locale links route by path and keep queries and fragments", () =>
  Effect.gen(function* () {
    const links = yield* renderLinks([
      "/docs/troubleshooting#collect-a-useful-report",
      "/docs/troubleshooting?tab=linux",
      "#cli-flags",
      "/blog",
    ]);
    assert.deepEqual(links, [
      {
        href: "/de/docs/troubleshooting#collect-a-useful-report",
        active: true,
      },
      { href: "/de/docs/troubleshooting?tab=linux", active: false },
      { href: "#cli-flags", active: false },
      { href: "/blog", active: false },
    ]);
  }),
);
