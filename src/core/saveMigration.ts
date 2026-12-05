// Upgrades saved profiles from older formats instead of discarding them (0.27.0).
// Pure: no storage access, so every step is unit-tested with old save fixtures.

/** One step: turns a profile saved as version n into version n + 1. */
export type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

/**
 * Steps by the version they start from. Add one whenever PROFILE_VERSION goes up, and never
 * remove old ones: a player may skip many updates.
 */
export const MIGRATIONS: Record<number, Migration> = {};

export type SaveProblem = 'missing' | 'unreadable' | 'not_a_profile' | 'newer_version' | 'no_migration' | 'wallet_rejected';

export type MigrationResult =
  | { ok: true; data: Record<string, unknown>; fromVersion: number }
  | { ok: false; problem: SaveProblem };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Checks a saved profile's shape and brings it up to `current`. A save from a newer build (the
 * player went back to an older app) is refused, not rewritten, so it survives a later update.
 */
export function migrateProfile(raw: unknown, current: number, migrations: Record<number, Migration> = MIGRATIONS): MigrationResult {
  if (raw == null) return { ok: false, problem: 'missing' };
  if (!isObject(raw)) return { ok: false, problem: 'not_a_profile' };
  // The first builds always wrote version 1; a missing version is treated as 1.
  const fromVersion = raw.version === undefined ? 1 : raw.version;
  if (typeof fromVersion !== 'number' || !Number.isInteger(fromVersion) || fromVersion < 1) return { ok: false, problem: 'not_a_profile' };
  if (fromVersion > current) return { ok: false, problem: 'newer_version' };
  let data: Record<string, unknown> = { ...raw, version: fromVersion };
  for (let v = fromVersion; v < current; v++) {
    const step = migrations[v];
    if (!step) return { ok: false, problem: 'no_migration' };
    data = { ...step(data), version: v + 1 };
  }
  if (!isObject(data.stages) || !isObject(data.ownedDefenses) || !Array.isArray(data.walletEvents)) return { ok: false, problem: 'not_a_profile' };
  if (!isObject(data.settings)) data.settings = {};
  return { ok: true, data, fromVersion };
}
