import { Number as EffectNumber } from "effect";
import {
  createActorGeometry,
  createTerrainGeometry,
  VERTEX_STRIDE,
} from "./voxel-geometry";
import { createEffectsGeometry } from "./voxel-effects-geometry";
import { createFloraGeometry } from "./voxel-flora-geometry";
import {
  createSimulation,
  getSimulationSummary,
  INITIAL_SIMULATION_SEED,
} from "./voxel-simulation";
import { itemAt } from "@/lib/item-at";

export type StillFace = {
  id: string;
  points: string;
  depth: number;
  color: string;
};

/**
 * The caption values before the page hydrates. They are the same for every
 * seed at the start of a round, apart from the camp traits.
 */
export const fallbackSummary = getSimulationSummary(
  createSimulation(INITIAL_SIMULATION_SEED),
);

/**
 * Builds the still scene for a seed: the first frame of the world that the
 * live renderer starts with the same seed.
 */
export function createStillScene(seed: number) {
  const state = createSimulation(seed);
  // The still scene keeps solid faces only and skips the grass to stay small.
  const vertices = [
    createTerrainGeometry(state),
    createFloraGeometry(state, undefined, false),
    createActorGeometry(state, new Map(), 0),
    createEffectsGeometry(state, 0),
  ].flatMap((mesh) =>
    Array.from(mesh.vertices.subarray(0, mesh.opaque * VERTEX_STRIDE)),
  );
  const faces: StillFace[] = [];
  const seen = new Set<string>();
  for (let offset = 0; offset < vertices.length; offset += VERTEX_STRIDE * 6) {
    const corners = [0, 1, 2, 5].map((index) => {
      const start = offset + index * VERTEX_STRIDE;
      return [
        itemAt(vertices, start),
        itemAt(vertices, start + 1),
        itemAt(vertices, start + 2),
      ] as const;
    });
    const id = corners.flat().join(":");
    // Overlapping actors can emit the same face twice. Draw it once so every
    // face keeps a unique key.
    if (seen.has(id)) continue;
    seen.add(id);
    const points = corners
      .map(
        ([x, y, z]) =>
          `${EffectNumber.round(300 + (x - z) * 19.5, 1)},${EffectNumber.round(270 + (x + z) * 10.7 - y * 23, 1)}`,
      )
      .join(" ");
    faces.push({
      id,
      points,
      depth: corners.reduce((sum, [x, y, z]) => sum + x + y + z, 0),
      color: `rgb(${vertices
        .slice(offset + 3, offset + 6)
        .map((value) => Math.round(value * 255))
        .join(" ")})`,
    });
  }
  faces.sort((a, b) => a.depth - b.depth);
  return { summary: getSimulationSummary(state), faces };
}
