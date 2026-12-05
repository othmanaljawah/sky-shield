// Portrait and landscape at runtime. Outside a stage the layout follows the screen: Phaser's
// game size and the 3D camera switch between 1600x900 and 900x1600 (same stage data in both). During a stage the layout
// stays fixed; turning the phone pauses the stage and asks the player to turn it back.

import type Phaser from 'phaser';
import { orientationFor, type Orientation } from '../core/orientation';
import type { AppContext } from './AppContext';
import { SCREEN_SIZES } from '../render3d/World3D';

export function currentScreenOrientation(): Orientation {
  return orientationFor(window.innerWidth, window.innerHeight);
}

/** Wires orientation handling and returns the function that applies the current layout. */
export function setupOrientation(ctx: AppContext, game: Phaser.Game): () => void {
  const root = document.documentElement;
  const sync = () => {
    // Phaser may measure the page before a phone has finished rotating, which left the canvas
    // fitted to the old screen shape (seen on Android). Fit it again once the rotation settles.
    for (const ms of [120, 450, 1000]) setTimeout(() => game.scale.refresh(), ms);
    const o = currentScreenOrientation();
    const inStage = ctx.layoutLocked;
    // The "turn your phone back" cover shows only while a stage runs in the other layout.
    root.dataset.rotateBack = String(inStage && o !== ctx.orientation);
    if (inStage || o === ctx.orientation) return;
    ctx.orientation = o;
    root.dataset.orientation = o;
    const size = SCREEN_SIZES[o];
    game.scale.setGameSize(size.width, size.height);
    ctx.world3d.setScreen(size.width, size.height);
  };
  root.dataset.orientation = ctx.orientation;
  window.addEventListener('resize', sync);
  window.addEventListener('orientationchange', sync);
  return sync;
}
