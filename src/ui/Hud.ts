// In-stage HUD: shield bar, wave counter, radar, pause, and the buttons for
// defences and abilities. Built once; update() only touches values that change.

import type { ThreatBehavior } from '../core/types';
import { h, type UiRoot } from './UiRoot';

export interface HudButton {
  /** Stable key, e.g. "d:3" for a defence or "a:slow_time" for an ability. */
  key: string;
  kind: 'defense' | 'ability';
  shortKey: string;
  nameKey: string;
  color: string;
  /** Defences only: owned upgrade level, shown as a small badge from level 2. */
  level?: number;
  selected: boolean;
  /** 0..1, 1 = ready to use. */
  ready: number;
  active: boolean;
}

export interface RadarBlip {
  /** 0..1 across the world width. */
  x: number;
  /** 0..1 from the top of the radar's sky to the ground. */
  y: number;
  behavior: ThreatBehavior;
  color: string;
}

export interface HudState {
  shield: number;
  wave: number;
  totalWaves: number;
  buttons: HudButton[];
  radar: { blips: RadarBlip[]; screenTop: number; baseLeft: number; baseRight: number; slowed: boolean };
}

export class Hud {
  private readonly shieldFill: HTMLElement;
  private readonly waveLabel: HTMLElement;
  private readonly buttonBar: HTMLElement;
  private readonly radar: HTMLCanvasElement;
  private readonly radarCtx: CanvasRenderingContext2D;
  private buttons = new Map<string, { btn: HTMLElement; fill: HTMLElement; state: string }>();
  private lastWave = -1;
  private lastShield = -1;
  private radarClock = 0;
  private pulse = 0;

  constructor(private readonly ui: UiRoot, private readonly onPause: () => void, private readonly onButton: (key: string) => void) {
    const t = ui.loc.t.bind(ui.loc);
    this.shieldFill = h('div', { class: 'bar-fill' });
    this.waveLabel = h('div', { class: 'wave' });
    this.buttonBar = h('div', { class: 'defense-bar' });
    this.radar = h('canvas', { class: 'radar', role: 'img', 'aria-label': t('hud.radar') });
    this.radarCtx = this.radar.getContext('2d')!;
    ui.hudLayer.replaceChildren(
      h('div', { class: 'hud-top' },
        h('div', { class: 'shield' },
          h('span', { class: 'label' }, t('hud.shield')),
          h('div', { class: 'bar', role: 'progressbar', 'aria-label': t('hud.shield') }, this.shieldFill),
        ),
        this.waveLabel,
        this.radar,
        h('button', { class: 'btn icon', 'aria-label': t('hud.pause'), onclick: () => this.onPause() }, 'II'),
      ),
      this.buttonBar,
    );
  }

  update(s: HudState, dt: number): void {
    // Only touch the DOM when a value changes: style writes every frame are costly on low-end phones.
    const shieldPct = Math.round(s.shield * 100);
    if (shieldPct !== this.lastShield) {
      this.lastShield = shieldPct;
      this.shieldFill.style.width = `${shieldPct}%`;
      this.shieldFill.classList.toggle('low', s.shield < 0.35);
    }
    if (s.wave !== this.lastWave) {
      this.lastWave = s.wave;
      this.waveLabel.textContent = this.ui.loc.t('hud.wave', { current: s.wave, total: s.totalWaves });
    }
    for (const b of s.buttons) {
      const entry = this.buttons.get(b.key) ?? this.createButton(b);
      // Reload fill in 2% steps is visually smooth and avoids a write on most frames.
      const state = `${b.selected}|${b.active}|${b.ready >= 1}|${Math.round(b.ready * 50)}`;
      if (state === entry.state) continue;
      entry.state = state;
      entry.btn.classList.toggle('selected', b.selected);
      entry.btn.classList.toggle('active', b.active);
      entry.btn.classList.toggle('ready', b.ready >= 1 && !b.active);
      entry.fill.style.transform = `scaleX(${1 - Math.round(b.ready * 50) / 50})`;
    }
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
      onpointerdown: (e: Event) => { e.stopPropagation(); this.onButton(b.key); },
    },
      h('span', { class: 'swatch', style: { background: b.color } }),
      h('span', { class: 'name' }, t(b.shortKey)),
      b.level && b.level > 1 ? h('span', { class: 'lvl', 'aria-label': t('workshop.level', { level: b.level }) }, String(b.level)) : null,
      fill);
    this.buttonBar.append(btn);
    const entry = { btn, fill, state: '' };
    this.buttons.set(b.key, entry);
    return entry;
  }

  /** Minimap of the whole sky, including the part above the screen, so threats are seen early. */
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

    // Above-screen zone is darker: anything there has not arrived yet.
    g.fillStyle = r.slowed ? '#3a2f7a' : '#1d2a44';
    g.fillRect(0, 0, w, hgt);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(0, r.screenTop * hgt, w, hgt - r.screenTop * hgt);
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.setLineDash([3, 3]);
    g.beginPath();
    g.moveTo(0, r.screenTop * hgt);
    g.lineTo(w, r.screenTop * hgt);
    g.stroke();
    g.setLineDash([]);

    // City.
    g.fillStyle = '#7fe3ff';
    g.fillRect(r.baseLeft * w, hgt - 4, (r.baseRight - r.baseLeft) * w, 4);

    // Blips: a different shape per threat type so colour is never the only cue.
    const glow = 0.65 + 0.35 * Math.sin(this.pulse * 8);
    for (const b of r.blips) {
      const x = b.x * w;
      const y = Math.max(3, Math.min(hgt - 3, b.y * hgt));
      g.globalAlpha = b.y < r.screenTop ? glow : 1;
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
