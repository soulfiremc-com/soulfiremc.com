import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import { websiteRuntime } from "./atom-runtime";
import { routeRequest } from "./effect-runtime";

type Diagram = { chart: string; theme: string | undefined; id: string };

const renderDiagram = Effect.fn("mermaid.render")(function* ({
  chart,
  theme,
  id,
}: Diagram) {
  const { default: mermaid } = yield* routeRequest(() => import("mermaid"));
  return yield* routeRequest(() => {
    // Configure Mermaid right before each render instead of on every
    // React render, which would repeat this global side effect.
    mermaid.initialize({
      startOnLoad: false,
      layout: "dagre",
      look: "classic",
      securityLevel: "loose",
      fontFamily: "inherit",
      themeCSS: "margin: 1.5rem auto 0;",
      theme: theme === "dark" ? "dark" : "default",
      // The dark theme's gray edge label box drops its text to 4.4:1.
      // Set both values so a light render does not keep the dark override.
      themeVariables: {
        edgeLabelBackground:
          theme === "dark" ? "#262626" : "rgba(232, 232, 232, 0.8)",
      },
    });
    return mermaid.render(id, chart.replaceAll(String.raw`\n`, "\n"));
  });
});

// Each diagram and theme can finish independently while a transition is pending.
export const diagramAtom = Atom.family((diagram: Diagram) =>
  websiteRuntime
    .fn(() => renderDiagram(diagram))
    .pipe(Atom.setIdleTTL("1 minute")),
);
