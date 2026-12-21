"use client";

import { useAtomSet } from "@effect/atom-react";
import {
  type QueryClient,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { diagramAtom } from "@/lib/mermaid-atoms";
import { useTheme } from "next-themes";
import {
  Component,
  type ReactNode,
  Suspense,
  useDeferredValue,
  useId,
} from "react";
import { useHydrated } from "@tanstack/react-router";

export function Mermaid({ chart }: { chart: string }) {
  const mounted = useHydrated();
  const queryClient = useQueryClient();
  const id = useId();

  const placeholder = (
    <div
      aria-hidden="true"
      className="my-6 h-40 animate-pulse rounded-lg bg-fd-muted"
    />
  );

  if (!mounted) return placeholder;

  // Keep the diagram's loading and error states local. Without these
  // boundaries, the lazy import suspends the whole docs page, and a chart
  // with a syntax error replaces the page with the route error screen.
  return (
    <MermaidErrorBoundary chart={chart} queryClient={queryClient}>
      <Suspense fallback={placeholder}>
        <MermaidContent chart={chart} id={id} />
      </Suspense>
    </MermaidErrorBoundary>
  );
}

class MermaidErrorBoundary extends Component<
  { chart: string; queryClient: QueryClient; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error) {
    // Drop a rejected import or render so a later visit can try it again.
    this.props.queryClient.removeQueries({
      queryKey: ["mermaid", this.props.chart],
      predicate: (query) => query.state.error === error,
    });
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <pre className="my-6 overflow-x-auto rounded-lg border p-4 text-sm">
        <code>{this.props.chart}</code>
      </pre>
    );
  }
}

function MermaidContent({ chart, id }: { chart: string; id: string }) {
  // Keep the current diagram visible while the other theme renders.
  const theme = useDeferredValue(useTheme().resolvedTheme);
  const render = useAtomSet(diagramAtom({ id, theme, chart }), {
    mode: "promise",
  });
  const {
    data: { svg, bindFunctions },
  } = useSuspenseQuery({
    queryKey: ["mermaid", chart, theme, id],
    queryFn: () => render(),
    retry: false,
    staleTime: Infinity,
  });

  return (
    <div
      ref={(container) => {
        if (container) bindFunctions?.(container);
      }}
      className="[&>svg]:mx-auto [&>svg]:mt-6"
      // oxlint-disable-next-line react/no-danger -- Mermaid renders the diagram to an SVG string
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
