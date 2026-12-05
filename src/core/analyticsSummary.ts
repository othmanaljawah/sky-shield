// Turns raw analytics events into the numbers the playtest needs:
// win rate and time per stage, drop-off in stages 1-3, and which defences and
// abilities are used. Works for one player's export or many merged together.
//
// Deliberately self-contained (no imports) so `npm run summarize` can run it
// directly in Node to combine the 30 testers' export files.

export interface SummaryEvent {
  name: string;
  time: string;
  sessionId?: string;
  data: Record<string, string | number | boolean>;
}

export interface PlayerExport {
  playerId: string;
  events: SummaryEvent[];
}

export interface StageSummary {
  stageId: string;
  /** Players who started this stage at least once. */
  players: number;
  starts: number;
  wins: number;
  fails: number;
  quits: number;
  /** wins / (wins + fails); quits are not counted as losses. */
  winRate: number | null;
  avgWinSeconds: number | null;
  avgShieldOnWin: number | null;
  /** Players who started but never won this stage. */
  stuckPlayers: number;
  assistedStarts: number;
}

export interface PlaytestSummary {
  players: number;
  stages: StageSummary[];
  /** Share of all players who never won stage N (N = 1..3): the early drop-off the spec asks about. */
  dropOff: { stageId: string; neverWon: number; share: number }[];
  /** Total shots / activations per defence or ability across all finished stages. */
  usage: Record<string, number>;
  purchases: { bought: Record<string, number>; upgraded: Record<string, number> };
  /** Build mode: how many players built each building, upgrades, and the coins homes added. */
  city: { builtBy: Record<string, number>; upgrades: Record<string, number>; bonusCoins: number; playersWhoBuilt: number };
  /** Portrait vs landscape (from 0.11.0): the playtest decides which layout to keep. Older events count as landscape. */
  byOrientation: Record<string, { players: number; starts: number; wins: number; fails: number; quits: number; winRate: number | null }>;
  tutorialSteps: Record<string, number>;
  /** Fire control (0.22.0): why shots failed, summed over all finished stages, and loss replays opened. */
  fireControl: { failReasons: Record<string, number>; replaysWatched: number; playersWhoWatched: number };
}

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function summarize(exports: PlayerExport[], stageOrder: string[]): PlaytestSummary {
  const stageIds = [...new Set([...stageOrder, ...exports.flatMap((p) => p.events.map((e) => String(e.data.stageId ?? '')).filter(Boolean))])];
  const usage: Record<string, number> = {};
  const bought: Record<string, number> = {};
  const upgraded: Record<string, number> = {};
  const tutorialSteps: Record<string, number> = {};
  const builtBy: Record<string, number> = {};
  const cityUpgrades: Record<string, number> = {};
  let bonusCoins = 0;
  let playersWhoBuilt = 0;

  const stages = stageIds.map((stageId): StageSummary => {
    let starts = 0, wins = 0, fails = 0, quits = 0, assistedStarts = 0, stuck = 0, players = 0;
    const winTimes: number[] = [];
    const winShields: number[] = [];
    for (const p of exports) {
      const ev = p.events.filter((e) => e.data.stageId === stageId);
      if (!ev.some((e) => e.name === 'stage_start')) continue;
      players++;
      let won = false;
      for (const e of ev) {
        if (e.name === 'stage_start') { starts++; if (e.data.assisted === true) assistedStarts++; }
        if (e.name === 'stage_win') { wins++; won = true; winTimes.push(Number(e.data.timeSeconds)); winShields.push(Number(e.data.shieldRemaining)); }
        if (e.name === 'stage_fail') fails++;
        if (e.name === 'quit_during_stage') quits++;
      }
      if (!won) stuck++;
    }
    const finished = wins + fails;
    const t = avg(winTimes);
    const s = avg(winShields);
    return {
      stageId, players, starts, wins, fails, quits,
      winRate: finished ? round(wins / finished, 2) : null,
      avgWinSeconds: t == null ? null : round(t),
      avgShieldOnWin: s == null ? null : round(s),
      stuckPlayers: stuck,
      assistedStarts,
    };
  }).filter((s) => s.players > 0 || stageOrder.includes(s.stageId));

  const failReasons: Record<string, number> = {};
  let replaysWatched = 0;
  let playersWhoWatched = 0;
  for (const p of exports) {
    if (p.events.some((e) => e.name === 'building_built')) playersWhoBuilt++;
    if (p.events.some((e) => e.name === 'replay_watched')) playersWhoWatched++;
    for (const e of p.events) {
      const b = String(e.data.buildingId ?? '');
      if (e.name === 'building_built') builtBy[b] = (builtBy[b] ?? 0) + 1;
      if (e.name === 'building_upgraded') cityUpgrades[b] = (cityUpgrades[b] ?? 0) + 1;
      if (e.name === 'stage_win') bonusCoins += Number(e.data.cityBonusCoins ?? 0);
      if (e.name === 'stage_win' || e.name === 'stage_fail') {
        for (const [k, v] of Object.entries(e.data)) {
          if (k.startsWith('used_')) usage[k.slice(5)] = (usage[k.slice(5)] ?? 0) + Number(v);
          if (k.startsWith('fail_')) failReasons[k.slice(5)] = (failReasons[k.slice(5)] ?? 0) + Number(v);
        }
      }
      if (e.name === 'replay_watched') replaysWatched++;
      const id = String(e.data.defenseId ?? '');
      if (e.name === 'defense_bought') bought[id] = (bought[id] ?? 0) + 1;
      if (e.name === 'defense_upgraded') upgraded[id] = (upgraded[id] ?? 0) + 1;
      if (e.name === 'tutorial_step_completed') {
        const step = String(e.data.step ?? '');
        tutorialSteps[step] = (tutorialSteps[step] ?? 0) + 1;
      }
    }
  }

  const players = exports.length;
  const dropOff = stageOrder.slice(0, 3).map((stageId) => {
    const neverWon = exports.filter((p) => !p.events.some((e) => e.name === 'stage_win' && e.data.stageId === stageId)).length;
    return { stageId, neverWon, share: players ? round(neverWon / players, 2) : 0 };
  });

  const byOrientation: PlaytestSummary['byOrientation'] = {};
  for (const p of exports) {
    const seen = new Set<string>();
    for (const e of p.events) {
      if (!['stage_start', 'stage_win', 'stage_fail', 'quit_during_stage'].includes(e.name)) continue;
      const o = String(e.data.orientation ?? 'landscape');
      const s = (byOrientation[o] ??= { players: 0, starts: 0, wins: 0, fails: 0, quits: 0, winRate: null });
      if (!seen.has(o)) { seen.add(o); s.players++; }
      if (e.name === 'stage_start') s.starts++;
      if (e.name === 'stage_win') s.wins++;
      if (e.name === 'stage_fail') s.fails++;
      if (e.name === 'quit_during_stage') s.quits++;
    }
  }
  for (const s of Object.values(byOrientation)) s.winRate = s.wins + s.fails ? round(s.wins / (s.wins + s.fails), 2) : null;

  return {
    players, stages, dropOff, usage, purchases: { bought, upgraded }, tutorialSteps,
    city: { builtBy, upgrades: cityUpgrades, bonusCoins, playersWhoBuilt },
    byOrientation,
    fireControl: { failReasons, replaysWatched, playersWhoWatched },
  };
}

/** One CSV row per stage, for spreadsheets. */
export function stagesCsv(summary: PlaytestSummary): string {
  const head = ['stageId', 'players', 'starts', 'wins', 'fails', 'quits', 'winRate', 'avgWinSeconds', 'avgShieldOnWin', 'stuckPlayers', 'assistedStarts'];
  const rows = summary.stages.map((s) => head.map((h) => String((s as unknown as Record<string, unknown>)[h] ?? '')).join(','));
  return [head.join(','), ...rows].join('\n');
}
