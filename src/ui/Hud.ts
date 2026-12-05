// In-stage HUD: shield bar, wave counter, radar, pause, and the buttons for
// defences and abilities. Built once; update() only touches values that change.

import type { FireControlView } from '../core/fireControl';
import type { ThreatBehavior } from '../core/types';
import { h, type UiRoot } from './UiRoot';
import { seconds } from './format';
import { COVERAGE_COLORS, MARGIN_COLORS } from '../scenes/art';

export interface HudButton {
  /** Stable key, e.g. "d:3" for a defence or "a:slow_time" for an ability. */
  key: string;
  kind: 'defense' | 'ability';
  shortKey: string;
  nameKey: string;
  color: string;
  /** Defences only: owned upgrade level, shown as a small badge from level 2. */
  level?: number;
  /** Interceptor launchers where the stage counts ammo: interceptors left (free load plus Arsenal stock). */
  ammo?: number;
  selected: boolean;
  /** 0..1, 1 = ready to use. */
  ready: number;
  active: boolean;
}

export interface RadarBlip {
  /** Map position divided by the spawn radius: -1..1, city at 0 (x east, y south). */
  x: number;
  y: number;
  behavior: ThreatBehavior;
  color: string;
}

/** A direction the next wave (or the current one) comes from. */
export interface RadarLane {
  /** Map angle in radians (0 = east, π/2 = south). */
  angle: number;
  color: string;
  /** True before the wave has started (shown as a pulsing mark). */
  soon: boolean;
}

export interface HudState {
  shield: number;
  wave: number;
  totalWaves: number;
  buttons: HudButton[];
  radar: {
    blips: RadarBlip[];
    /** Base and camera-view radii, as a share of the radar radius. */
    base: number;
    view: number;
    /**
     * Dusk stages: detection range in 64 directions (map angle k/64 of a turn, from east toward
     * south), as a share of the radar radius. Null when everything is detected.
     */
    detect: number[] | null;
    lanes: RadarLane[];
    slowed: boolean;
    /** Battle camera angle (radians): the radar turns with the view so its top is the screen's top. */
    rotation: number;
  };
  /** Coverage overlay on (shows the legend and lights the toggle). */
  coverage: boolean;
  /** Fire-control panel for the selected threat; null shows the "tap a threat" prompt. */
  fire: FireControlView | null;
}


/**
 * HUD buttons act on pointer-down (instant in battle). A keyboard press (Enter/Space on a focused
 * button) only sends a click, with detail 0, so that is handled too; mouse clicks are not doubled.
 */
function onPress(handler: (e: Event) => void): Record<string, (e: Event) => void> {
  return { onpointerdown: handler, onclick: (e: Event) => { if ((e as MouseEvent).detail === 0) handler(e); } };
}

/** Below this many interceptors the launcher's counter turns to a warning colour. */
const LOW_AMMO = 6;

export class Hud {
  private readonly shieldFill: HTMLElement;
  private readonly waveLabel: HTMLElement;
  private readonly buttonBar: HTMLElement;
  private readonly radar: HTMLCanvasElement;
  private readonly radarCtx: CanvasRenderingContext2D;
  private readonly coverageBtn: HTMLElement;
  private readonly legend: HTMLElement;
  /** Fire-control panel: rebuilt only when what it shows changes (times in tenths of a second). */
  private readonly fcPanel: HTMLElement;
  private fcKey = '';
  private lastCoverage: boolean | null = null;
  private buttons = new Map<string, { btn: HTMLElement; fill: HTMLElement; ammo: HTMLElement | null; state: string; ammoState: number | null }>();
  private lastWave = -1;
  private lastShield = -1;
  private radarClock = 0;
  private pulse = 0;
  private readonly subtitle: HTMLElement;
  private subtitleTimer: ReturnType<typeof setTimeout> | null = null;

  /** Shows a callout's subtitle for a few seconds (`kind` styles warnings differently). */
  showSubtitle(text: string, kind: string, seconds = 3): void {
    this.subtitle.textContent = text;
    this.subtitle.className = `callout-sub ${kind}`;
    this.subtitle.hidden = false;
    if (this.subtitleTimer) clearTimeout(this.subtitleTimer);
    this.subtitleTimer = setTimeout(() => { this.subtitle.hidden = true; }, seconds * 1000);
  }

  constructor(private readonly ui: UiRoot, private readonly onPause: () => void, private readonly onButton: (key: string) => void) {
    const t = ui.loc.t.bind(ui.loc);
    this.shieldFill = h('div', { class: 'bar-fill' });
    this.waveLabel = h('div', { class: 'wave' });
    this.buttonBar = h('div', { class: 'defense-bar' });
    this.radar = h('canvas', { class: 'radar', role: 'img', 'aria-label': t('hud.radar') });
    this.radarCtx = this.radar.getContext('2d')!;
    // View buttons: swing the camera to the most urgent threat, and show what the launchers cover.
    const press = (key: string) => (e: Event) => { e.stopPropagation(); this.onButton(key); };
    this.coverageBtn = h('button', { class: 'btn icon view-btn', 'aria-label': t('hud.coverage'), title: t('hud.coverage'), 'aria-pressed': 'false', ...onPress(press('v:coverage')) }, '◍');
    const swatch = (color: string, key: string) => h('span', { class: 'legend-item' }, h('span', { class: 'swatch', style: { background: color } }), t(key));
    this.legend = h('div', { class: 'coverage-legend', hidden: true },
      swatch(COVERAGE_COLORS.strong, 'hud.coverage_strong'), swatch(COVERAGE_COLORS.weak, 'hud.coverage_weak'), swatch(COVERAGE_COLORS.none, 'hud.coverage_none'));
    // Taps on the panel never reach the battle underneath.
    this.fcPanel = h('div', { class: 'fire-control', 'aria-live': 'polite', onpointerdown: (e: Event) => e.stopPropagation() });
    // Subtitles for radar and fire-control callouts (a visual alternative to the voice).
    this.subtitle = h('div', { class: 'callout-sub', role: 'status', 'aria-live': 'polite', hidden: true });
    ui.hudLayer.replaceChildren(
      h('div', { class: 'hud-top' },
        h('div', { class: 'shield' },
          h('span', { class: 'label' }, t('hud.shield')),
          h('div', { class: 'bar', role: 'progressbar', 'aria-label': t('hud.shield'), 'aria-valuemin': 0, 'aria-valuemax': 100 }, this.shieldFill),
        ),
        this.waveLabel,
        h('button', { class: 'btn icon view-btn', 'aria-label': t('hud.focus'), title: t('hud.focus'), ...onPress(press('v:focus')) }, '🎯'),
        this.coverageBtn,
        h('button', { class: 'btn icon', 'aria-label': t('hud.pause'), onclick: () => this.onPause() }, 'II'),
      ),
      this.legend,
      this.subtitle,
      this.fcPanel,
      this.buttonBar,
      this.radar,
    );
    // In portrait the fire panel sits just above the launcher dock, which can wrap to two rows on
    // narrow phones: keep its real height in a CSS variable (styles.css --dock-h).
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.syncDockHeight()).observe(this.buttonBar);
  }

  private syncDockHeight(): void {
    this.ui.hudLayer.style.setProperty('--dock-h', `${this.buttonBar.offsetHeight}px`);
  }

  /** The fire-control display: times, margin, hit chance, ammo and cost, advice, and the fire buttons. */
  private drawFireControl(v: FireControlView | null): void {
    const t = this.ui.loc.t.bind(this.ui.loc);
    const key = v
      ? [v.threatUid, v.defenseUid, seconds(v.timeToImpact), seconds(v.flightTime), v.margin == null ? '' : seconds(v.margin), v.color, v.hitChance == null ? '' : Math.round(v.hitChance * 100),
        v.salvoChance == null ? '' : Math.round(v.salvoChance * 100), v.ammoLeft, v.blocked, v.canFire, v.canSalvo, v.advice, this.ui.loc.language].join('|')
      : `none|${this.ui.loc.language}`;
    if (key === this.fcKey) return;
    this.fcKey = key;
    const p = this.fcPanel;
    if (!v) {
      p.classList.add('empty');
      p.replaceChildren(h('span', { class: 'fc-pick' }, t('fc.pick')));
      return;
    }
    p.classList.remove('empty');
    const chip = (text: string, cls = '', style?: Record<string, string>) => h('span', { class: `fc-chip ${cls}`, style }, text);
    const finite = (s: number) => Number.isFinite(s);
    const numbers = [
      finite(v.timeToImpact) ? chip(t('fc.impact', { s: seconds(v.timeToImpact) })) : null,
      finite(v.flightTime) ? chip(t('fc.flight', { s: seconds(v.flightTime) })) : null,
      v.margin != null && v.color
        // Colour plus a word, so colour is never the only cue.
        ? chip(`${t('fc.margin', { s: seconds(v.margin, true) })} · ${t(`fc.margin_${v.color}`)}`, `margin ${v.color}`, { borderColor: MARGIN_COLORS[v.color] })
        : null,
      v.hitChance != null ? chip(t('fc.chance', { p: Math.round(v.hitChance * 100) }), 'chance') : null,
      v.salvoChance != null ? chip(t('fc.salvo_chance', { p: Math.round(v.salvoChance * 100) }), 'chance') : null,
      v.ammoLeft != null ? chip(t('fc.ammo', { n: v.ammoLeft }), v.ammoLeft < 5 ? 'low' : '') : null,
      v.costShown ? chip(t('fc.cost', { cost: v.shotCost, value: v.threatValue })) : null,
    ];
    const fire = (shots: number) => (e: Event) => { e.stopPropagation(); this.onButton(`f:${shots}`); };
    const status = v.blocked ? t(`feedback.${v.blocked}`) : v.reload > 0 ? t('fc.reloading') : '';
    const parts: (HTMLElement | null)[] = [
      h('div', { class: 'fc-head' },
        h('span', { class: 'fc-name' }, t(v.threatNameKey)),
        h('span', { class: 'fc-via' }, `${t('fc.launcher')}: ${t(v.defenseNameKey)}`),
      ),
      h('div', { class: 'fc-numbers' }, ...numbers),
      v.advice ? h('p', { class: `fc-advice ${v.advice}` }, t(`advice.${v.advice}`)) : null,
      h('div', { class: 'fc-actions' },
        status ? h('span', { class: 'fc-status' }, status) : null,
        h('button', { class: 'btn primary fc-fire', disabled: !v.canFire, ...onPress(fire(1)) }, t('fc.fire')),
        v.salvoAllowed ? h('button', { class: 'btn fc-fire', disabled: !v.canSalvo, ...onPress(fire(2)) }, t('fc.fire2')) : null,
      ),
    ];
    p.replaceChildren(...parts.filter((x): x is HTMLElement => x != null));
  }

  update(s: HudState, dt: number): void {
    // Only touch the DOM when a value changes: style writes every frame are costly on low-end phones.
    const shieldPct = Math.round(s.shield * 100);
    if (shieldPct !== this.lastShield) {
      this.lastShield = shieldPct;
      this.shieldFill.style.width = `${shieldPct}%`;
      this.shieldFill.parentElement?.setAttribute('aria-valuenow', String(Math.round(shieldPct)));
      this.shieldFill.classList.toggle('low', s.shield < 0.35);
    }
    if (s.wave !== this.lastWave) {
      this.lastWave = s.wave;
      this.waveLabel.textContent = this.ui.loc.t('hud.wave', { current: s.wave, total: s.totalWaves });
    }
    for (const b of s.buttons) {
      const entry = this.buttons.get(b.key) ?? this.createButton(b);
      if (entry.ammo && b.ammo != null && b.ammo !== entry.ammoState) {
        entry.ammoState = b.ammo;
        entry.ammo.textContent = String(b.ammo);
        entry.ammo.classList.toggle('low', b.ammo < LOW_AMMO);
        entry.ammo.classList.toggle('empty', b.ammo === 0);
        const t = this.ui.loc.t.bind(this.ui.loc);
        entry.btn.setAttribute('aria-label', `${t('hud.select_defense', { name: t(b.nameKey) })}, ${t('fc.ammo', { n: b.ammo })}`);
      }
      // Reload fill in 2% steps is visually smooth and avoids a write on most frames.
      const state = `${b.selected}|${b.active}|${b.ready >= 1}|${Math.round(b.ready * 50)}`;
      if (state === entry.state) continue;
      entry.state = state;
      entry.btn.classList.toggle('selected', b.selected);
      entry.btn.classList.toggle('active', b.active);
      entry.btn.classList.toggle('ready', b.ready >= 1 && !b.active);
      entry.fill.style.transform = `scaleX(${1 - Math.round(b.ready * 50) / 50})`;
    }
    if (s.coverage !== this.lastCoverage) {
      this.lastCoverage = s.coverage;
      this.coverageBtn.classList.toggle('on', s.coverage);
      this.coverageBtn.setAttribute('aria-pressed', String(s.coverage));
      this.legend.hidden = !s.coverage;
    }
    this.drawFireControl(s.fire);
    this.pulse += dt;
    // The radar is a small minimap: 30 redraws a second is plenty.
    this.radarClock += dt;
    if (this.radarClock >= 1 / 30 || dt === 0) {
      this.radarClock = 0;
      this.drawRadar(s.radar);
    }
  }

  private createButton(b: HudButton) {
    const t = this.ui.loc.t.bind(this.ui.loc);
    const name = t(b.nameKey);
    const fill = h('div', { class: 'reload' });
    const btn = h('button', {
      class: `defense-btn ${b.kind}`,
      style: { borderColor: b.color },
      'aria-label': t(b.kind === 'ability' ? 'hud.use_ability' : 'hud.select_defense', { name }),
      title: name,
      ...onPress((e: Event) => { e.stopPropagation(); this.onButton(b.key); }),
    },
      h('span', { class: 'swatch', style: { background: b.color } }),
      h('span', { class: 'name' }, t(b.shortKey)),
      b.level && b.level > 1 ? h('span', { class: 'lvl', 'aria-label': t('workshop.level', { level: b.level }) }, String(b.level)) : null,
      fill);
    // Interceptors left, always in view where the stage counts ammo.
    const ammo = b.ammo != null ? h('span', { class: 'ammo', 'aria-hidden': 'true' }, '') : null;
    if (ammo) btn.append(ammo);
    this.buttonBar.append(btn);
    const entry = { btn, fill, ammo, state: '', ammoState: null as number | null };
    this.buttons.set(b.key, entry);
    this.syncDockHeight();
    return entry;
  }

  /**
   * Round radar of the whole battle map, wider than the camera view: threats are seen as soon as
   * they appear, and the directions of the next wave are marked on the rim before it starts.
   */
  private drawRadar(r: HudState['radar']): void {
    const c = this.radar;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth;
    const hgt = c.clientHeight;
    if (!w || !hgt) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hgt * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(hgt * dpr);
    }
    const g = this.radarCtx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hgt);

    const cx = w / 2, cy = hgt / 2;
    const R = Math.min(w, hgt) / 2 - 3;
    const glow = 0.65 + 0.35 * Math.sin(this.pulse * 8);
    const ring = (k: number) => { g.beginPath(); g.arc(cx, cy, R * k, 0, Math.PI * 2); };

    // Disc, the camera's view (lighter) and the city.
    ring(1);
    g.fillStyle = r.slowed ? '#3a2f7a' : '#1d2a44';
    g.fill();
    ring(r.view);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.setLineDash([3, 3]);
    g.stroke();
    g.setLineDash([]);
    // Dusk: the edge of what the city can detect (wider on the radar station's side).
    if (r.detect) {
      const cr = Math.cos(r.rotation), sr = Math.sin(r.rotation);
      g.beginPath();
      r.detect.forEach((d, k) => {
        const a = (k / r.detect!.length) * Math.PI * 2;
        const mx = Math.cos(a) * d, my = Math.sin(a) * d;
        const x = cx + (mx * cr - my * sr) * R, y = cy + (mx * sr + my * cr) * R;
        if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.closePath();
      g.strokeStyle = 'rgba(255,214,110,0.85)';
      g.lineWidth = 1.5;
      g.stroke();
      g.lineWidth = 1;
    }
    ring(r.base);
    g.fillStyle = '#7fe3ff';
    g.fill();

    // Directions of the next wave: marks on the rim (pulsing until the wave starts).
    const cos = Math.cos(r.rotation), sin = Math.sin(r.rotation);
    for (const l of r.lanes) {
      g.globalAlpha = l.soon ? glow : 0.9;
      g.strokeStyle = l.color;
      g.lineWidth = 4;
      g.beginPath();
      g.arc(cx, cy, R - 2, l.angle + r.rotation - 0.28, l.angle + r.rotation + 0.28);
      g.stroke();
    }
    g.lineWidth = 1;

    // Blips: a different shape per threat type so colour is never the only cue.
    for (const b of r.blips) {
      const d = Math.hypot(b.x, b.y);
      const k = d > 1 ? 1 / d : 1;
      // Turned with the camera, so a blip at the radar's top is at the top of the screen.
      const x = cx + (b.x * cos - b.y * sin) * k * R;
      const y = cy + (b.x * sin + b.y * cos) * k * R;
      g.globalAlpha = d > r.view ? glow : 1;
      g.fillStyle = b.color;
      g.beginPath();
      if (b.behavior === 'straight') {
        g.moveTo(x, y + 4); g.lineTo(x - 3.5, y - 3); g.lineTo(x + 3.5, y - 3); g.closePath();
      } else if (b.behavior === 'swarm') {
        g.arc(x, y, 2.2, 0, Math.PI * 2);
      } else {
        g.rect(x - 4, y - 4, 8, 8);
      }
      g.fill();
    }
    g.globalAlpha = 1;
  }
}
