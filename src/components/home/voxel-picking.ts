import { isRenderedTile, tileSurface } from "./voxel-geometry";
import type { Point, SimulationTile } from "./voxel-simulation-types";

// Invert the vertex shader's orthographic projection. Along this ray both
// horizontal coordinates increase with height for every allowed camera angle.
export function pickTile(
  tiles: readonly SimulationTile[],
  [x, y]: Point,
  [yaw, tilt]: Point,
  trees: ReadonlyMap<string, number>,
) {
  const difference = x / (0.105 * Math.SQRT1_2);
  const sum = -(y / 0.105 + 0.6) / (0.39 + tilt);
  const cos = Math.cos(yaw),
    sin = Math.sin(yaw);
  const startX = ((sum + difference) * cos - (sum - difference) * sin) / 2;
  const startZ = ((sum + difference) * sin + (sum - difference) * cos) / 2;
  const dx = (0.42 * (cos - sin)) / (0.39 + tilt);
  const dz = (0.42 * (cos + sin)) / (0.39 + tilt);
  let nearest: SimulationTile | undefined;
  let height = -Infinity;
  for (const tile of tiles) {
    if (!isRenderedTile(tile)) continue;
    const enter = Math.max(
      -0.9,
      (tile.x - 0.5 - startX) / dx,
      (tile.z - 0.5 - startZ) / dz,
    );
    const trunk = trees.get(tile.id) ?? 0;
    const top =
      tileSurface(tile) +
      (trunk > 0.05
        ? trunk * 0.6 + 1.14
        : tile.structure?.kind === "wall"
          ? 1
          : 0);
    const exit = Math.min(
      top,
      (tile.x + 0.5 - startX) / dx,
      (tile.z + 0.5 - startZ) / dz,
    );
    if (exit >= enter && exit > height) {
      nearest = tile;
      height = exit;
    }
  }
  return nearest;
}
