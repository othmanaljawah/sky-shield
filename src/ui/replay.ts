// Loss replay (section 6A, teaching tool): a short, top-down re-run of the threats that reached
// the city, with a timeline of the key moments (seen, launch, meeting point, impact) and the margin.
// Drawn as SVG over a dark map: north is up, the city in the middle. No game rules live here.

import { interceptorAt, timelineOf, trackAt, type Incident } from '../core/debrief';
import type { MarginColor } from '../core/intercept';
import { h, type UiRoot } from './UiRoot';

const SVG = 'http://www.w3.org/2000/svg';

export interface ReplayOptions {
  incidents: Incident[];
  baseRadius: number;
  viewRadius: number;
  pads: { x: number; y: number }[];
  /** Threat colour by threat id (respects the colour-blind palette). */
  threatColor: (threatId: string) => string;
  threatName: (threatId: string) => string;
  marginColors: Record<MarginColor, string>;
  onClose: () => void;
}

/** Real seconds one incident takes to play: long flights are sped up, short ones slowed down. */
const PLAY_MIN = 3.5;
const PLAY_MAX = 6;
/** Size of the ring that marks where the threat reached the city (map units). */
const IMPACT_RING = 60;

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function showReplay(ui: UiRoot, opts: ReplayOptions): void {
  const t = ui.loc.t.bind(ui.loc);
  let index = opts.incidents.length - 1;
  let raf = 0;
  const stop = () => cancelAnimationFrame(raf);

  const build = (): HTMLElement => {
    stop();
    const inc = opts.incidents[index];
    const tl = timelineOf(inc);
    const span = tl.end - tl.start;
    const playSeconds = Math.min(PLAY_MAX, Math.max(PLAY_MIN, span / 2));
    const shot = inc.shot;
    const R = opts.viewRadius * 1.04;

    // Map
    const map = svg('svg', { viewBox: `${-R} ${-R} ${R * 2} ${R * 2}`, class: 'replay-map', role: 'img', 'aria-label': t('replay.title') });
    map.append(
      svg('circle', { cx: 0, cy: 0, r: opts.viewRadius, class: 'rp-view' }),
      svg('circle', { cx: 0, cy: 0, r: opts.baseRadius, class: 'rp-city' }),
    );
    const north = svg('text', { x: 0, y: -opts.viewRadius + 34, class: 'rp-north', 'text-anchor': 'middle' });
    north.textContent = t('replay.north');
    map.append(north);
    for (const p of opts.pads) map.append(svg('circle', { cx: p.x, cy: p.y, r: 9, class: 'rp-pad' }));

    const color = opts.threatColor(inc.track.threatId);
    const pts = inc.track.points;
    const all: string[] = [];
    for (let i = 0; i < pts.length; i += 3) all.push(`${pts[i + 1].toFixed(0)},${pts[i + 2].toFixed(0)}`);
    map.append(svg('polyline', { points: all.join(' '), class: 'rp-path-ghost', stroke: color }));
    const trail = svg('polyline', { points: '', class: 'rp-path', stroke: color });
    const threat = svg('circle', { r: 16, fill: color, class: 'rp-threat' });
    map.append(trail);

    let ipath: SVGLineElement | null = null;
    let interceptor: SVGCircleElement | null = null;
    let meetMark: SVGGElement | null = null;
    if (shot) {
      const mc = opts.marginColors[shot.color];
      map.append(svg('circle', { cx: shot.fromX, cy: shot.fromY, r: 15, class: 'rp-launcher' }));
      ipath = svg('line', { x1: shot.fromX, y1: shot.fromY, x2: shot.fromX, y2: shot.fromY, class: 'rp-ipath' });
      interceptor = svg('circle', { r: 9, class: 'rp-interceptor' });
      meetMark = svg('g', { class: 'rp-meet', opacity: 0 });
      meetMark.append(
        svg('circle', { cx: shot.meetX, cy: shot.meetY, r: 26, stroke: mc }),
        svg('line', { x1: shot.meetX - 16, y1: shot.meetY - 16, x2: shot.meetX + 16, y2: shot.meetY + 16, stroke: mc }),
        svg('line', { x1: shot.meetX - 16, y1: shot.meetY + 16, x2: shot.meetX + 16, y2: shot.meetY - 16, stroke: mc }),
      );
      map.append(ipath, meetMark, interceptor);
    }
    const impact = svg('circle', { r: 0, class: 'rp-impact', opacity: 0 });
    const end = trackAt(inc.track, tl.impact);
    impact.setAttribute('cx', String(end.x));
    impact.setAttribute('cy', String(end.y));
    map.append(threat, impact);

    // Timeline
    const pct = (time: number) => `${(((time - tl.start) / span) * 100).toFixed(1)}%`;
    const mark = (time: number, cls: string, label: string, style: Record<string, string> = {}) =>
      h('div', { class: `rp-mark ${cls}`, style: { insetInlineStart: pct(time), ...style } }, h('span', {}, label));
    const head = h('div', { class: 'rp-head' });
    const bar = h('div', { class: 'rp-bar' },
      h('div', { class: 'rp-track' }),
      mark(tl.seen, 'seen', t('replay.seen')),
      tl.launch != null && mark(tl.launch, 'launch', t('replay.launch')),
      tl.meet != null && mark(tl.meet, `meet ${tl.color ?? ''}`, t('replay.meet'), { borderColor: tl.color ? opts.marginColors[tl.color] : '' }),
      mark(tl.impact, 'impact', t('replay.city')),
      // The margin as a span between the meeting point and the impact: green before, red after.
      tl.meet != null && h('div', {
        class: 'rp-gap',
        style: {
          insetInlineStart: pct(Math.min(tl.meet, tl.impact)),
          width: `${((Math.abs(tl.impact - tl.meet) / span) * 100).toFixed(1)}%`,
          background: tl.color ? opts.marginColors[tl.color] : '',
        },
      }),
      head,
    );

    const facts = h('div', { class: 'rp-facts' },
      h('span', { class: 'rp-name', style: { color } }, opts.threatName(inc.track.threatId)),
      shot
        ? h('span', { class: `fc-chip margin ${shot.color}`, style: { borderColor: opts.marginColors[shot.color] } },
          t('fc.margin', { s: fmt(shot.margin) }), ' · ', t(`fc.margin_${shot.color}`))
        : h('span', { class: 'fc-chip low' }, t('replay.no_shot')),
      shot && h('span', { class: 'fc-chip chance' },
        t(shot.shots > 1 ? 'fc.salvo_chance' : 'fc.chance', { p: Math.round(shot.successChance * 100) })),
    );

    const panel = h('div', { class: 'panel replay' },
      h('div', { class: 'replay-top' },
        h('h2', {}, t('replay.title')),
        opts.incidents.length > 1 && h('span', { class: 'note' }, t('replay.of', { i: index + 1, n: opts.incidents.length })),
      ),
      map,
      facts,
      bar,
      h('p', { class: 'rp-why' }, h('b', {}, t(`reason.${inc.reason}`)), ' — ', t(`fix.${inc.reason}`)),
      h('div', { class: 'row' },
        opts.incidents.length > 1 && h('button', {
          class: 'btn small', disabled: index === 0, onclick: () => { index--; ui.show(build); },
        }, t('replay.prev')),
        h('button', { class: 'btn small', onclick: () => ui.show(build) }, t('replay.again')),
        opts.incidents.length > 1 && h('button', {
          class: 'btn small', disabled: index === opts.incidents.length - 1, onclick: () => { index++; ui.show(build); },
        }, t('replay.next')),
        h('button', { class: 'btn primary', onclick: () => { stop(); opts.onClose(); } }, t('replay.close')),
      ),
    );

    // Animation: map time to stage time; markers on the map appear as their moment passes.
    const startedAt = performance.now();
    const frame = (now: number) => {
      if (!panel.isConnected && now - startedAt > 100) return;
      const k = Math.min(1, (now - startedAt) / 1000 / playSeconds);
      const time = tl.start + k * span;
      const pos = trackAt(inc.track, Math.min(time, tl.impact));
      const shown: string[] = [];
      for (let i = 0; i < pts.length && pts[i] <= time; i += 3) shown.push(`${pts[i + 1].toFixed(0)},${pts[i + 2].toFixed(0)}`);
      shown.push(`${pos.x.toFixed(0)},${pos.y.toFixed(0)}`);
      trail.setAttribute('points', shown.join(' '));
      threat.setAttribute('cx', String(pos.x));
      threat.setAttribute('cy', String(pos.y));
      threat.setAttribute('opacity', time > tl.impact ? '0' : '1');
      if (shot && ipath && interceptor && meetMark) {
        const ip = interceptorAt(shot, time);
        interceptor.setAttribute('opacity', ip && time < shot.time + shot.flightTime ? '1' : '0');
        if (ip) {
          interceptor.setAttribute('cx', String(ip.x));
          interceptor.setAttribute('cy', String(ip.y));
          ipath.setAttribute('x2', String(ip.x));
          ipath.setAttribute('y2', String(ip.y));
        }
        meetMark.setAttribute('opacity', time >= shot.time ? (time >= shot.time + shot.flightTime ? '1' : '0.45') : '0');
      }
      const since = time - tl.impact;
      impact.setAttribute('opacity', since >= 0 ? String(Math.max(0.25, 1 - since)) : '0');
      impact.setAttribute('r', since >= 0 ? String(IMPACT_RING * Math.min(1, 0.3 + since * 1.5)) : '0');
      head.style.insetInlineStart = `${(k * 100).toFixed(1)}%`;
      if (k < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return h('div', { class: 'screen modal replay-screen' }, panel);
  };

  ui.show(build);
}

function fmt(s: number): string {
  if (!Number.isFinite(s)) return '–';
  return `${s > 0 ? '+' : ''}${(Math.round(s * 10) / 10).toFixed(1)}`;
}
