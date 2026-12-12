import { Number as EffectNumber } from "effect";
import type { Point } from "./voxel-simulation-types";

// Terrain meshes only include the two front faces. Stay within that quadrant.
export function cameraView(yaw: number, tilt: number): Point {
  return [
    EffectNumber.clamp(yaw, { minimum: -0.56, maximum: 0.56 }),
    EffectNumber.clamp(tilt, { minimum: -0.09, maximum: 0.09 }),
  ];
}
