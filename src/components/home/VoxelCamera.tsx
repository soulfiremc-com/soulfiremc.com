import { useRef } from "react";
import { useT } from "@/lib/i18n-react";
import { cameraView } from "./voxel-camera";
import type { Point } from "./voxel-simulation-types";

export function VoxelCamera({
  onView,
  onStrike,
}: {
  onView: (view: Point) => void;
  onStrike: (position?: Point) => void;
}) {
  const t = useT();
  const view = useRef<Point>([0, 0]);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    start: Point;
    moved: boolean;
  } | null>(null);
  function update(next: Point) {
    view.current = next;
    onView(next);
  }
  return (
    <button
      type="button"
      className="voxel-camera"
      aria-label={t("simulation.lightning")}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          start: view.current,
          moved: false,
        };
      }}
      onPointerMove={(event) => {
        const gesture = drag.current;
        if (!gesture || gesture.id !== event.pointerId) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (!gesture.moved && Math.hypot(dx, dy) < 5) return;
        gesture.moved = true;
        const width = event.currentTarget.clientWidth;
        update(
          cameraView(
            gesture.start[0] + (dx * 2) / width,
            gesture.start[1] - (dy * 0.45) / width,
          ),
        );
      }}
      onLostPointerCapture={(event) => {
        if (drag.current?.id === event.pointerId) drag.current = null;
      }}
      onPointerUp={(event) => {
        const gesture = drag.current;
        if (gesture?.id === event.pointerId && !gesture.moved)
          onStrike([event.clientX, event.clientY]);
      }}
      onClick={(event) => {
        if (event.detail === 0) onStrike();
      }}
      onKeyDown={(event) => {
        const [yaw, tilt] = view.current;
        switch (event.key) {
          case "ArrowLeft": {
            update(cameraView(yaw - 0.12, tilt));
            break;
          }
          case "ArrowRight": {
            update(cameraView(yaw + 0.12, tilt));
            break;
          }
          case "ArrowUp": {
            update(cameraView(yaw, tilt + 0.03));
            break;
          }
          case "ArrowDown": {
            update(cameraView(yaw, tilt - 0.03));
            break;
          }
          case "Home": {
            update([0, 0]);
            break;
          }
          default: {
            return;
          }
        }
        event.preventDefault();
      }}
    />
  );
}
