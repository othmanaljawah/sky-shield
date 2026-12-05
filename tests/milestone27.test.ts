// Safe saves (0.27.0): old formats are upgraded, unusable saves are kept aside and the last good
// copy is used instead of silently starting over, and phones save to private files.

import { describe, expect, it } from 'vitest';
import { migrateProfile } from '../src/core/saveMigration';
import { newProfile, Profile, PROFILE_VERSION } from '../src/core/Profile';
import { LocalSaveService } from '../src/services/LocalSaveService';
import { NativeSaveService, type SaveFiles } from '../src/services/NativeSaveService';
import { UnreadableSaveError } from '../src/services/interfaces';

/** A minimal localStorage for tests. */
class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
}

class MemoryFiles implements SaveFiles {
  files = new Map<string, string>();
  renameFails = false;
  writes: string[] = [];
  async read(p: string) { return this.files.get(p) ?? null; }
  async write(p: string, t: string) { this.writes.push(p); this.files.set(p, t); }
  async rename(from: string, to: string) {
    if (this.renameFails) throw new Error('exists');
    this.files.set(to, this.files.get(from)!); this.files.delete(from);
  }
  async remove(p: string) { this.files.delete(p); }
}

const STARTER = { starterDefenses: { long_range_aa: 1 }, startingCoins: 0 };

/** A save with progress: 2 stages won and 250 coins. */
async function savedProgress(storage: MemoryStorage) {
  const save = new LocalSaveService('bdp.', storage);
  const p = await Profile.load(save, 'ar', STARTER);
  p.recordResult('w1_s1', true, 3);
  p.recordResult('w1_s2', true, 2);
  p.wallet.credit(250, 'test');
  await p.persist();
  return save;
}

describe('save format upgrades', () => {
  it('accepts the current version and treats a missing version as 1', () => {
    const v1 = newProfile('en');
    expect(migrateProfile(v1, PROFILE_VERSION)).toMatchObject({ ok: true, fromVersion: 1 });
    const { version: _v, ...old } = v1;
    expect(migrateProfile(old, PROFILE_VERSION)).toMatchObject({ ok: true, fromVersion: 1 });
  });

  it('runs every step in order from an old version, and refuses gaps and newer saves', () => {
    const steps = {
      1: (d: Record<string, unknown>) => ({ ...d, trail: ['1→2'] }),
      2: (d: Record<string, unknown>) => ({ ...d, trail: [...(d.trail as string[]), '2→3'] }),
    };
    const r = migrateProfile(newProfile('en'), 3, steps);
    expect(r.ok && r.data).toMatchObject({ version: 3, trail: ['1→2', '2→3'] });
    expect(migrateProfile(newProfile('en'), 3, { 1: steps[1] })).toEqual({ ok: false, problem: 'no_migration' });
    expect(migrateProfile({ ...newProfile('en'), version: 9 }, 3, steps)).toEqual({ ok: false, problem: 'newer_version' });
  });

  it('refuses things that are not a profile', () => {
    for (const bad of [42, 'x', [], { version: 1 }, { version: 1, stages: {}, ownedDefenses: {}, walletEvents: 'no' }, { version: 0.5 }]) {
      expect(migrateProfile(bad, PROFILE_VERSION).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(migrateProfile(null, PROFILE_VERSION)).toEqual({ ok: false, problem: 'missing' });
  });
});

describe('loading a profile', () => {
  it('a first launch starts fresh with no problem reported; the backup starts at the next launch', async () => {
    const storage = new MemoryStorage();
    const save = new LocalSaveService('bdp.', storage);
    const p = await Profile.load(save, 'ar', STARTER);
    expect(p.loadReport).toEqual({ source: 'new' });
    expect(storage.getItem('bdp.profile.backup')).toBeNull();
    await p.persist();
    await Profile.load(save, 'ar', STARTER);
    expect(storage.getItem('bdp.profile.backup')).not.toBeNull();
  });

  it('a good save loads as it is and refreshes the backup', async () => {
    const storage = new MemoryStorage();
    const save = await savedProgress(storage);
    const p = await Profile.load(save, 'en', STARTER);
    expect(p.loadReport.source).toBe('main');
    expect(p.wallet.balance).toBe(250);
    expect(p.settings.language).toBe('ar');
    expect(JSON.parse(storage.getItem('bdp.profile.backup')!).stages.w1_s2.wins).toBe(1);
  });

  it('a tampered wallet is kept aside and the last good copy is used, not a fresh start', async () => {
    const storage = new MemoryStorage();
    const save = await savedProgress(storage);
    await Profile.load(save, 'en', STARTER); // writes the backup
    const bad = JSON.parse(storage.getItem('bdp.profile')!);
    bad.walletEvents[0].amount = 99999;
    storage.setItem('bdp.profile', JSON.stringify(bad));
    const p = await Profile.load(save, 'en', STARTER);
    expect(p.loadReport).toEqual({ source: 'backup', problem: 'wallet_rejected' });
    expect(p.wallet.balance).toBe(250);
    expect(p.stage('w1_s1').bestStars).toBe(3);
    expect(JSON.parse(storage.getItem('bdp.profile.rejected')!).walletEvents[0].amount).toBe(99999);
    // The main save is repaired from the backup.
    expect((await Profile.load(save, 'en', STARTER)).loadReport.source).toBe('main');
  });

  it('a save from a newer app is never overwritten, even with no backup', async () => {
    const storage = new MemoryStorage();
    const future = { ...newProfile('en'), version: PROFILE_VERSION + 1, stages: { w1_s1: { bestStars: 3, wins: 4, losses: 0, lossStreak: 0 } } };
    storage.setItem('bdp.profile', JSON.stringify(future));
    const p = await Profile.load(new LocalSaveService('bdp.', storage), 'en', STARTER);
    expect(p.loadReport).toEqual({ source: 'new', problem: 'newer_version' });
    await p.persist();
    expect(JSON.parse(storage.getItem('bdp.profile.rejected')!).stages.w1_s1.wins).toBe(4);
  });

  it('a save that is not valid JSON is kept as text and the backup is used', async () => {
    const storage = new MemoryStorage();
    const save = await savedProgress(storage);
    await Profile.load(save, 'en', STARTER);
    storage.setItem('bdp.profile', '{"version":1,"stages":{"w1_s1"');
    const p = await Profile.load(save, 'en', STARTER);
    expect(p.loadReport).toEqual({ source: 'backup', problem: 'unreadable' });
    expect(p.wallet.balance).toBe(250);
    expect(storage.getItem('bdp.profile.unreadable')).toBe('{"version":1,"stages":{"w1_s1"');
  });

  it('reset removes the profile, its backup and kept copies', async () => {
    const storage = new MemoryStorage();
    const save = await savedProgress(storage);
    await Profile.load(save, 'en', STARTER);
    storage.setItem('bdp.profile.rejected', '{}');
    await Profile.erase(save);
    for (const k of ['bdp.profile', 'bdp.profile.backup', 'bdp.profile.rejected']) expect(storage.getItem(k), k).toBeNull();
    expect((await Profile.load(save, 'en', STARTER)).loadReport).toEqual({ source: 'new' });
  });
});

describe('saving to files on phones', () => {
  it('copies an old localStorage save once, then reads the file', async () => {
    const legacy = new MemoryStorage();
    await savedProgress(legacy);
    const files = new MemoryFiles();
    const save = new NativeSaveService(files, legacy);
    const p = await Profile.load(save, 'en', STARTER);
    expect(p.loadReport.source).toBe('main');
    expect(p.wallet.balance).toBe(250);
    expect(files.files.has('saves/profile.json')).toBe(true);
    // Later changes go to the file; the old entry is left as a spare copy.
    p.wallet.credit(50, 'test');
    await p.persist();
    expect(JSON.parse(legacy.getItem('bdp.profile')!).walletEvents).toHaveLength(1);
    expect((await Profile.load(save, 'en', STARTER)).wallet.balance).toBe(300);
  });

  it('writes through a temporary file, and falls back when rename is refused', async () => {
    const files = new MemoryFiles();
    const save = new NativeSaveService(files, null);
    await save.save('profile', { a: 1 });
    expect(files.writes).toEqual(['saves/profile.tmp']);
    expect(files.files.has('saves/profile.tmp')).toBe(false);
    files.renameFails = true;
    await save.save('profile', { a: 2 });
    expect(await save.load('profile')).toEqual({ a: 2 });
    expect(files.files.has('saves/profile.tmp')).toBe(false);
  });

  it('keeps an unreadable file, and reset also clears the old localStorage copy', async () => {
    const legacy = new MemoryStorage();
    legacy.setItem('bdp.profile', '{"old":true}');
    const files = new MemoryFiles();
    files.files.set('saves/profile.json', 'not json');
    const save = new NativeSaveService(files, legacy);
    await expect(save.load('profile')).rejects.toBeInstanceOf(UnreadableSaveError);
    expect(files.files.get('saves/profile.unreadable.json')).toBe('not json');
    await save.remove('profile');
    expect(legacy.getItem('bdp.profile')).toBeNull();
    expect(await save.load('profile')).toBeNull();
  });
});

describe('unreadable saves', () => {
  it('with no usable backup, a new profile starts and the unreadable text is still kept', async () => {
    const storage = new MemoryStorage();
    storage.setItem('bdp.profile', 'garbage');
    const save = new LocalSaveService('bdp.', storage);
    const p = await Profile.load(save, 'en', STARTER);
    expect(p.loadReport).toEqual({ source: 'new', problem: 'unreadable' });
    await p.persist();
    expect(storage.getItem('bdp.profile.unreadable')).toBe('garbage');
  });
});
