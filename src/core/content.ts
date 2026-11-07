// Loads and validates game content. Fetching is injected so tests can read files from disk.

import type { AbilityDef, AssistDef, DefenseDef, EconomyDef, GameContent, StageDef, ThreatDef, WorldDef } from './types';

export type JsonFetcher = (path: string) => Promise<unknown>;

export async function loadContent(fetchJson: JsonFetcher, worldFile = 'data/world1.json'): Promise<GameContent> {
  // Everything is fetched in parallel (one round of requests after the world file):
  // on slow phones, loading the files one by one added seconds to start-up.
  const world = (await fetchJson(worldFile)) as WorldDef;
  const stageIds = [...world.stages, ...(world.devStages ?? [])];
  const [threatList, defenseList, abilityList, economy, assist, stageList] = (await Promise.all([
    fetchJson('data/threats.json'),
    fetchJson('data/defenses.json'),
    fetchJson('data/abilities.json'),
    fetchJson('data/economy.json'),
    fetchJson('data/assist.json'),
    Promise.all(stageIds.map((id) => fetchJson(`data/stages/${id}.json`))),
  ])) as [ThreatDef[], DefenseDef[], AbilityDef[], EconomyDef, AssistDef, StageDef[]];
  const content: GameContent = {
    economy,
    assist,
    world,
    threats: Object.fromEntries(threatList.map((t) => [t.threatId, t])),
    defenses: Object.fromEntries(defenseList.map((d) => [d.defenseId, d])),
    abilities: Object.fromEntries(abilityList.map((a) => [a.abilityId, a])),
    stages: Object.fromEntries(stageList.map((s) => [s.stageId, s])),
  };
  const errors = validateContent(content);
  if (errors.length) throw new Error(`Invalid game content:\n- ${errors.join('\n- ')}`);
  return content;
}

/** Returns a list of human-readable problems; empty means the content is usable. */
export function validateContent(c: GameContent): string[] {
  const errors: string[] = [];
  for (const id of [...c.world.stages, ...(c.world.devStages ?? [])]) {
    if (!c.stages[id]) errors.push(`World lists missing stage "${id}"`);
  }

  const as = c.assist;
  if (!(as.blastScale >= 1 && as.tapRadiusScale >= 1)) errors.push('Assist blastScale and tapRadiusScale must be at least 1 (assist must only help)');
  if (!(as.threatSpeedScale > 0 && as.threatSpeedScale <= 1)) errors.push('Assist threatSpeedScale must be in (0, 1]');

  const eco = c.economy;
  if (!(eco.replayRewardFactor >= 0 && eco.replayRewardFactor <= 1)) errors.push('Economy replayRewardFactor must be between 0 and 1');
  for (const [id, lvl] of Object.entries(eco.starterDefenses)) {
    if (!c.defenses[id]) errors.push(`Economy starter defense "${id}" is unknown`);
    if (!(lvl >= 1 && lvl <= eco.maxLevel)) errors.push(`Economy starter defense "${id}" has invalid level ${lvl}`);
  }
  for (const d of Object.values(c.defenses)) {
    if (d.levels.length !== eco.maxLevel) errors.push(`Defense "${d.defenseId}" must have ${eco.maxLevel} levels`);
    if (d.levels.some((l) => !Number.isInteger(l.price) || l.price < 0)) errors.push(`Defense "${d.defenseId}" has an invalid price`);
  }

  for (const a of Object.values(c.abilities)) {
    if (!(a.durationSeconds > 0 && a.cooldownSeconds > 0 && a.threatTimeScale > 0)) {
      errors.push(`Ability "${a.abilityId}" has non-positive stats`);
    }
  }

  for (const t of Object.values(c.threats)) {
    if (!(t.hp > 0 && t.speed > 0 && t.damage >= 0 && t.radius > 0)) errors.push(`Threat "${t.threatId}" has non-positive stats`);
    if (t.launches) {
      if (!c.threats[t.launches.threat]) errors.push(`Threat "${t.threatId}" launches unknown threat "${t.launches.threat}"`);
      else if (c.threats[t.launches.threat].launches) errors.push(`Threat "${t.threatId}" launches a threat that also launches (loop)`);
      if (!(t.launches.everySeconds > 0 && t.launches.count > 0)) errors.push(`Threat "${t.threatId}" has invalid launches`);
    }
  }

  for (const d of Object.values(c.defenses)) {
    if (!d.levels.length) errors.push(`Defense "${d.defenseId}" has no levels`);
    d.levels.forEach((lvl, i) => {
      if (lvl.level !== i + 1) errors.push(`Defense "${d.defenseId}" levels must be numbered 1..n in order`);
    });
  }

  for (const s of Object.values(c.stages)) {
    const where = `Stage "${s.stageId}"`;
    if (!s.waves.length) errors.push(`${where} has no waves`);
    if (!s.loadout.length) errors.push(`${where} has an empty loadout`);
    for (const l of s.loadout) if (!c.defenses[l.defenseId]) errors.push(`${where} uses unknown defense "${l.defenseId}"`);
    for (const a of s.abilities ?? []) if (!c.abilities[a]) errors.push(`${where} uses unknown ability "${a}"`);
    s.waves.forEach((w, wi) =>
      w.spawns.forEach((sp) => {
        if (!c.threats[sp.threat]) errors.push(`${where} wave ${wi + 1} uses unknown threat "${sp.threat}"`);
        if (!c.world.lanes[sp.lane]) errors.push(`${where} wave ${wi + 1} uses unknown lane "${sp.lane}"`);
        if (!(sp.count > 0)) errors.push(`${where} wave ${wi + 1} has a spawn with count <= 0`);
      }),
    );
    for (const rule of Object.values(s.starThresholds)) {
      if (rule !== 'win' && !/^baseShieldAbove\d+$/.test(rule)) errors.push(`${where} has unknown star rule "${rule}"`);
    }
  }
  return errors;
}
