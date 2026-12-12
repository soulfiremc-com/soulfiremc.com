import { Pause, Play, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useIsHydrated } from "@/components/auth/use-is-hydrated";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n-react";
import { VoxelFallback } from "./VoxelFallback";
import { VoxelCamera } from "./VoxelCamera";
import { createStillScene } from "./voxel-still-scene";
import { useReducedMotion } from "./use-reduced-motion";
import type { createVoxelRenderer } from "./voxel-renderer";

export function VoxelScene() {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<ReturnType<typeof createVoxelRenderer>>(null);
  // null follows the reduced motion preference until the visitor chooses.
  const [paused, setPaused] = useState<boolean | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  // Each visit starts a different world. The prerendered page cannot know the
  // seed, so the still scene appears once the page hydrates.
  // oxlint-disable-next-line react/hook-use-state -- The seed is fixed for the mounted scene.
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const hydrated = useIsHydrated();
  const reducedMotion = useReducedMotion();
  const ready = status === "ready";
  const still = useMemo(
    () => (hydrated && !ready ? createStillScene(seed) : null),
    [hydrated, ready, seed],
  );
  const stopped = paused ?? reducedMotion !== false;
  const playbackLabel = t(
    stopped
      ? "simulation.playSceneAnimation"
      : "simulation.pauseSceneAnimation",
  );
  useEffect(() => {
    let cancelled = false;
    void import("./voxel-renderer")
      .then(({ createVoxelRenderer: create }) => {
        if (cancelled || !canvasRef.current) return;
        const renderer = create(
          canvasRef.current,
          () => {
            rendererRef.current = null;
            setStatus("unavailable");
          },
          undefined,
          seed,
        );
        rendererRef.current = renderer;
        setStatus(renderer ? "ready" : "unavailable");
      })
      .catch(() => {
        if (!cancelled) setStatus("unavailable");
      });
    return () => {
      cancelled = true;
      rendererRef.current?.destroy();
      rendererRef.current = null;
    };
  }, [seed]);

  useEffect(() => {
    rendererRef.current?.setMotion(stopped, reducedMotion !== false);
  }, [stopped, reducedMotion, ready]);

  return (
    <section
      className="voxel-experience"
      aria-label={t("simulation.evolvingBotSimulation")}
    >
      <div
        className="voxel-stage"
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse" || event.buttons) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          rendererRef.current?.setPointer(
            ((event.clientX - bounds.left) * 2) / bounds.width - 1,
            ((event.clientY - bounds.top) * 2) / bounds.height - 1,
          );
        }}
        onPointerLeave={() => {
          rendererRef.current?.setPointer(0, 0);
        }}
      >
        {still && <VoxelFallback faces={still.faces} />}
        <canvas
          ref={canvasRef}
          className="voxel-canvas"
          data-ready={ready}
          aria-hidden="true"
        />
        {ready && (
          <VoxelCamera
            onStrike={(position) => rendererRef.current?.strike(position)}
            onView={(view) => rendererRef.current?.setView(view)}
          />
        )}
      </div>
      {ready && (
        <div className="voxel-toolbar">
          <Zap aria-hidden="true" size={16} />
          <span>{t("simulation.lightning")}</span>
          <Button
            variant="outline"
            size="icon"
            onClick={() => {
              setPaused(!stopped);
            }}
            aria-label={playbackLabel}
            title={playbackLabel}
          >
            {stopped ? <Play /> : <Pause />}
          </Button>
        </div>
      )}
      <p className="sr-only">
        {t("simulation.localSimulationNoMinecraftServerConnection")}
      </p>
    </section>
  );
}
