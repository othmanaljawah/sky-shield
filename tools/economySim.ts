// Economy simulation (milestone 28): plays every stage with the scripted players from the tests
// and measures wins, stars, length, coins and interceptor use, then sets the earnings against
// everything there is to buy. Run with `npm run economy`; any price, reward or stage change
// should be checked with it before it ships (docs/evolution/04).
//
// The scripted players react instantly and never misread the screen, so real players will do
// worse. The numbers show the shape of the economy, not the difficulty a person feels.

import { rewardFor, StageSim, starsFor } from '../src/core/StageSim';
import { commendationMet } from '../src/core/commendations';
import { debrief } from '../src/core/debrief';
import type { RadarCover } from '../src/core/City';
import type { GameContent } from '../src/core/types';
import { BEGINNER, GOOD, humanLikeMixedPlayer, seededRng, type Skill } from '../tests/helpers';

export const PLAYERS: Record<string, Skill> = { careful: GOOD, beginner: BEGINNER };

export interface StageRow {
  stageId: string;
  player: string;
  level: number;
  games: number;
  wins: number;
  avgStars: number;
  /** Average seconds of a won game. */
  avgSeconds: number;
  /** Average coins for a first win (no replay factor, no city bonus). */
  avgCoins: number;
  /** Average interceptors fired per launcher type, and the free load per stage. */
  used: Record<string, number>;
  freeLoad: Record<string, number>;
  /** Share of games in which a launcher's free load ran out. */
  ranOut: number;
  /** Share of games that earned each commendation (Standard difficulty, so never 'expert'). */
  commendations: Record<string, number>;
}

export interface EconomyReport {
  rows: StageRow[];
  sinks: { secondLaunchers: number; upgrades: number; buildings: number; total: number };
  /** Coins for a perfect first pass (3 stars and the speed bonus in every stage). */
  maxFirstPass: number;
  /** Average first-pass coins after each stage, by player (level 1). */
  campaign: Record<string, number[]>;
}

export interface EconomyOptions {
  runs?: number;
  levels?: number[];
  /** Longest simulated game, seconds. */
  maxSeconds?: number;
  /** A city radar station for every game (default none). */
  radar?: RadarCover | null;
  /** Only these stages (default all of World 1). */
  stages?: string[];
}

export function runEconomy(c: GameContent, opts: EconomyOptions = {}): EconomyReport {
  const runs = opts.runs ?? 20;
  const levels = opts.levels ?? [1, 3, 5];
  const maxSeconds = opts.maxSeconds ?? 400;
  const rows: StageRow[] = [];
  for (const stageId of opts.stages ?? c.world.stages) {
    const st = c.stages[stageId];
    for (const [player, skill] of Object.entries(PLAYERS)) {
      for (const level of levels) {
        let wins = 0, stars = 0, seconds = 0, coins = 0, ranOut = 0;
        const earned: Record<string, number> = Object.fromEntries((st.commendations ?? []).map((cm) => [cm.id, 0]));
        const used: Record<string, number> = {}, freeLoad: Record<string, number> = {};
        for (let seed = 1; seed <= runs; seed++) {
          const s = new StageSim(c, st, st.loadout.map((l) => ({ ...l, level })), seededRng(seed * 7 + level), 0, null, 1, {}, opts.radar ?? null);
          for (const d of s.defenses) if (d.def.kind === 'interceptor' && Number.isFinite(d.ammoLeft)) freeLoad[d.def.defenseId] = d.ammoLeft;
          const play = humanLikeMixedPlayer(seed, skill);
          for (let t = 0; t < maxSeconds && s.status === 'running'; t += 1 / 60) { play(s, t); s.update(1 / 60); }
          const won = s.status === 'won';
          const k = starsFor(st, won, s.shieldFraction);
          if (won) { wins++; stars += k; seconds += s.time; coins += rewardFor(st, k, s.time).total; }
          for (const shot of s.shots) used[shot.defenseId] = (used[shot.defenseId] ?? 0) + shot.shots;
          if (s.defenses.some((d) => d.def.kind === 'interceptor' && d.ammoLeft === 0)) ranOut++;
          const report = debrief(s);
          const summary = { won, interceptors: report.interceptors, orders: report.orders, hits: report.hits, reached: report.reached, abilitiesUsed: s.abilityUses, difficulty: 'standard' as const };
          for (const cm of st.commendations ?? []) if (commendationMet(cm, summary)) earned[cm.id]++;
        }
        const per = (n: number, d: number) => (d ? n / d : 0);
        rows.push({
          stageId, player, level, games: runs, wins,
          avgStars: per(stars, wins), avgSeconds: per(seconds, wins), avgCoins: per(coins, wins),
          used: Object.fromEntries(Object.entries(used).map(([k, v]) => [k, v / runs])),
          freeLoad, ranOut: ranOut / runs,
          commendations: Object.fromEntries(Object.entries(earned).map(([k, v]) => [k, v / runs])),
        });
      }
    }
  }
  const defenses = Object.values(c.defenses);
  const secondLaunchers = defenses.reduce((n, d) => n + (d.levels[0].price ?? 0), 0);
  const upgrades = defenses.reduce((n, d) => n + d.levels.slice(1).reduce((m, l) => m + (l.price ?? 0), 0), 0);
  const buildings = Object.values(c.city.buildings).reduce((n, b) => n + b.levels.reduce((m, l) => m + l.price, 0), 0);
  const maxFirstPass = c.world.stages.reduce((n, id) => n + rewardFor(c.stages[id], 3, 0).total, 0);
  const campaign: Record<string, number[]> = {};
  for (const player of Object.keys(PLAYERS)) {
    let total = 0;
    campaign[player] = c.world.stages.map((id) => {
      total += rows.find((r) => r.stageId === id && r.player === player && r.level === levels[0])?.avgCoins ?? 0;
      return Math.round(total);
    });
  }
  return { rows, sinks: { secondLaunchers, upgrades, buildings, total: secondLaunchers + upgrades + buildings }, maxFirstPass, campaign };
}

const short = (id: string) => id.replace(/_aa$/, '').replace(/_/g, ' ');

/** The report as Markdown (written by `npm run economy`). */
export function formatEconomy(r: EconomyReport, c: GameContent): string {
  const out: string[] = [];
  out.push('| Stage | Player | Level | Wins | Avg stars | Avg length | Coins, first win | Interceptors used / free load | Free load ran out | Commendations earned |');
  out.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const x of r.rows) {
    const ammo = Object.keys(x.freeLoad).map((k) => `${short(k)} ${Math.round(x.used[k] ?? 0)} / ${x.freeLoad[k]}`).join(', ');
    out.push(`| ${x.stageId} | ${x.player} | ${x.level} | ${x.wins}/${x.games} | ${x.avgStars.toFixed(2)} | ${Math.round(x.avgSeconds)} s | ${Math.round(x.avgCoins)} | ${ammo} | ${Math.round(x.ranOut * 100)}% | ${Object.entries(x.commendations).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', ')} |`);
  }
  out.push('');
  const commendationTotal = c.world.stages.reduce((n, id) => n + (c.stages[id].commendations ?? []).reduce((m, cm) => m + cm.coins, 0), 0);
  out.push(`**Earnings:** a perfect first pass of all ${c.world.stages.length} stages pays ${r.maxFirstPass} coins; replays pay ${Math.round(c.economy.replayRewardFactor * 100)}%. Commendations pay ${commendationTotal} more, once each (the Expert ones need a person: scripted players play on Standard).`);
  for (const [player, cum] of Object.entries(r.campaign)) {
    out.push(`- ${player}, level 1, coins so far after each stage: ${cum.join(' → ')}`);
  }
  out.push('');
  out.push(`**Everything to buy:** other launchers ${r.sinks.secondLaunchers}, all upgrades to the top level ${r.sinks.upgrades}, all buildings to the top level ${r.sinks.buildings}; total ${r.sinks.total} coins, plus ammo packs (${c.economy.ammoPacks.map((p) => `${short(p.defenseId)} ${p.size} for ${p.price}`).join(', ')}).`);
  return out.join('\n');
}
