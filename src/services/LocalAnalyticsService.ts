import type { AnalyticsEvent, AnalyticsEventName, IAnalyticsService } from './interfaces';

const STORAGE_KEY = 'bdp.analytics';
const PLAYER_KEY = 'bdp.playerId';
const MAX_EVENTS = 5000;

function isEvent(e: unknown): e is AnalyticsEvent {
  const v = e as AnalyticsEvent | null;
  return typeof v === 'object' && v !== null && typeof v.name === 'string' && typeof v.time === 'string'
    && typeof v.data === 'object' && v.data !== null;
}

/**
 * Stores analytics events locally so testers can export them; nothing is sent anywhere.
 * Each install gets a random, anonymous player id (no personal data) so exports from
 * many testers can be merged without mixing players up.
 */
export class LocalAnalyticsService implements IAnalyticsService {
  private events: AnalyticsEvent[];
  private readonly sessionId = Math.random().toString(36).slice(2, 10);
  readonly playerId: string;

  constructor(private readonly storage: Storage = localStorage, private readonly appVersion = 'dev') {
    try {
      const stored: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]');
      // A damaged or edited store must not stop the game from starting.
      this.events = Array.isArray(stored) ? stored.filter(isEvent) : [];
    } catch {
      this.events = [];
    }
    let id = storage.getItem(PLAYER_KEY);
    if (!id) {
      id = `p-${Math.random().toString(36).slice(2, 10)}`;
      storage.setItem(PLAYER_KEY, id);
    }
    this.playerId = id;
  }

  log(name: AnalyticsEventName, data: Record<string, string | number | boolean> = {}): void {
    this.events.push({ name, time: new Date().toISOString(), sessionId: this.sessionId, data });
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    this.persist();
  }

  getEvents(): readonly AnalyticsEvent[] {
    return this.events;
  }

  exportJson(): string {
    return JSON.stringify({
      format: 'sky-shield-playtest-v1',
      exportedAt: new Date().toISOString(),
      appVersion: this.appVersion,
      playerId: this.playerId,
      eventCount: this.events.length,
      events: this.events,
    }, null, 2);
  }

  clear(): void {
    this.events = [];
    this.persist();
  }

  reset(): void {
    this.clear();
    this.storage.removeItem(PLAYER_KEY);
  }

  private persist(): void {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.events));
    } catch (err) {
      console.warn('Could not save analytics', err);
    }
  }
}
