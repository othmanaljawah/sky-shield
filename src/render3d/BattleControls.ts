// Battle camera gestures. One finger stays with the game (aim, fire, drag launchers); a second
// finger turns the view round the city (twist) and zooms it (pinch). Desktop: mouse wheel zooms,
// Q / E or the arrow keys turn, + / - zoom.
//
// While a two-finger gesture is on (and until every finger is lifted) `gesture` is true, so the
// stage stops firing at the first finger's spot.

import type { World3D } from './World3D';
import { wrapAngle } from './CityCamera';

/** Keyboard turn step (radians) and zoom step. */
const KEY_TURN = Math.PI / 8;
const KEY_ZOOM = 1.15;

export class BattleControls {
  private readonly pointers = new Map<number, { x: number; y: number }>();
  /** True from the moment a second finger lands until all fingers are lifted. */
  gesture = false;

  constructor(el: HTMLElement, private readonly world: World3D) {
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKey);
  }

  private get active(): boolean {
    return this.world.mode3d === 'stage';
  }

  private onDown = (e: PointerEvent): void => {
    if (!this.active) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size >= 2) this.gesture = true;
  };

  private onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) this.gesture = false;
  };

  private onMove = (e: PointerEvent): void => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev || !this.active) return;
    const next = { x: e.clientX, y: e.clientY };
    if (this.pointers.size === 2) {
      // Measured against the other finger: distance change zooms, angle change turns.
      const other = [...this.pointers.entries()].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(next.x - other.x, next.y - other.y);
      if (before > 10) this.world.zoomBattle(after / before);
      const a0 = Math.atan2(prev.y - other.y, prev.x - other.x);
      const a1 = Math.atan2(next.y - other.y, next.x - other.x);
      // Twisting the fingers clockwise turns the scene clockwise with them.
      this.world.turnBattle(wrapAngle(a1 - a0));
    }
    this.pointers.set(e.pointerId, next);
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.active) return;
    e.preventDefault();
    this.world.zoomBattle(Math.exp(-e.deltaY * 0.0015));
  };

  private onKey = (e: KeyboardEvent): void => {
    if (!this.active) return;
    const k = e.key.toLowerCase();
    if (k === 'q' || k === 'arrowleft') this.world.turnBattle(KEY_TURN);
    else if (k === 'e' || k === 'arrowright') this.world.turnBattle(-KEY_TURN);
    else if (k === '+' || k === '=' || k === 'arrowup') this.world.zoomBattle(KEY_ZOOM);
    else if (k === '-' || k === 'arrowdown') this.world.zoomBattle(1 / KEY_ZOOM);
  };
}
