import Phaser from 'phaser';
import type { AppContext } from '../app/AppContext';
import { openSettings } from '../app/settings';
import { TEST_HOOKS } from '../app/testHooks';
import { workshopCards } from '../app/workshopView';
import { showCity, showMenu, showStageSelect, showWorkshop } from '../ui/screens';

type MenuScreen = 'menu' | 'select' | 'workshop';

const WORKSHOP_INTRO = 'workshop_intro';

export class MenuScene extends Phaser.Scene {
  private startOn: MenuScreen = 'menu';

  constructor(private readonly ctx: AppContext) {
    super('Menu');
  }

  init(data: { screen?: MenuScreen }): void {
    this.startOn = data?.screen ?? 'menu';
  }

  create(): void {
    const { content } = this.ctx;
    this.ctx.world3d.setMode('menu');
    this.ctx.world3d.addTo(this);
    this.ctx.ui.clearHud();
    this.ctx.services.audio.setMusic('menu');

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

  /** Free city-builder camera over the base (Build mode grows from here in milestone 9). */
  private showCity(onBack: () => void): void {
    const { ui, world3d } = this.ctx;
    world3d.setMode('city');
    showCity(ui, {
      onBack: () => {
        world3d.setMode('menu');
        onBack();
      },
      onRecenter: () => world3d.city.reset(),
    });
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
