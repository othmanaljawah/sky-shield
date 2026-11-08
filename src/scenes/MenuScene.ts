import Phaser from 'phaser';
import type { AppContext } from '../app/AppContext';
import { openSettings } from '../app/settings';
import { TEST_HOOKS } from '../app/testHooks';
import { workshopCards } from '../app/workshopView';
import { showCity, showMenu, showStageSelect, showWorkshop, type CityCard, type PadCard } from '../ui/screens';
import { syncCityDefenses } from '../app/cityDefenses';
import { cityDefenseLayout } from '../core/loadout';
import { colorOf } from './art';
import { Vector3 } from 'three';
import { CITY_CENTER_Z } from '../render3d/World3D';

type MenuScreen = 'menu' | 'select' | 'workshop';

const WORKSHOP_INTRO = 'workshop_intro';
const CITY_INTRO = 'city_intro';

export class MenuScene extends Phaser.Scene {
  private startOn: MenuScreen = 'menu';
  /** Sparkles when something is built, upgraded or placed in the city. */
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;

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
    else this.showMain(requested && content.stages[requested] ? requested : null);
  }

  update(_time: number, deltaMs: number): void {
    this.ctx.world3d.update(Math.min(deltaMs / 1000, 0.05));
  }

  private showMain(devStage: string | null): void {
    const { profile, ui, services } = this.ctx;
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
    const { ui, world3d, city, profile, services, content } = this.ctx;
    let selected: string | null = null;
    let selectedPad: string | null = null;
    let intro = !profile.hasSeenHint(CITY_INTRO);
    world3d.setMode('city');
    syncCityDefenses(this.ctx);
    const select = (plotId: string | null) => {
      selected = plotId;
      selectedPad = null;
      world3d.cityView?.select(plotId);
      render();
    };
    const selectPad = (padId: string | null) => {
      selectedPad = padId;
      selected = null;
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
      world3d.cityView?.sync(profile.buildings);
      const plot = content.city.plots.find((q) => q.plotId === selected);
      if (plot) this.sparkle(plot.x, 50, plot.z);
      render();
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
        panel: selected ? { empty: !city.buildingOn(selected), cards: cards(selected) } : null,
        padPanel: selectedPad ? { padId: selectedPad, cards: padCards(selectedPad) } : null,
        onBuy: buy,
        onPlace: (defenseId) => place(defenseId, selectedPad),
        onAuto: (defenseId) => place(defenseId, null),
        onClosePanel: () => (selectedPad ? selectPad(null) : select(null)),
        onBack: () => {
          world3d.onCityTap = null;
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
      })),
      onPick: (id) => this.startStage(id),
      onBack: () => this.showMain(null),
      onWorkshop: () => this.showWorkshop(() => this.showSelect()),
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
