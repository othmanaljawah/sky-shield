import { describe, expect, it } from 'vitest';
import { InsufficientFundsError, Wallet } from '../src/core/Wallet';

let n = 0;
const ids = () => `e${++n}`;
const fixedNow = () => new Date('2026-11-07T10:00:00Z');

describe('Wallet', () => {
  it('records every change as an event with the balance after', () => {
    const w = new Wallet([], fixedNow, ids);
    w.credit(130, 'stage_win:w1_s1');
    const e = w.debit(100, 'defense_bought:short_range_aa');
    expect(w.balance).toBe(30);
    expect(e).toMatchObject({ type: 'debit', amount: 100, balanceAfter: 30, source: 'defense_bought:short_range_aa' });
    expect(w.log).toHaveLength(2);
    expect(w.log[0].time).toBe('2026-11-07T10:00:00.000Z');
  });

  it('refuses to go negative', () => {
    const w = new Wallet([], fixedNow, ids);
    w.credit(50, 'test');
    expect(() => w.debit(60, 'test')).toThrow(InsufficientFundsError);
    expect(w.balance).toBe(50);
  });

  it('rejects invalid amounts', () => {
    const w = new Wallet([], fixedNow, ids);
    expect(() => w.credit(0, 'x')).toThrow();
    expect(() => w.credit(-5, 'x')).toThrow();
    expect(() => w.credit(1.5, 'x')).toThrow();
  });

  it('restores from a saved log and rejects a tampered one', () => {
    const w = new Wallet([], fixedNow, ids);
    w.credit(100, 'a');
    w.debit(40, 'b');
    expect(new Wallet([...w.log]).balance).toBe(60);

    const tampered = w.log.map((e) => ({ ...e }));
    tampered[1].balanceAfter = 9999;
    expect(() => new Wallet(tampered)).toThrow(/mismatch/);

    const duplicated = [w.log[0], w.log[0]];
    expect(() => new Wallet(duplicated)).toThrow(/Duplicate/);
  });
});
