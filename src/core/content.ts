// Loads and validates game content. Fetching is injected so tests can read files from disk.

import type {
  AbilityDef, AssistDef, BuildingDef, BuildingEffect, CityDef, DefenseDef, EconomyDef, FireControlDef, GameContent, InterceptorLevel, StageDef, ThreatDef, WorldDef,
} from './types';
import { COMMENDATION_RULES, RULES_WITH_VALUE } from './commendations';

export type JsonFetcher = (path: string) => Promise<unknown>;

/** data/buildings.json as stored on disk (buildings as a list). */
type CityFile = Omit<CityDef, 'buildings'> & { buildings: BuildingDef[] };

const BUILDING_EFFECTS: BuildingEffect[] = ['bonusShield', 'shieldRechargePercent', 'coinBonusPercent', 'ammoPacks', 'radarRange'];

export async function loadContent(fetchJson: JsonFetcher, worldFile = 'data/world1.json'): Promise<GameContent> {
  // Everything is fetched in parallel (one round of requests after the world file):
  // on slow phones, loading the files one by one added seconds to start-up.
  const world = (await fetchJson(worldFile)) as WorldDef;
  const stageIds = [...world.stages, ...(world.devStages ?? [])];
  const [threatList, defenseList, abilityList, economy, assist, fireControl, cityFile, stageList] = (await Promise.all([
    fetchJson('data/threats.json'),
    fetchJson('data/defenses.json'),
    fetchJson('data/abilities.json'),
    fetchJson('data/economy.json'),
    fetchJson('data/assist.json'),
    fetchJson('data/firecontrol.json'),
    fetchJson('data/buildings.json'),
    Promise.all(stageIds.map((id) => fetchJson(`data/stages/${id}.json`))),
  ])) as [ThreatDef[], DefenseDef[], AbilityDef[], EconomyDef, AssistDef, FireControlDef, CityFile, StageDef[]];
  const content: GameContent = {
    economy,
    fireControl,
    city: {
      plots: cityFile.plots,
      caps: cityFile.caps,
      buildings: Object.fromEntries(cityFile.buildings.map((b) => [b.buildingId, b])),
    },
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
    if (d.kind === 'interceptor') {
      for (const l of d.levels as InterceptorLevel[]) {
        if (!(l.accuracy > 0 && l.accuracy <= 1)) errors.push(`Defense "${d.defenseId}" level ${l.level} needs an accuracy in (0, 1]`);
        if (!(Number.isInteger(l.ammo) && l.ammo > 0)) errors.push(`Defense "${d.defenseId}" level ${l.level} needs a positive whole ammo count`);
      }
      if (!((d.launchDelay ?? 0) >= 0)) errors.push(`Defense "${d.defenseId}" has a negative launchDelay`);
    }
  }

  // Fire control: thresholds in order, chances inside 0..1 (section 6A).
  const fc = c.fireControl;
  if (!(fc.marginGreenAbove > fc.marginYellowAbove)) errors.push('Fire control marginGreenAbove must be above marginYellowAbove');
  if (!(fc.hitChanceMin > 0 && fc.hitChanceMin < fc.hitChanceMax && fc.hitChanceMax < 1)) errors.push('Fire control hit chance range must be inside (0, 1)');
  if (!(fc.rangeFactorAtMaxRange > 0 && fc.rangeFactorAtMaxRange <= 1)) errors.push('Fire control rangeFactorAtMaxRange must be in (0, 1]');
  if (!(fc.jammingFactor > 0 && fc.jammingFactor <= 1)) errors.push('Fire control jammingFactor must be in (0, 1]');
  if (!(fc.targetTapRadius > 0)) errors.push('Fire control targetTapRadius must be positive');
  if (!(fc.salvoReloadFactor >= 1)) errors.push('Fire control salvoReloadFactor must be at least 1');
  for (const t of Object.values(c.threats)) {
    if (!((t.maneuver ?? 0) >= 0 && (t.maneuver ?? 0) < 1)) errors.push(`Threat "${t.threatId}" maneuver must be in [0, 1)`);
  }

  // City: plots must be unique, buildings must stay light (each level within its cap).
  const city = c.city;
  const plotIds = city.plots.map((p) => p.plotId);
  if (new Set(plotIds).size !== plotIds.length) errors.push('City plot ids must be unique');
  // Every building type must fit on the plots open from the start; locked plots open with stage wins.
  if (city.plots.filter((p) => !p.unlockAfter).length < Object.keys(city.buildings).length) errors.push('City needs at least one open plot per building type');
  for (const p of city.plots) {
    if (p.unlockAfter && !c.stages[p.unlockAfter]) errors.push(`Plot "${p.plotId}" unlocks after unknown stage "${p.unlockAfter}"`);
  }
  for (const e of BUILDING_EFFECTS) if (!(city.caps[e] >= 0)) errors.push(`City cap for "${e}" is missing`);
  if (city.caps.shieldRechargePercent >= 100) errors.push('City cap shieldRechargePercent must be below 100');
  for (const b of Object.values(city.buildings)) {
    const where = `Building "${b.buildingId}"`;
    if (!BUILDING_EFFECTS.includes(b.effect)) errors.push(`${where} has unknown effect "${b.effect}"`);
    if (!b.levels.length) errors.push(`${where} has no levels`);
    b.levels.forEach((lvl, i) => {
      if (lvl.level !== i + 1) errors.push(`${where} levels must be numbered 1..n in order`);
      if (!Number.isInteger(lvl.price) || lvl.price <= 0) errors.push(`${where} level ${lvl.level} has an invalid price`);
      if (!(lvl.value > 0)) errors.push(`${where} level ${lvl.level} must have a positive value (buildings only help)`);
      if (lvl.value > (city.caps[b.effect] ?? 0)) errors.push(`${where} level ${lvl.level} exceeds the ${b.effect} cap`);
      if (i > 0 && lvl.value < b.levels[i - 1].value) errors.push(`${where} level ${lvl.level} is weaker than the level before`);
    });
  }

  // Arsenal packs: one per launcher type, for interceptor launchers only.
  const packIds = (c.economy.ammoPacks ?? []).map((p) => p.defenseId);
  if (new Set(packIds).size !== packIds.length) errors.push('Ammo packs: one pack per launcher type');
  for (const p of c.economy.ammoPacks ?? []) {
    if (c.defenses[p.defenseId]?.kind !== 'interceptor') errors.push(`Ammo pack for "${p.defenseId}" needs an interceptor launcher`);
    if (!(Number.isInteger(p.size) && p.size > 0)) errors.push(`Ammo pack for "${p.defenseId}" needs a positive whole size`);
    if (!(Number.isInteger(p.price) && p.price > 0)) errors.push(`Ammo pack for "${p.defenseId}" needs a positive whole price`);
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

  // Battle map: the city inside the view, threats appearing beyond it, pads round the city.
  const w = c.world;
  if (!(w.baseRadius > 0 && w.baseRadius < w.viewRadius && w.viewRadius < w.spawnRadius)) {
    errors.push('World radii must grow: baseRadius < viewRadius < spawnRadius');
  }
  const padIds = w.pads.map((p) => p.padId);
  if (new Set(padIds).size !== padIds.length) errors.push('World pad ids must be unique');
  for (const p of w.pads) {
    const r = Math.hypot(p.x, p.y);
    if (!(r > w.baseRadius && r < w.viewRadius)) errors.push(`Pad "${p.padId}" must stand between the base edge and the edge of the view`);
  }
  for (const [id, pad] of Object.entries(w.defaultPads ?? {})) {
    if (!c.defenses[id]) errors.push(`World default pad given for unknown defense "${id}"`);
    if (!padIds.includes(pad)) errors.push(`World default pad for "${id}" is unknown pad "${pad}"`);
  }
  if (new Set(Object.values(w.defaultPads ?? {})).size !== Object.keys(w.defaultPads ?? {}).length) errors.push('World default pads must all differ');
  for (const [id, lane] of Object.entries(w.lanes)) {
    if (!(lane.angle >= 0 && lane.angle < 360 && lane.spread >= 0 && lane.spread < 180)) errors.push(`Lane "${id}" needs 0 <= angle < 360 and 0 <= spread < 180`);
  }

  for (const d of Object.values(c.defenses)) {
    if (!d.levels.length) errors.push(`Defense "${d.defenseId}" has no levels`);
    if (d.arcDegrees != null && !(d.arcDegrees > 0 && d.arcDegrees <= 360)) errors.push(`Defense "${d.defenseId}" arcDegrees must be in (0, 360]`);
    if (d.minRange != null && !(d.minRange >= 0)) errors.push(`Defense "${d.defenseId}" minRange must not be negative`);
    d.levels.forEach((lvl, i) => {
      if (lvl.level !== i + 1) errors.push(`Defense "${d.defenseId}" levels must be numbered 1..n in order`);
    });
  }

  for (const s of Object.values(c.stages)) {
    const where = `Stage "${s.stageId}"`;
    if (s.detectRadius != null && !(s.detectRadius > c.world.baseRadius + 150 && s.detectRadius <= c.world.spawnRadius)) {
      errors.push(`${where} detectRadius must leave time to react (above the city edge + 150) and not exceed the spawn radius`);
    }
    if (s.dusk != null && !(s.dusk >= 0 && s.dusk <= 1)) errors.push(`${where} dusk must be between 0 and 1`);
    const commendationIds = new Set<string>();
    for (const cm of s.commendations ?? []) {
      if (!cm.id || commendationIds.has(cm.id)) errors.push(`${where} commendation ids must be unique and non-empty`);
      commendationIds.add(cm.id);
      if (!COMMENDATION_RULES.includes(cm.rule)) errors.push(`${where} commendation "${cm.id}" has unknown rule "${cm.rule}"`);
      if (RULES_WITH_VALUE.includes(cm.rule) && !(typeof cm.value === 'number' && cm.value > 0)) errors.push(`${where} commendation "${cm.id}" needs a positive value`);
      if (!Number.isInteger(cm.coins) || cm.coins <= 0) errors.push(`${where} commendation "${cm.id}" needs a whole, positive coin reward`);
      if (cm.rule === 'noAbility' && !s.abilities?.length) errors.push(`${where} commendation "${cm.id}" asks for no abilities, but the stage has none`);
    }
    if (!s.waves.length) errors.push(`${where} has no waves`);
    if (!s.loadout.length) errors.push(`${where} has an empty loadout`);
    for (const l of s.loadout) {
      if (!c.defenses[l.defenseId]) errors.push(`${where} uses unknown defense "${l.defenseId}"`);
      if (!padIds.includes(l.pad)) errors.push(`${where} puts "${l.defenseId}" on unknown pad "${l.pad}"`);
    }
    if (new Set(s.loadout.map((l) => l.pad)).size !== s.loadout.length) errors.push(`${where} puts two defences on one pad`);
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
