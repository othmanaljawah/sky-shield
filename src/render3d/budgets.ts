// 3D performance budgets per quality level (see docs/PERF_BUDGETS.md).
// The static-scene numbers are checked by unit tests (tests/milestone8.test.ts), so a scenery
// change that blows the budget fails the build instead of being found on a phone.

import { LOD, type Mesh, type Object3D } from 'three';
import type { Quality } from './World3D';

export interface SceneBudget {
  /** Triangles in the static scene, all LOD chunks at full detail (worst case). */
  staticTriangles: number;
  /** Meshes in the world before any threats: scenery, roads, and city life (cars and people are
   * instanced, so their count adds no draw calls). Raised by 10 in 0.10.0 for roads, lamps and life. */
  staticDrawCalls: number;
  /** Whole frame, measured with ?debug on the boss stage at its busiest. */
  frameDrawCalls: number;
  frameTriangles: number;
  /** Textures created by the 3D world (all small canvas textures). */
  textures: number;
}

export const PERF_BUDGETS: Record<Quality, SceneBudget> = {
  low: { staticTriangles: 15_000, staticDrawCalls: 40, frameDrawCalls: 160, frameTriangles: 60_000, textures: 3 },
  // 0.26.0: Medium static triangles raised 25k -> 27k for the stadium, police station, hotel,
  // entertainment centre and district street lamps (High and Low fit their old budgets).
  medium: { staticTriangles: 27_000, staticDrawCalls: 55, frameDrawCalls: 170, frameTriangles: 70_000, textures: 3 },
  // High also draws shadow casters a second time into the shadow map.
  high: { staticTriangles: 30_000, staticDrawCalls: 60, frameDrawCalls: 340, frameTriangles: 140_000, textures: 3 },
};

export interface SceneCount {
  drawCalls: number;
  triangles: number;
}

/** Counts meshes and triangles under a root; LOD objects count only their most detailed level. */
export function countScene(root: Object3D): SceneCount {
  let drawCalls = 0;
  let triangles = 0;
  const visit = (o: Object3D) => {
    if (!o.visible) return;
    if (o instanceof LOD) {
      if (o.levels.length) visit(o.levels[0].object);
      return;
    }
    const m = o as Mesh;
    if (m.isMesh) {
      drawCalls++;
      const g = m.geometry;
      triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  return { drawCalls, triangles: Math.round(triangles) };
}
