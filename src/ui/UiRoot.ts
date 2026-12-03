// DOM overlay that sits above the Phaser canvas. All user-facing text lives here,
// which gives native Arabic shaping, right-to-left layout and scalable fonts.

import type { ILocalizationService } from '../services/interfaces';

type Child = Node | string | null | undefined | false;

/** Tiny element builder: h('button', { class: 'btn', onclick }, 'Play'). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c != null && c !== false) el.append(c);
  return el;
}

export class UiRoot {
  /** Screen layer: menus, results, pause. Replaced as a whole on each show(). */
  private readonly screenLayer: HTMLElement;
  /** HUD layer: stays during a stage, under the screen layer. */
  readonly hudLayer: HTMLElement;
  private rerender: (() => void) | null = null;

  constructor(private readonly root: HTMLElement, readonly loc: ILocalizationService) {
    this.hudLayer = h('div', { class: 'layer hud-layer' });
    this.screenLayer = h('div', { class: 'layer screen-layer' });
    root.append(this.hudLayer, this.screenLayer);
    loc.onChange(() => {
      this.applyDirection();
      this.rerender?.();
    });
    this.applyDirection();
  }

  /** Shows a screen; `build` is re-run when the language changes so text and direction update. */
  show(build: () => HTMLElement): void {
    this.rerender = () => {
      // A control marked data-focus-key keeps keyboard focus when the screen is rebuilt around it.
      const key = (document.activeElement as HTMLElement | null)?.dataset?.focusKey;
      const screen = build();
      this.screenLayer.replaceChildren(screen);
      const same = key ? screen.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`) : null;
      if (same) same.focus({ preventScroll: true });
      this.announce(screen);
    };
    this.rerender();
  }

  clear(): void {
    this.rerender = null;
    this.screenLayer.replaceChildren();
    this.hudLayer.inert = false;
  }

  /**
   * Accessibility for a new screen: a modal is a dialog that keeps the HUD behind it out of reach,
   * and keyboard focus moves onto the screen so Tab starts there and screen readers read it.
   * Focus goes to the screen itself, not a button, so a Space still held from firing can't
   * press "Next" or "Try again" by accident.
   */
  private announce(screen: HTMLElement): void {
    const modal = screen.classList.contains('modal');
    this.hudLayer.inert = modal;
    if (modal) {
      screen.setAttribute('role', 'dialog');
      screen.setAttribute('aria-modal', 'true');
      const title = screen.querySelector('h2');
      if (title) {
        title.id ||= 'screen-title';
        screen.setAttribute('aria-labelledby', title.id);
      }
    }
    screen.tabIndex = -1;
    if (screen.contains(document.activeElement)) return;
    // A panel that just opened (marked data-autofocus) gets focus on its first control, so keyboard
    // users continue where they acted instead of starting again from the top of the screen.
    const panel = screen.querySelector<HTMLElement>('[data-autofocus]');
    const first = panel?.querySelector<HTMLElement>('button:not([disabled]):not(.panel-close), [tabindex="0"]');
    (first ?? panel?.querySelector<HTMLElement>('button') ?? screen).focus({ preventScroll: true });
  }

  clearHud(): void {
    this.hudLayer.replaceChildren();
  }

  /** Short floating message, e.g. "Out of range". x/y are viewport pixels. */
  toast(text: string, x: number, y: number): void {
    const el = h('div', { class: 'toast', style: { left: `${x}px`, top: `${y}px` } }, text);
    this.hudLayer.append(el);
    setTimeout(() => el.remove(), 800);
  }

  private applyDirection(): void {
    document.documentElement.lang = this.loc.language;
    document.documentElement.dir = this.loc.direction;
    document.title = this.loc.t('app.title');
    this.root.dataset.lang = this.loc.language;
  }
}
