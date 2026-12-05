// `npm run economy`: writes economy-report.md (economySim.ts). Runs through Vitest so it shares
// the tests' module setup. ECONOMY_RUNS sets games per row (default 20).

import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { loadRealContent } from '../tests/helpers';
import { formatEconomy, runEconomy } from './economySim';

it('economy report', async () => {
  const c = await loadRealContent();
  const runs = Number(process.env.ECONOMY_RUNS ?? 20);
  const report = runEconomy(c, { runs });
  const out = process.env.ECONOMY_OUT ?? 'economy-report.md';
  const stamp = new Date().toISOString().slice(0, 10);
  writeFileSync(out, `# Economy report (${stamp}, ${runs} games per row, Standard difficulty, no city, no Arsenal stock)\n\n${formatEconomy(report, c)}\n`);
  process.stdout.write(`\nEconomy report written to ${out}\n`);
}, 600000);
