// Screens. They only display state and report button presses through callbacks;
// no game rules live here. Non-ASCII symbols are written as \u escapes so file
// encoding can never corrupt them.

import type { Language } from '../services/interfaces';
import type { CommendationDef } from '../core/types';
import type { NextStep } from '../core/nextStep';
import type { Debrief } from '../core/debrief';
import { h, type UiRoot } from './UiRoot';

/** Failure reasons shown on the result screen (the most frequent first). */
const MAX_REASONS = 3;

const COIN = '\u{1FA99}';
const STAR = '★';
const LOCK = '\u{1F512}';
const WRENCH = '\u{1F527}';
const GEAR = '⚙️';
const CITY = '\u{1F3D9}\u{FE0F}';

/** A decorative emoji before a label: shown, but not read out by screen readers. */
function icon(symbol: string): HTMLElement {
  return h('span', { class: 'icon', 'aria-hidden': 'true' }, `${symbol} `);
}

export function showMenu(
  ui: UiRoot,
  opts: { coins: number; onPlay: () => void; onCity: () => void; onWorkshop: () => void; onSettings: () => void; onLanguage: (l: Language) => void },
): void {
  const t = ui.loc.t.bind(ui.loc);
  ui.show(() =>
    h('div', { class: 'screen menu' },
      h('h1', { class: 'title' }, t('app.title')),
      h('p', { class: 'subtitle' }, t('app.subtitle')),
      h('button', { class: 'btn primary big', onclick: opts.onPlay }, t('menu.play')),
      h('div', { class: 'row' },
        h('div', { class: 'coins' }, icon(COIN), t('menu.coins', { coins: opts.coins })),
        h('button', { class: 'btn small', onclick: opts.onCity }, icon(CITY), t('menu.city')),
        h('button', { class: 'btn small', onclick: opts.onWorkshop }, icon(WRENCH), t('workshop.title')),
        h('button', { class: 'btn small', onclick: opts.onSettings }, icon(GEAR), t('settings.title')),
      ),
      h('div', { class: 'lang-row', role: 'group', 'aria-label': t('menu.language') },
        ...(['en', 'ar'] as Language[]).map((l) =>
          h('button', {
            class: `btn small ${ui.loc.language === l ? 'active' : ''}`,
            lang: l,
            'aria-pressed': String(ui.loc.language === l),
            onclick: () => opts.onLanguage(l),
          }, t(`lang.${l}`)),
        ),
      ),
    ),
  );
}

export interface StageCard {
  stageId: string;
  number: number;
  nameKey: string;
  stars: number;
  unlocked: boolean;
  /** Played at dusk: threats are detected later (StageDef.detectRadius). */
  dusk?: boolean;
  /** Commendations earned and offered in this stage. */
  commendations?: { earned: number; total: number };
}

export function showStageSelect(
  ui: UiRoot,
  opts: {
    cards: StageCard[]; totalStars: number; onPick: (stageId: string) => void; onBack: () => void; onWorkshop: () => void;
    /** Arsenal stock per owned launcher type (absent when no Arsenal is built). */
    stock?: StockLine[];
    /** No Arsenal yet, ammo is getting tight in the next stages and the player can afford one. */
    arsenalTip?: boolean;
    /** A dusk stage is open and the city has no radar station yet. */
    radarTip?: boolean;
  },
): void {
  const t = ui.loc.t.bind(ui.loc);
  ui.show(() => {
    // Tapping a locked stage says what opens it (silence made players think the game was stuck).
    const status = h('p', { class: 'select-status', role: 'status', 'aria-live': 'polite' });
    return h('div', { class: 'screen stage-select' },
      h('div', { class: 'select-head' },
        h('button', { class: 'btn small', onclick: opts.onBack }, t('select.back')),
        h('h2', {}, t('select.title')),
        h('div', { class: 'coins' }, `${STAR} ${opts.totalStars}`),
        h('button', { class: 'btn small', onclick: opts.onWorkshop }, icon(WRENCH), t('workshop.title')),
      ),
      h('div', { class: 'stage-grid' },
        ...opts.cards.map((c) =>
          h('button', {
            class: `stage-card ${c.unlocked ? '' : 'locked'}`,
            // aria-disabled (not disabled) keeps locked stages reachable by keyboard and screen readers.
            'aria-disabled': c.unlocked ? null : 'true',
            'aria-label': c.unlocked ? (c.dusk ? t('select.dusk_label', { name: t(c.nameKey) }) : t(c.nameKey)) : t('select.locked', { name: t(c.nameKey) }),
            onclick: () => {
              if (c.unlocked) opts.onPick(c.stageId);
              else status.textContent = t('select.unlock_hint', { n: c.number - 1, name: t(c.nameKey) });
            },
          },
            h('span', { class: 'num' }, c.unlocked ? String(c.number) : LOCK),
            h('span', { class: 'card-name' }, t(c.nameKey)),
            c.dusk && c.unlocked ? h('span', { class: 'card-dusk', 'aria-hidden': 'true' }, `☾ ${t('select.dusk')}`) : null,
            c.unlocked && c.commendations?.total
              ? h('span', { class: 'card-commend', title: t('select.commendations', { n: c.commendations.earned, total: c.commendations.total }) },
                h('span', { 'aria-hidden': 'true' }, `${'◆'.repeat(c.commendations.earned)}${'◇'.repeat(c.commendations.total - c.commendations.earned)}`),
                h('span', { class: 'sr-only' }, t('select.commendations', { n: c.commendations.earned, total: c.commendations.total })),
              )
              : null,
            c.unlocked
              ? h('span', { class: 'card-stars', 'aria-hidden': 'true' },
                ...[1, 2, 3].map((i) => h('span', { class: i <= c.stars ? 'star on' : 'star' }, STAR)),
              )
              : h('span', { class: 'card-lock-note', 'aria-hidden': 'true' }, t('select.unlock_short', { n: c.number - 1 })),
          ),
        ),
      ),
      stockNote(t, opts.stock),
      opts.arsenalTip ? h('p', { class: 'select-stock' }, t('select.arsenal_tip')) : null,
      opts.radarTip ? h('p', { class: 'select-stock' }, t('select.radar_tip')) : null,
      status,
    );
  });
}

export interface StockLine {
  nameKey: string;
  stock: number;
  /** Less than one pack left: shown as low with a hint to buy more. */
  low: boolean;
}

/** One line under the stage cards: what the Arsenal holds before the player picks a stage. */
function stockNote(t: UiRoot['loc']['t'], stock?: StockLine[]): HTMLElement | null {
  if (!stock?.length) return null;
  const low = stock.some((s) => s.low);
  const list = stock.map((s) => `${t(s.nameKey)}: ${s.stock}`).join(' · ');
  return h('p', { class: `select-stock${low ? ' low' : ''}` }, t('select.stock', { list }), low ? h('span', { class: 'hint-line' }, t('select.stock_low')) : null);
}

export function showPause(ui: UiRoot, opts: { onResume: () => void; onSettings: () => void; onQuit: () => void }): void {
  const t = ui.loc.t.bind(ui.loc);
  ui.show(() =>
    h('div', { class: 'screen modal' },
      h('div', { class: 'panel' },
        h('h2', {}, t('pause.title')),
        h('button', { class: 'btn primary', onclick: opts.onResume }, t('pause.resume')),
        h('button', { class: 'btn', onclick: opts.onSettings }, icon(GEAR), t('settings.title')),
        h('button', { class: 'btn', onclick: opts.onQuit }, t('pause.quit')),
      ),
    ),
  );
}

export function showResult(
  ui: UiRoot,
  opts: {
    won: boolean;
    stars: number;
    coins: number;
    speedBonus: number;
    /** Extra coins from the city's homes (already included in coins). */
    cityBonus?: number;
    /** Set when this stage had been won before: the share of coins a replay pays, in percent. */
    replayPercent?: number;
    /** Present when an upgrade is affordable; nudges the player to the workshop. */
    onWorkshop?: () => void;
    onRetry: () => void;
    onMenu: () => void;
    /** Present when there is a next stage to go to. */
    onNext?: () => void;
    /** Fire-control debrief: how the orders went and why any failed (section 6A). */
    debrief?: Pick<Debrief, 'orders' | 'hits' | 'reached' | 'reasons'>;
    /** Present after a loss with something to replay. */
    onReplay?: () => void;
    /** The stage's optional goals after a win: earned before, earned now (paid now), or still open. */
    commendations?: { def: CommendationDef; earned: boolean; isNew: boolean }[];
    /** One concrete suggestion (core/nextStep.ts) and where to go to do it. */
    nextStep?: NextStep;
    /** Name key of the launcher a suggested upgrade is for. */
    nextStepNameKey?: string;
    onNextStep?: () => void;
  },
): void {
  const t = ui.loc.t.bind(ui.loc);
  const d = opts.debrief;
  const step = opts.nextStep;
  const newCoins = (opts.commendations ?? []).filter((c) => c.isNew).reduce((n, c) => n + c.def.coins, 0);
  ui.show(() =>
    h('div', { class: 'screen modal' },
      h('div', { class: `panel result ${opts.won ? 'win' : 'lose'}` },
        h('h2', {}, t(opts.won ? 'result.win' : 'result.lose')),
        h('div', { class: 'stars', 'aria-label': t('result.stars', { stars: opts.stars }) },
          ...[1, 2, 3].map((i) => h('span', { class: i <= opts.stars ? 'star on' : 'star' }, STAR)),
        ),
        d && (d.orders > 0 || d.reasons.length > 0) && h('div', { class: 'debrief' },
          h('p', { class: 'debrief-sum' },
            d.orders > 0 ? t('result.orders', { hits: d.hits, orders: d.orders }) : t('result.no_orders'),
            d.reached > 0 ? ` · ${t('result.reached', { n: d.reached })}` : ''),
          d.reasons.length
            ? h('ul', { class: 'reasons', 'aria-label': t('result.why') },
              ...d.reasons.slice(0, MAX_REASONS).map((r) =>
                h('li', { class: `reason ${r.reason}` },
                  h('b', {}, t(`reason.${r.reason}`), r.count > 1 ? h('span', { class: 'reason-count' }, ` ×${r.count}`) : null),
                  h('span', {}, t(`fix.${r.reason}`)),
                ),
              ),
            )
            : h('p', { class: 'note' }, t('result.all_hit')),
        ),
        !opts.won && !d?.reasons.length && h('p', {}, t('result.lose_tip')),
        opts.onReplay && h('button', { class: 'btn replay-btn', onclick: opts.onReplay }, t('replay.watch')),
        opts.won && opts.coins > 0 && h('p', { class: 'reward' }, icon(COIN), t('result.coins', { coins: opts.coins })),
        opts.won && opts.speedBonus > 0 && h('p', { class: 'bonus' }, t('result.speed_bonus', { coins: opts.speedBonus })),
        opts.won && (opts.cityBonus ?? 0) > 0 && h('p', { class: 'bonus' }, icon(CITY), t('result.city_bonus', { coins: opts.cityBonus ?? 0 })),
        opts.won && opts.replayPercent != null && opts.replayPercent < 100 && h('p', { class: 'note' }, t('result.replay_note', { percent: opts.replayPercent })),
        opts.commendations?.length ? h('div', { class: 'commendations' },
          h('p', { class: 'commend-title' }, t('commend.title', { n: opts.commendations.filter((c) => c.earned).length, total: opts.commendations.length })),
          h('ul', {},
            ...opts.commendations.map((c) =>
              h('li', { class: `commend ${c.earned ? 'earned' : ''} ${c.isNew ? 'new' : ''}` },
                h('span', { class: 'commend-mark', 'aria-hidden': 'true' }, c.earned ? '◆' : '◇'),
                h('span', { class: 'commend-text' }, t(`commend.${c.def.rule}`, { value: c.def.value ?? '' })),
                h('span', { class: 'commend-coins' }, c.isNew ? t('commend.new', { coins: c.def.coins }) : c.earned ? t('commend.done') : t('commend.coins', { coins: c.def.coins })),
              ),
            ),
          ),
          newCoins > 0 && h('p', { class: 'bonus' }, icon(COIN), t('commend.paid', { coins: newCoins })),
        ) : null,
        step && opts.onNextStep && h('div', { class: 'next-step', role: 'group', 'aria-label': t('next.title') },
          h('p', { class: 'next-title' }, t('next.title')),
          h('p', {}, t(`next.${step.kind}`, { price: step.price ?? '', level: step.level ?? '', name: opts.nextStepNameKey ? t(opts.nextStepNameKey) : '' })),
          !step.affordable && h('p', { class: 'note' }, t('next.save_up')),
          h('button', { class: 'btn', onclick: opts.onNextStep }, icon(step.target === 'city' ? CITY : WRENCH), t(step.target === 'city' ? 'next.go_city' : 'next.go_workshop')),
        ),
        !step && opts.onWorkshop && h('button', { class: 'btn workshop-nudge', onclick: opts.onWorkshop }, icon(WRENCH), t('result.workshop')),
        h('div', { class: 'row' },
          opts.won && opts.onNext
            ? h('button', { class: 'btn primary', onclick: opts.onNext }, t('result.next'))
            : h('button', { class: 'btn primary', onclick: opts.onRetry }, t(opts.won ? 'result.replay' : 'result.retry')),
          opts.won && opts.onNext && h('button', { class: 'btn', onclick: opts.onRetry }, t('result.replay')),
          h('button', { class: 'btn', onclick: opts.onMenu }, t('result.stages')),
        ),
      ),
    ),
  );
}

export function showHint(ui: UiRoot, textKey: string, onDismiss: () => void): void {
  const t = ui.loc.t.bind(ui.loc);
  ui.show(() =>
    h('div', { class: 'screen modal' },
      h('div', { class: 'panel hint' },
        h('p', {}, t(textKey)),
        h('button', { class: 'btn primary', onclick: onDismiss }, t('hint.dismiss')),
      ),
    ),
  );
}

export interface SettingsView {
  language: Language;
  musicVolume: number;
  sfxVolume: number;
  textSize: 'small' | 'medium' | 'large';
  colorBlind: boolean;
  assist: boolean;
  quality: 'low' | 'medium' | 'high';
  difficulty: 'assisted' | 'standard' | 'expert';
  voiceVolume: number;
  ambienceVolume: number;
  audioIntensity: 'soft' | 'normal' | 'full';
  callouts: boolean;
  subtitles: boolean;
  haptics: boolean;
  clearMix: boolean;
}

export function showSettings(
  ui: UiRoot,
  opts: {
    get: () => SettingsView;
    onChange: (change: Partial<Omit<SettingsView, 'language'>>) => void;
    onLanguage: (l: Language) => void;
    onBack: () => void;
    /** Playtest tools. onExport resolves to a status message key. */
    onExport: () => Promise<string>;
    onReset: () => void;
  },
): void {
  const t = ui.loc.t.bind(ui.loc);
  // Re-run on language change; sliders and toggles update in place so dragging is never interrupted.
  ui.show(() => {
    const s = opts.get();
    const group = <V extends string>(labelKey: string, values: V[], current: V, labelOf: (v: V) => string, onPick: (v: V) => void, attrs: (v: V) => Record<string, string> = () => ({})) => {
      const buttons = values.map((v) =>
        h('button', {
          class: `btn small ${v === current ? 'active' : ''}`,
          'aria-pressed': String(v === current),
          ...attrs(v),
          onclick: (e: Event) => {
            buttons.forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); });
            const el = e.currentTarget as HTMLElement;
            el.classList.add('active');
            el.setAttribute('aria-pressed', 'true');
            onPick(v);
          },
        }, labelOf(v)),
      );
      return h('div', { class: 'setting-row' }, h('span', { class: 'setting-label' }, t(labelKey)), h('div', { class: 'choice', role: 'group', 'aria-label': t(labelKey) }, ...buttons));
    };
    const slider = (labelKey: string, value: number, onInput: (v: number) => void) => {
      const id = `s-${labelKey}`;
      const out = h('span', { class: 'slider-value' }, `${Math.round(value * 100)}%`);
      return h('div', { class: 'setting-row' },
        h('label', { class: 'setting-label', for: id }, t(labelKey)),
        h('div', { class: 'slider' },
          h('input', {
            // No dir override: in Arabic the slider fills from the right, as on native RTL phones.
            id, type: 'range', min: '0', max: '10', step: '1', value: String(Math.round(value * 10)),
            oninput: (e: Event) => {
              const v = Number((e.target as HTMLInputElement).value) / 10;
              out.textContent = `${Math.round(v * 100)}%`;
              onInput(v);
            },
          }),
          out,
        ),
      );
    };
    const toggle = (id: string, labelKey: string, noteKey: string, checked: boolean, onToggle: (v: boolean) => void) => {
      const input = h('input', { type: 'checkbox', id, class: 'switch', onchange: (e: Event) => onToggle((e.target as HTMLInputElement).checked) });
      input.checked = checked;
      return [
        h('div', { class: 'setting-row' }, h('label', { class: 'setting-label', for: id }, t(labelKey)), h('div', { class: 'choice' }, input)),
        h('p', { class: 'note' }, t(noteKey)),
      ];
    };

    // Playtest tools: export, and a two-tap reset so it can't happen by accident.
    const status = h('p', { class: 'note', 'aria-live': 'polite' });
    let armed = false;
    const resetBtn = h('button', {
      class: 'btn small danger',
      onclick: () => {
        if (!armed) {
          armed = true;
          resetBtn.textContent = t('settings.reset_confirm');
          status.textContent = t('settings.reset_warning');
          return;
        }
        opts.onReset();
      },
    }, t('settings.reset'));
    const exportBtn = h('button', {
      class: 'btn small',
      onclick: async () => {
        status.textContent = t(await opts.onExport());
      },
    }, t('settings.export'));

    return h('div', { class: 'screen settings' },
      h('div', { class: 'select-head' },
        h('button', { class: 'btn small', onclick: opts.onBack }, t('select.back')),
        h('h2', {}, icon(GEAR), t('settings.title')),
      ),
      h('div', { class: 'panel settings-panel' },
        group('menu.language', ['en', 'ar'] as Language[], s.language, (l) => t(`lang.${l}`), (l) => opts.onLanguage(l), (l) => ({ lang: l })),
        group('settings.difficulty', ['assisted', 'standard', 'expert'] as const, s.difficulty, (v) => t(`settings.difficulty_${v}`), (v) => opts.onChange({ difficulty: v })),
        h('p', { class: 'note' }, t('settings.difficulty_note')),
        group('settings.text_size', ['small', 'medium', 'large'] as const, s.textSize, (v) => t(`settings.text_${v}`), (v) => opts.onChange({ textSize: v })),
        ...toggle('s-assist', 'settings.assist', 'settings.assist_note', s.assist, (v) => opts.onChange({ assist: v })),
        ...toggle('s-cb', 'settings.color_blind', 'settings.color_blind_note', s.colorBlind, (v) => opts.onChange({ colorBlind: v })),
        group('settings.quality', ['low', 'medium', 'high'] as const, s.quality, (v) => t(`settings.quality_${v}`), (v) => opts.onChange({ quality: v })),
        h('p', { class: 'note' }, t('settings.quality_note')),
      ),
      // Sound: one volume per channel (music, effects, voice, ambience), intensity, callouts, haptics.
      h('div', { class: 'panel settings-panel' },
        h('h3', { class: 'section-title' }, t('settings.sound')),
        slider('settings.music', s.musicVolume, (v) => opts.onChange({ musicVolume: v })),
        slider('settings.sfx', s.sfxVolume, (v) => opts.onChange({ sfxVolume: v })),
        slider('settings.voice', s.voiceVolume, (v) => opts.onChange({ voiceVolume: v })),
        slider('settings.ambience', s.ambienceVolume, (v) => opts.onChange({ ambienceVolume: v })),
        group('settings.intensity', ['soft', 'normal', 'full'] as const, s.audioIntensity, (v) => t(`settings.intensity_${v}`), (v) => opts.onChange({ audioIntensity: v })),
        h('p', { class: 'note' }, t('settings.intensity_note')),
        ...toggle('s-callouts', 'settings.callouts', 'settings.callouts_note', s.callouts, (v) => opts.onChange({ callouts: v })),
        ...toggle('s-subtitles', 'settings.subtitles', 'settings.subtitles_note', s.subtitles, (v) => opts.onChange({ subtitles: v })),
        ...toggle('s-clear', 'settings.clear_mix', 'settings.clear_mix_note', s.clearMix, (v) => opts.onChange({ clearMix: v })),
        ...toggle('s-haptics', 'settings.haptics', 'settings.haptics_note', s.haptics, (v) => opts.onChange({ haptics: v })),
      ),
      h('div', { class: 'panel settings-panel' },
        h('h3', { class: 'section-title' }, t('settings.playtest')),
        h('p', { class: 'note' }, t('settings.playtest_note')),
        h('div', { class: 'choice' }, exportBtn, resetBtn),
        status,
      ),
    );
  });
}

export interface WorkshopStat {
  labelKey: string;
  now: string | null;
  next: string | null;
}

export interface WorkshopCard {
  defenseId: string;
  nameKey: string;
  color: string;
  level: number;
  maxLevel: number;
  kind: 'buy' | 'upgrade' | 'max';
  price: number | null;
  affordable: boolean;
  /** Coins still missing, when not affordable. */
  missing: number;
  /** Stage number that gives this defence for free, when not owned yet. */
  freeInStage: number | null;
  stats: WorkshopStat[];
}

/** The store: buy defences and upgrade them up to the max level with coins. */
export function showWorkshop(
  ui: UiRoot,
  opts: { coins: number; cards: WorkshopCard[]; intro: boolean; onPurchase: (defenseId: string) => void; onBack: () => void },
): void {
  const t = ui.loc.t.bind(ui.loc);
  ui.show(() =>
    h('div', { class: 'screen workshop' },
      h('div', { class: 'select-head' },
        h('button', { class: 'btn small', onclick: opts.onBack }, t('select.back')),
        h('h2', {}, icon(WRENCH), t('workshop.title')),
        h('div', { class: 'coins', 'aria-live': 'polite' }, `${COIN} ${opts.coins}`),
      ),
      opts.intro && h('p', { class: 'workshop-intro' }, t('workshop.intro')),
      h('div', { class: 'workshop-grid' },
        ...opts.cards.map((c) => {
          const label =
            c.kind === 'max' ? t('workshop.max')
            : c.kind === 'buy' ? t('workshop.buy', { price: c.price ?? 0 })
            : t('workshop.upgrade', { price: c.price ?? 0 });
          return h('div', { class: `workshop-card ${c.level === 0 ? 'not-owned' : ''}` },
            h('div', { class: 'card-top' },
              h('span', { class: 'swatch big', style: { background: c.color } }),
              h('span', { class: 'card-name' }, t(c.nameKey)),
            ),
            h('div', { class: 'pips', 'aria-label': t('workshop.level', { level: c.level }) },
              ...Array.from({ length: c.maxLevel }, (_, i) => h('span', { class: i < c.level ? 'pip on' : 'pip' })),
            ),
            h('table', { class: 'stats' },
              ...c.stats.map((s) =>
                h('tr', {},
                  h('th', {}, t(s.labelKey)),
                  h('td', { dir: 'ltr' }, s.now ?? '–', s.next && s.next !== s.now ? h('span', { class: 'next' }, ` → ${s.next}`) : null),
                ),
              ),
            ),
            c.freeInStage != null && c.level === 0 && h('p', { class: 'note' }, t('workshop.free_in_stage', { stage: c.freeInStage })),
            h('button', {
              class: `btn ${c.kind === 'max' ? '' : 'primary'}`,
              disabled: c.kind === 'max' || !c.affordable,
              onclick: () => opts.onPurchase(c.defenseId),
            }, label),
            c.kind !== 'max' && !c.affordable && h('p', { class: 'note' }, t('workshop.need_more', { coins: c.missing })),
          );
        }),
      ),
    ),
  );
}

/**
 * City view: the free city-builder camera. The screen itself lets touches through to the game
 * canvas (pan, pinch, twist); only the top bar and its buttons take touches.
 */
export function showCity(
  ui: UiRoot,
  opts: {
    coins: number;
    /** First visit: a short explanation of Build mode. */
    intro: boolean;
    onIntroDone: () => void;
    /** The selected plot's panel, or null when nothing is selected. */
    panel: {
      empty: boolean;
      cards: CityCard[];
      /** Locked plot: the stage number the player must win first. */
      lockedStage?: number;
      /** The card shown as a see-through building on the plot. */
      previewId?: string | null;
      /** The Arsenal stands here: ammunition to buy, one row per owned launcher type. */
      ammo?: AmmoCard[];
    } | null;
    onBuyAmmo?: (defenseId: string) => void;
    /** Tapping a card (not its button) shows that building on the plot. */
    onPreview?: (buildingId: string) => void;
    /**
     * Every plot and launch pad as a list: the way to build without pointing into the 3D view
     * (keyboard, screen readers, or anyone who finds the plots hard to hit).
     */
    places?: { open: boolean; plots: PlacePlot[]; pads: PlacePad[] };
    onOpenPlaces?: () => void;
    onPickPlot?: (plotId: string) => void;
    onPickPad?: (padId: string) => void;
    /** The selected launch pad's panel: which defence starts there. */
    padPanel?: { padId: string; cards: PadCard[] } | null;
    onBuy: (buildingId: string) => void;
    onPlace?: (defenseId: string) => void;
    onAuto?: (defenseId: string) => void;
    onClosePanel: () => void;
    onBack: () => void;
    onRecenter: () => void;
  },
): void {
  const t = ui.loc.t.bind(ui.loc);
  ui.show(() => {
    const p = opts.panel;
    const card = (c: CityCard) => {
      const label =
        c.kind === 'max' ? t('workshop.max')
        : c.kind === 'build' ? t('city.build', { price: c.price ?? 0 })
        : t('workshop.upgrade', { price: c.price ?? 0 });
      const previewing = p?.previewId === c.buildingId;
      const preview = () => opts.onPreview?.(c.buildingId);
      return h('div', {
        class: `workshop-card city-card${previewing ? ' previewing' : ''}`,
        // The card itself previews the building, so it is a (keyboard) button too when there is a choice.
        role: p && p.cards.length > 1 ? 'button' : null,
        tabindex: p && p.cards.length > 1 ? 0 : null,
        'aria-pressed': p && p.cards.length > 1 ? String(previewing) : null,
        'aria-label': p && p.cards.length > 1 ? t('city.preview_card', { name: t(c.nameKey) }) : null,
        'data-focus-key': `card:${c.buildingId}`,
        onclick: (e: Event) => { if (!(e.target as HTMLElement).closest('button')) preview(); },
        onkeydown: (e: KeyboardEvent) => {
          if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); preview(); }
        },
      },
        h('div', { class: 'card-top' },
          h('span', { class: 'swatch big', style: { background: c.color } }),
          h('span', { class: 'card-name' }, t(c.nameKey)),
          previewing && h('span', { class: 'preview-tag', 'aria-label': t('city.previewing') }, '👁'),
        ),
        h('div', { class: 'pips', 'aria-label': t('workshop.level', { level: c.level }) },
          ...Array.from({ length: c.maxLevel }, (_, i) => h('span', { class: i < c.level ? 'pip on' : 'pip' })),
        ),
        // One effect line keeps the card short on phones: what the purchase gives, or the current effect at max.
        c.nextValue != null
          ? h('p', { class: 'effect next' }, c.level > 0 ? '↑ ' : '', t(c.effectKey, { value: c.nextValue }))
          : h('p', { class: 'effect' }, t(c.effectKey, { value: c.value })),
        h('button', {
          class: `btn ${c.kind === 'max' ? '' : 'primary'}`,
          disabled: c.kind === 'max' || !c.affordable,
          onclick: () => opts.onBuy(c.buildingId),
        }, label),
        c.kind !== 'max' && !c.affordable && h('p', { class: 'note' }, t('workshop.need_more', { coins: c.missing })),
      );
    };
    const ammoRow = (a: AmmoCard) => {
      const name = t(a.nameKey);
      return h('div', { class: 'ammo-row' },
        h('span', { class: 'swatch', style: { background: a.color } }),
        h('div', { class: 'ammo-info' },
          h('span', { class: 'card-name' }, name),
          h('span', { class: 'ammo-stock' }, t('arsenal.stock', { n: a.stock, max: a.capacity })),
          h('div', { class: 'ammo-meter', role: 'progressbar', 'aria-label': t('arsenal.stock', { n: a.stock, max: a.capacity }), 'aria-valuemin': 0, 'aria-valuemax': a.capacity, 'aria-valuenow': a.stock },
            h('span', { style: { width: `${a.capacity ? Math.round((a.stock / a.capacity) * 100) : 0}%` } })),
        ),
        h('button', {
          class: 'btn primary small', disabled: !a.fits || !a.affordable,
          'aria-label': t('arsenal.buy_label', { n: a.packSize, name, price: a.price }),
          'data-focus-key': `ammo:${a.defenseId}`,
          onclick: () => opts.onBuyAmmo?.(a.defenseId),
        }, t('arsenal.buy', { n: a.packSize, price: a.price })),
        !a.fits ? h('p', { class: 'note' }, t('arsenal.full'))
        : !a.affordable ? h('p', { class: 'note' }, t('workshop.need_more', { coins: a.missing })) : null,
      );
    };
    const padCard = (c: PadCard) =>
      h('div', { class: 'workshop-card city-card' },
        h('div', { class: 'card-top' },
          h('span', { class: 'swatch big', style: { background: c.color } }),
          h('span', { class: 'card-name' }, t(c.nameKey)),
        ),
        c.here
          ? h('p', { class: 'effect' }, t(c.chosen ? 'city.pad_here_chosen' : 'city.pad_here_auto'))
          : h('p', { class: 'effect' }, t('city.pad_elsewhere', { dir: t(`dir.${c.currentPad}`) })),
        c.here && c.chosen
          ? h('button', { class: 'btn', onclick: () => opts.onAuto?.(c.defenseId) }, t('city.pad_auto'))
          : h('button', { class: 'btn primary', onclick: () => opts.onPlace?.(c.defenseId) }, t(c.here ? 'city.pad_keep' : 'city.pad_place')),
      );
    const pp = opts.padPanel;
    const places = opts.places;
    const placeButton = (label: string, status: string, onPick: () => void, locked = false) =>
      h('button', { class: `place-item${locked ? ' locked' : ''}`, 'aria-label': `${label}: ${status}`, onclick: onPick },
        h('span', { class: 'place-name' }, label),
        h('span', { class: 'place-status' }, status),
      );
    const placesPanel = () => places && h('div', { class: 'panel city-panel places-panel', 'data-autofocus': '' },
      h('div', { class: 'city-panel-head' },
        h('h3', {}, t('city.places_title')),
        h('button', { class: 'btn small panel-close', 'aria-label': t('city.close'), onclick: opts.onClosePanel }, '✕'),
      ),
      h('h4', { class: 'places-head' }, t('city.places_plots')),
      h('div', { class: 'places-list' },
        ...places.plots.map((q) => placeButton(
          t('city.place_plot', { n: q.number }),
          q.lockedStage ? t('city.locked_help', { stage: q.lockedStage })
          : q.nameKey ? `${t(q.nameKey)} · ${t('workshop.level', { level: q.level ?? 1 })}`
          : t('city.place_empty'),
          () => opts.onPickPlot?.(q.plotId),
          !!q.lockedStage,
        )),
      ),
      h('h4', { class: 'places-head' }, t('city.places_pads')),
      h('div', { class: 'places-list' },
        ...places.pads.map((q) => placeButton(
          t('city.pad_title', { dir: t(`dir.${q.padId}`) }),
          q.nameKeys.length ? q.nameKeys.map((k) => t(k)).join(', ') : t('city.place_pad_free'),
          () => opts.onPickPad?.(q.padId),
        )),
      ),
    );
    return h('div', { class: 'screen city-view' },
      h('div', { class: 'city-bar' },
        h('button', { class: 'btn small', onclick: opts.onBack }, t('select.back')),
        h('h2', {}, icon(CITY), t('city.title')),
        h('div', { class: 'coins', 'aria-live': 'polite' }, `${COIN} ${opts.coins}`),
        h('button', { class: 'btn small', onclick: opts.onRecenter }, t('city.recenter')),
      ),
      opts.intro
        ? h('div', { class: 'panel city-panel' },
            h('p', {}, t('city.intro')),
            h('button', { class: 'btn primary', onclick: opts.onIntroDone }, t('hint.dismiss')),
          )
        : pp
          ? h('div', { class: 'panel city-panel', 'data-autofocus': '' },
              h('div', { class: 'city-panel-head' },
                h('h3', {}, t('city.pad_title', { dir: t(`dir.${pp.padId}`) })),
                h('button', { class: 'btn small panel-close', 'aria-label': t('city.close'), onclick: opts.onClosePanel }, '✕'),
              ),
              h('p', { class: 'note' }, t('city.pad_help')),
              pp.cards.length ? h('div', { class: 'city-cards' }, ...pp.cards.map(padCard)) : h('p', { class: 'note' }, t('city.pad_none')),
            )
        : p
          ? h('div', { class: 'panel city-panel', 'data-autofocus': '' },
              h('div', { class: 'city-panel-head' },
                h('h3', {}, p.lockedStage ? `🔒 ${t('city.locked_plot')}` : t(p.empty ? 'city.empty_plot' : 'city.building')),
                h('button', { class: 'btn small panel-close', 'aria-label': t('city.close'), onclick: opts.onClosePanel }, '✕'),
              ),
              p.lockedStage
                ? h('p', { class: 'note' }, t('city.locked_help', { stage: p.lockedStage }))
                : p.cards.length
                  ? h('div', { class: 'city-cards' }, ...p.cards.map(card))
                  : h('p', { class: 'note' }, t('city.all_built')),
              !p.lockedStage && p.cards.length > 1 && h('p', { class: 'note' }, t('city.preview_help')),
              p.ammo && h('div', { class: 'ammo-shop' },
                h('h4', {}, t('arsenal.title')),
                h('p', { class: 'note' }, t('arsenal.help')),
                ...p.ammo.map(ammoRow),
              ),
            )
          : places?.open
            ? placesPanel()
            : h('div', { class: 'city-help-row' },
                h('p', { class: 'city-help' }, t('city.help')),
                places && h('button', { class: 'btn small places-btn', onclick: opts.onOpenPlaces }, t('city.places_open')),
              ),
    );
  });
}

/** One launcher type's ammunition at the Arsenal. */
export interface AmmoCard {
  defenseId: string;
  nameKey: string;
  color: string;
  stock: number;
  capacity: number;
  packSize: number;
  price: number;
  fits: boolean;
  affordable: boolean;
  missing: number;
}

/** A plot in the city's place list. */
export interface PlacePlot {
  plotId: string;
  /** 1-based, in the order of the content file. */
  number: number;
  /** The building standing there (name key and level), if any. */
  nameKey?: string;
  level?: number;
  /** Locked plot: the stage to win first. */
  lockedStage?: number;
}

/** A launch pad in the city's place list, with the defences standing on it. */
export interface PlacePad {
  padId: string;
  nameKeys: string[];
}

/** One owned defence in a launch pad's panel. */
export interface PadCard {
  defenseId: string;
  nameKey: string;
  color: string;
  /** It stands on this pad now. */
  here: boolean;
  /** The player chose its pad (otherwise each stage picks). */
  chosen: boolean;
  /** Pad it stands on now. */
  currentPad: string;
}

export interface CityCard {
  buildingId: string;
  nameKey: string;
  effectKey: string;
  color: string;
  level: number;
  maxLevel: number;
  kind: 'build' | 'upgrade' | 'max';
  price: number | null;
  affordable: boolean;
  missing: number;
  value: number;
  nextValue: number | null;
}

/** Gentle help after repeated losses: a tip and a little extra shield. Never an automatic win. */
export function showHelp(ui: UiRoot, opts: { tipKey?: string; bonus: number; onStart: () => void }): void {
  const t = ui.loc.t.bind(ui.loc);
  ui.show(() =>
    h('div', { class: 'screen modal' },
      h('div', { class: 'panel hint help' },
        h('h2', {}, t('help.title')),
        opts.tipKey && h('p', {}, t(opts.tipKey)),
        h('p', { class: 'bonus' }, t('help.bonus', { points: opts.bonus })),
        h('button', { class: 'btn primary', onclick: opts.onStart }, t('help.start')),
      ),
    ),
  );
}
