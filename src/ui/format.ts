// Number formats shared by the HUD, result screen and replay, so the same value always reads the same.

/** Seconds with one decimal; `signed` adds "+" to positive values (margins). "–" when unknown. */
export function seconds(s: number, signed = false): string {
  if (!Number.isFinite(s)) return '–';
  return `${signed && s > 0 ? '+' : ''}${(Math.round(s * 10) / 10).toFixed(1)}`;
}
