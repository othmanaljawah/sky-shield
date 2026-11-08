// Portrait and landscape. The battle map is round (threats come from every side), so both layouts
// play the same stage data: only the camera framing changes. The defence camera fits the same view
// circle into the free part of the screen in both shapes (render3d/World3D.frameStage), so a threat
// covers the same share of the screen and takes the same time to arrive. Fair by construction.

export type Orientation = 'landscape' | 'portrait';

/** Picks the layout for a screen size: portrait when taller than wide. */
export function orientationFor(width: number, height: number): Orientation {
  return height > width ? 'portrait' : 'landscape';
}
