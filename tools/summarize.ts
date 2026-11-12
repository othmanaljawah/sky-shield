// Combines the testers' exported play-data files into one report.
//
//   npm run summarize -- path/to/exports/*.json
//   npm run summarize -- exports-folder
//
// Prints a readable summary and writes playtest-summary.json and
// playtest-stages.csv next to the current directory.

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stagesCsv, summarize, type PlayerExport } from '../src/core/analyticsSummary.ts';

const STAGE_ORDER = JSON.parse(readFileSync(new URL('../public/data/world1.json', import.meta.url), 'utf8')).stages as string[];

const args = process.argv.slice(2);
if (!args.length) {
  console.error('Usage: npm run summarize -- <export files or folders>');
  process.exit(1);
}

const files = args.flatMap((a) => (statSync(a).isDirectory() ? readdirSync(a).filter((f) => f.endsWith('.json')).map((f) => join(a, f)) : [a]));
const byPlayer = new Map<string, PlayerExport>();
for (const f of files) {
  const data = JSON.parse(readFileSync(f, 'utf8'));
  if (data.format !== 'sky-shield-playtest-v1') {
    console.warn(`Skipping ${f}: not a Sky Shield play-data export`);
    continue;
  }
  // The same player may export more than once: keep each event once.
  const existing = byPlayer.get(data.playerId) ?? { playerId: data.playerId, events: [] };
  const seen = new Set(existing.events.map((e) => `${e.time}|${e.name}`));
  for (const e of data.events) if (!seen.has(`${e.time}|${e.name}`)) existing.events.push(e);
  byPlayer.set(data.playerId, existing);
}

const summary = summarize([...byPlayer.values()], STAGE_ORDER);
writeFileSync('playtest-summary.json', JSON.stringify(summary, null, 2));
writeFileSync('playtest-stages.csv', stagesCsv(summary));

console.log(`Players: ${summary.players} (from ${files.length} file(s))\n`);
console.table(summary.stages.map((s) => ({
  stage: s.stageId, players: s.players, starts: s.starts, wins: s.wins, fails: s.fails, quits: s.quits,
  'win rate': s.winRate, 'avg win s': s.avgWinSeconds, 'avg shield %': s.avgShieldOnWin, stuck: s.stuckPlayers, assisted: s.assistedStarts,
})));
console.log('\nEarly drop-off (players who never won the stage):');
for (const d of summary.dropOff) console.log(`  ${d.stageId}: ${d.neverWon} of ${summary.players} (${Math.round(d.share * 100)}%)`);
console.log('\nDefence and ability use:', summary.usage);
console.log('Purchases:', summary.purchases);
console.log('City (Build mode):', summary.city);
console.log('Fire control (why shots failed, loss replays):', summary.fireControl);
console.log('\nPortrait vs landscape:');
console.table(summary.byOrientation);
console.log('\nWrote playtest-summary.json and playtest-stages.csv');
