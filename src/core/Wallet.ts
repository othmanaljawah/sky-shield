// Coin wallet built on an append-only event log.
// The balance is always derived from the log, never stored on its own, so the
// same structure can later move to a server-authoritative wallet unchanged.

export type WalletEventType = 'credit' | 'debit';

export interface WalletEvent {
  id: string;
  type: WalletEventType;
  /** Always positive; the type says which direction. */
  amount: number;
  balanceAfter: number;
  /** Why the coins moved, e.g. "stage_win:w1_s1" or "defense_upgrade:short_range_aa:2". */
  source: string;
  /** ISO 8601 timestamp. */
  time: string;
}

export class InsufficientFundsError extends Error {
  constructor(public readonly needed: number, public readonly balance: number) {
    super(`Not enough coins: need ${needed}, have ${balance}`);
  }
}

export class Wallet {
  private readonly events: WalletEvent[];

  constructor(
    events: WalletEvent[] = [],
    private readonly now: () => Date = () => new Date(),
    private readonly newId: () => string = defaultId,
  ) {
    this.events = [...events];
    Wallet.verify(this.events);
  }

  get balance(): number {
    return this.events.length ? this.events[this.events.length - 1].balanceAfter : 0;
  }

  get log(): readonly WalletEvent[] {
    return this.events;
  }

  credit(amount: number, source: string): WalletEvent {
    assertAmount(amount);
    return this.append('credit', amount, this.balance + amount, source);
  }

  debit(amount: number, source: string): WalletEvent {
    assertAmount(amount);
    if (amount > this.balance) throw new InsufficientFundsError(amount, this.balance);
    return this.append('debit', amount, this.balance - amount, source);
  }

  canAfford(amount: number): boolean {
    return amount <= this.balance;
  }

  private append(type: WalletEventType, amount: number, balanceAfter: number, source: string): WalletEvent {
    const event: WalletEvent = { id: this.newId(), type, amount, balanceAfter, source, time: this.now().toISOString() };
    this.events.push(event);
    return event;
  }

  /** Replays the log and throws if any balanceAfter does not match (tampering or corruption). */
  static verify(events: readonly WalletEvent[]): void {
    let balance = 0;
    const ids = new Set<string>();
    for (const e of events) {
      if (ids.has(e.id)) throw new Error(`Duplicate wallet event id ${e.id}`);
      ids.add(e.id);
      balance += e.type === 'credit' ? e.amount : -e.amount;
      if (balance < 0 || balance !== e.balanceAfter) {
        throw new Error(`Wallet log mismatch at event ${e.id}`);
      }
    }
  }
}

function assertAmount(amount: number): void {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error(`Invalid coin amount: ${amount}`);
}

function defaultId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
