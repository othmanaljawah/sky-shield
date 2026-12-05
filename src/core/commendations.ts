// Commendations (0.29.0): optional goals per stage, each paid once. They give a won stage a
// reason to be played again (fewer interceptors, nothing reaching the city, no slow time, Expert)
// instead of grinding coins at the replay rate. Pure: evaluated from what the battle recorded.

import type { Difficulty } from './Profile';
import type { CommendationDef, CommendationRule } from './types';

export const COMMENDATION_RULES: CommendationRule[] = ['maxInterceptors', 'untouched', 'noAbility', 'expert', 'accuracy'];

/** Rules that need a number (`value` in the stage data). */
export const RULES_WITH_VALUE: CommendationRule[] = ['maxInterceptors', 'accuracy'];

/** What a finished battle did, for judging commendations. */
export interface BattleSummary {
  won: boolean;
  /** Interceptors launched (a salvo counts 2). */
  interceptors: number;
  /** Orders to fire, and orders that hit. */
  orders: number;
  hits: number;
  /** Threats that reached the city (absorbed by the shield or not). */
  reached: number;
  /** Special abilities used (slow time). */
  abilitiesUsed: number;
  difficulty: Difficulty;
}

/** Fewest orders for an accuracy commendation to count (a single lucky shot is not accuracy). */
export const ACCURACY_MIN_ORDERS = 5;

/** Whether a battle meets a commendation. Only a win earns one. */
export function commendationMet(def: CommendationDef, s: BattleSummary): boolean {
  if (!s.won) return false;
  switch (def.rule) {
    case 'maxInterceptors':
      return s.interceptors <= (def.value ?? 0);
    case 'untouched':
      return s.reached === 0;
    case 'noAbility':
      return s.abilitiesUsed === 0;
    case 'expert':
      return s.difficulty === 'expert';
    case 'accuracy':
      return s.orders >= ACCURACY_MIN_ORDERS && (s.hits / s.orders) * 100 >= (def.value ?? 100);
  }
}

/** The key a commendation is saved under. */
export const commendationKey = (stageId: string, id: string): string => `${stageId}:${id}`;

/** Commendations this battle earns for the first time (to pay and to show as new). */
export function newlyEarned(stageId: string, defs: CommendationDef[] | undefined, s: BattleSummary, has: (key: string) => boolean): CommendationDef[] {
  return (defs ?? []).filter((d) => !has(commendationKey(stageId, d.id)) && commendationMet(d, s));
}
