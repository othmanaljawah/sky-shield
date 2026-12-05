import Phaser from 'phaser';
import type { AppContext } from '../app/AppContext';
import { openSettings } from '../app/settings';
import { TEST_HOOKS } from '../app/testHooks';
import { workshopCards } from '../app/workshopView';
import { showCity, showMenu, showStageSelect, showWorkshop, type AmmoCard, type CityCard, type PadCard } from '../ui/screens';
import { syncCityDefenses } from '../app/cityDefenses';
import { cityDefenseLayout } from '../core/loadout';
import { colorOf } from './art';
import { Vector3 } from 'three';
import { CITY_CENTER_Z } from '../render3d/World3D';

type MenuScreen = 'menu' | 'select' | 'workshop' | 'city';

const WORKSHOP_INTRO = 'workshop_intro';
const CITY_INTRO = 'city_intro';
/** The building that sells ammunition (data/buildings.json). */
const ARSENAL = 'arsenal';

export class MenuScene extends Phaser.Scene {
  private startOn: MenuScreen = 'menu';
  /** Sparkles when something is built, upgraded or placed in the city. */
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  /** Bumped to cancel a running camera glide (frameAbovePanel). */
  private frameToken = 0;

  constructor(private readonly ctx: AppContext) {
    super('Menu');
  }

  init(data: { screen?: MenuScreen }): void {
    this.startOn = data?.screen ?? 'menu';
  }

  create(): void {
    const { content } = this.ctx;
    this.ctx.syncOrientation();
    this.ctx.world3d.setMode('menu');
    this.ctx.world3d.addTo(this);
    this.sparks = this.add.particles(0, 0, 'spark', {
      speed: { min: 50, max: 220 }, lifespan: { min: 400, max: 900 }, scale: { start: 1, end: 0 },
      tint: [0xffd34d, 0xffffff, 0x6be3ff, 0xff6b9a], gravityY: 160, emitting: false, maxParticles: 120,
    }).setDepth(10);
    this.ctx.ui.clearHud();
    this.ctx.services.audio.setMusic('menu');
    syncCityDefenses(this.ctx);

    // Dev builds accept ?stage=<id> (e.g. ?stage=dev_all) to jump straight into any stage from Play.
    const requested = TEST_HOOKS ? new URLSearchParams(location.search).get('stage') : null;
    if (this.startOn === 'select') this.showSelect();
    else if (this.startOn === 'workshop') this.showWorkshop(() => this.showSelect());
    else if (this.startOn === 'city') this.showCity(() => this.showSelect());
    else this.showMain(requested && content.stages[requested] ? requested : null);
  }

  update(_time: number, deltaMs: number): void {
    const w3d = this.ctx.world3d;
    w3d.update(Math.min(deltaMs / 1000, 0.05));
    // City ambience follows the view and the day/night clock (more birds by day, crickets at night).
    this.ctx.services.audio.setAmbience(w3d.mode3d === 'city' ? 'city' : 'menu', w3d.night);
  }

  private showMain(devStage: string | null): void {
    const { profile, ui, services } = this.ctx;
    services.audio.setMusic('menu');
    syncCityDefenses(this.ctx); // owned defences or colours may have changed (workshop, settings)
    showMenu(ui, {
      coins: profile.wallet.balance,
      onPlay: () => (devStage ? this.startStage(devStage) : this.showSelect()),
      onCity: () => this.showCity(() => this.showMain(devStage)),
      onWorkshop: () => this.showWorkshop(() => this.showMain(devStage)),
      onSettings: () => openSettings(this.ctx, () => this.showMain(devStage)),
      onLanguage: async (lang) => {
        profile.setLanguage(lang);
        await services.loc.setLanguage(lang);
        await profile.persist();
      },
    });
  }

  /**
   * Build mode: the free city-builder camera over the base. Tapping a plot opens a panel to build
   * on it or upgrade what stands there; coins go through the wallet log (core/City). Tapping a
   * launch pad chooses which defence starts there in every stage (Profile.defensePads).
   */
  private showCity(onBack: () => void): void {
    const { ui, world3d, city, arsenal, profile, services, content } = this.ctx;
    let selected: string | null = null;
    let selectedPad: string | null = null;
    /** The building shown see-through on the selected plot (first offer unless the player picks another). */
    let previewId: string | null = null;
    /** The list of every plot and pad (keyboard and screen-reader way to build). */
    let placesOpen = false;
    let intro = !profile.hasSeenHint(CITY_INTRO);
    world3d.setMode('city');
    // Build mode gets the calmest music.
    services.audio.setMusic('city');
    syncCityDefenses(this.ctx);
    world3d.cityView?.setLocked(city.lockedPlots());
    const select = (plotId: string | null) => {
      placesOpen = false;
      selected = plotId;
      selectedPad = null;
      previewId = null;
      world3d.cityView?.select(plotId);
      render();
      const plot = content.city.plots.find((q) => q.plotId === plotId);
      if (plot) this.frameAbovePanel(plot.x, plot.z);
    };
    const selectPad = (padId: string | null) => {
      placesOpen = false;
      selectedPad = padId;
      selected = null;
      previewId = null;
      this.frameToken++;
      world3d.cityView?.select(null);
      world3d.cityView?.selectPad(padId);
      render();
    };
    const padCards = (padId: string): PadCard[] => {
      const layout = cityDefenseLayout(content, (id) => profile.defenseLevel(id), profile.defensePads);
      return layout.map((l) => {
        const def = content.defenses[l.defenseId];
        return { defenseId: l.defenseId, nameKey: def.name_key, color: colorOf(def, profile.settings.colorBlind), here: l.pad === padId, chosen: l.chosen, currentPad: l.pad };
      });
    };
    const place = (defenseId: string, padId: string | null) => {
      if (padId) profile.placeDefense(defenseId, padId);
      else profile.clearDefensePad(defenseId);
      services.audio.play('click');
      services.analytics.log('defense_placed', { defenseId, pad: padId ?? 'auto' });
      void profile.persist();
      syncCityDefenses(this.ctx);
      const pad = content.world.pads.find((q) => q.padId === padId);
      if (pad) this.sparkle(pad.x, 30, CITY_CENTER_Z + pad.y);
      render();
    };
    const cards = (plotId: string): CityCard[] =>
      city.offersForPlot(plotId).map((o) => {
        const def = content.city.buildings[o.buildingId];
        return {
          buildingId: o.buildingId, nameKey: def.name_key, effectKey: def.effect_key, color: def.color,
          level: o.level, maxLevel: def.levels.length, kind: o.kind, price: o.price, affordable: o.affordable,
          missing: o.price != null ? Math.max(0, o.price - profile.wallet.balance) : 0, value: o.value, nextValue: o.nextValue,
        };
      });
    const ammoCards = (): AmmoCard[] =>
      arsenal.offers().map((o) => {
        const def = content.defenses[o.defenseId];
        return {
          defenseId: o.defenseId, nameKey: def.name_key, color: colorOf(def, profile.settings.colorBlind),
          stock: o.stock, capacity: o.capacity, packSize: o.packSize, price: o.price, fits: o.fits, affordable: o.affordable,
          missing: Math.max(0, o.price - profile.wallet.balance),
        };
      });
    const buyAmmo = (defenseId: string) => {
      const res = arsenal.buy(defenseId);
      if (!res.ok) return;
      services.audio.play('coin');
      services.analytics.log('ammo_bought', {
        defenseId, count: res.offer.packSize, price: res.offer.price, stock: res.offer.stock, balanceAfter: profile.wallet.balance,
      });
      void profile.persist();
      render();
    };
    const buy = (buildingId: string) => {
      if (!selected) return;
      const res = city.buildingOn(selected) ? city.upgrade(selected) : city.build(selected, buildingId);
      if (!res.ok) return;
      services.audio.play('coin');
      const { offer } = res;
      services.analytics.log(offer.kind === 'build' ? 'building_built' : 'building_upgraded', {
        buildingId, plotId: selected, level: offer.nextLevel ?? 0, price: offer.price ?? 0, balanceAfter: profile.wallet.balance,
      });
      void profile.persist();
      previewId = null;
      world3d.cityView?.preview(null);
      world3d.cityView?.sync(profile.buildings);
      const plot = content.city.plots.find((q) => q.plotId === selected);
      if (plot) this.sparkle(plot.x, 50, plot.z);
      render();
    };
    /** Shows the previewed building as a ghost on the selected plot: the next level it would get. */
    const syncPreview = (list: CityCard[]) => {
      // An empty plot previews the first offer at once; a built plot (an upgrade) only when its card
      // is tapped, so a fresh purchase is seen popping up rather than hidden behind the next ghost.
      const built = !!(selected && city.buildingOn(selected));
      const pick = list.find((c) => c.buildingId === previewId) ?? (built ? undefined : list.find((c) => c.kind !== 'max'));
      previewId = pick && pick.kind !== 'max' ? pick.buildingId : null;
      world3d.cityView?.preview(selected && pick && pick.kind !== 'max' ? selected : null, pick?.buildingId, (pick?.level ?? 0) + 1);
    };
    const panel = () => {
      if (!selected) {
        world3d.cityView?.preview(null);
        return null;
      }
      const lock = city.lockOf(selected);
      if (lock) {
        world3d.cityView?.preview(null);
        return { empty: true, cards: [], lockedStage: content.world.stages.indexOf(lock) + 1 };
      }
      const list = cards(selected);
      syncPreview(list);
      const here = city.buildingOn(selected);
      return { empty: !here, cards: list, previewId, ammo: here?.buildingId === ARSENAL ? ammoCards() : undefined };
    };
    const places = () => {
      const layout = cityDefenseLayout(content, (id) => profile.defenseLevel(id), profile.defensePads);
      return {
        open: placesOpen,
        plots: content.city.plots.map((q, i) => {
          const lock = city.lockOf(q.plotId);
          const b = city.buildingOn(q.plotId);
          return {
            plotId: q.plotId, number: i + 1,
            nameKey: b ? content.city.buildings[b.buildingId]?.name_key : undefined, level: b?.level,
            lockedStage: lock ? content.world.stages.indexOf(lock) + 1 : undefined,
          };
        }),
        pads: content.world.pads.map((q) => ({
          padId: q.padId,
          nameKeys: layout.filter((l) => l.pad === q.padId).map((l) => content.defenses[l.defenseId].name_key),
        })),
      };
    };
    const render = () =>
      showCity(ui, {
        coins: profile.wallet.balance,
        intro,
        onIntroDone: () => {
          intro = false;
          profile.markHintSeen(CITY_INTRO);
          services.analytics.log('tutorial_step_completed', { step: CITY_INTRO });
          void profile.persist();
          render();
        },
        panel: panel(),
        onPreview: (buildingId) => {
          previewId = buildingId;
          render();
        },
        padPanel: selectedPad ? { padId: selectedPad, cards: padCards(selectedPad) } : null,
        places: places(),
        onOpenPlaces: () => {
          placesOpen = true;
          render();
        },
        onPickPlot: (plotId) => select(plotId),
        onPickPad: (padId) => selectPad(padId),
        onBuy: buy,
        onBuyAmmo: buyAmmo,
        onPlace: (defenseId) => place(defenseId, selectedPad),
        onAuto: (defenseId) => place(defenseId, null),
        onClosePanel: () => {
          if (placesOpen) { placesOpen = false; render(); }
          else if (selectedPad) selectPad(null);
          else select(null);
        },
        onBack: () => {
          world3d.onCityTap = null;
          world3d.cityView?.preview(null);
          world3d.setMode('menu');
          onBack();
        },
        onRecenter: () => world3d.city.reset(),
      });
    world3d.onCityTap = (hit) => {
      if (intro) return;
      if (hit?.kind === 'pad') selectPad(hit.id);
      else select(hit?.id ?? null);
    };
    render();
  }

  /**
   * Glides the city camera until a ground point sits in the middle of the free screen above the
   * Build panel, so the preview on a selected plot is never hidden behind the panel. Stops early
   * when the player touches the screen or selects something else.
   */
  private frameAbovePanel(x: number, z: number): void {
    const { world3d } = this.ctx;
    const token = ++this.frameToken;
    const canvas = document.querySelector('#game canvas');
    let frames = 0;
    const stop = () => { this.frameToken++; };
    canvas?.addEventListener('pointerdown', stop, { once: true });
    const step = () => {
      if (token !== this.frameToken || frames++ > 40) { canvas?.removeEventListener('pointerdown', stop); return; }
      const panel = document.querySelector('.city-panel');
      const bar = document.querySelector('.city-bar');
      const rect = canvas?.getBoundingClientRect();
      const p = world3d.project(new Vector3(x, 30, z));
      if (!panel || !rect || !p) return;
      const k = world3d.screen.width / rect.width;
      const top = ((bar?.getBoundingClientRect().bottom ?? rect.top) - rect.top) * k;
      const bottom = (panel.getBoundingClientRect().top - rect.top) * k;
      const errY = p.y - (top + bottom) / 2;
      const errX = p.x - world3d.screen.width / 2;
      if (Math.abs(errY) < 6 && Math.abs(errX) < 6) { canvas?.removeEventListener('pointerdown', stop); return; }
      // Ground units per screen pixel, roughly; ease a quarter of the way each frame.
      const c = world3d.city;
      const s = (c.distance / world3d.screen.height) * 0.25;
      const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
      c.pan(sin * errY * s + cos * errX * s, cos * errY * s - sin * errX * s);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** A burst of sparkles over a point of the city (world coordinates). */
  private sparkle(x: number, y: number, z: number): void {
    const p = this.ctx.world3d.project(new Vector3(x, y, z));
    if (p) this.sparks.explode(28, p.x, p.y);
    this.ctx.services.audio.play('sparkle');
  }

  private showSelect(): void {
    const { content, profile, ui } = this.ctx;
    const order = content.world.stages;
    showStageSelect(ui, {
      totalStars: profile.totalStars,
      cards: order.map((id, i) => ({
        stageId: id,
        number: i + 1,
        nameKey: content.stages[id].name_key,
        stars: profile.stage(id).bestStars,
        unlocked: profile.isUnlocked(order, id),
        dusk: content.stages[id].detectRadius != null,
        commendations: {
          earned: (content.stages[id].commendations ?? []).filter((c) => profile.hasCommendation(`${id}:${c.id}`)).length,
          total: content.stages[id].commendations?.length ?? 0,
        },
      })),
      onPick: (id) => this.startStage(id),
      onBack: () => this.showMain(null),
      onWorkshop: () => this.showWorkshop(() => this.showSelect()),
      stock: this.ctx.city.plotOf(ARSENAL)
        ? this.ctx.arsenal.offers().map((o) => ({ nameKey: content.defenses[o.defenseId].name_key, stock: o.stock, low: o.stock < o.packSize }))
        : undefined,
      // Stages 4 and 5 use most of the free load: point at the Arsenal once the player can build it.
      arsenalTip: !this.ctx.city.plotOf(ARSENAL) && order.length > 3 && profile.isUnlocked(order, order[3]) && this.ctx.city.offer(ARSENAL).affordable,
      // A dusk stage is open and there is no radar station yet.
      radarTip: !this.ctx.city.plotOf('radar') && order.some((id) => content.stages[id].detectRadius != null && profile.isUnlocked(order, id)),
    });
  }

  private showWorkshop(onBack: () => void): void {
    const { content, profile, shop, ui, services } = this.ctx;
    const intro = !profile.hasSeenHint(WORKSHOP_INTRO);
    const render = () =>
      showWorkshop(ui, {
        coins: profile.wallet.balance,
        cards: workshopCards(content, shop, profile.wallet.balance),
        intro,
        onBack: () => {
          if (intro) {
            profile.markHintSeen(WORKSHOP_INTRO);
            services.analytics.log('tutorial_step_completed', { step: WORKSHOP_INTRO });
            void profile.persist();
          }
          onBack();
        },
        onPurchase: (defenseId) => {
          const res = shop.purchase(defenseId);
          if (!res.ok) return;
          services.audio.play('coin');
          const { offer } = res;
          services.analytics.log(offer.kind === 'buy' ? 'defense_bought' : 'defense_upgraded', {
            defenseId, level: offer.nextLevel ?? 0, price: offer.price ?? 0, source: 'coins', balanceAfter: profile.wallet.balance,
          });
          void profile.persist();
          render();
        },
      });
    render();
  }

  private startStage(stageId: string): void {
    this.ctx.ui.clear();
    this.scene.start('Stage', { stageId });
  }
}
