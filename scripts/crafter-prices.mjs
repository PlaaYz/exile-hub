// Refreshes the Crafter's price snapshot (docs/crafter/data/prices.json and bases.json) from poe.ninja.
// Run daily by .github/workflows/crafter-prices.yml; also works by hand: `node scripts/crafter-prices.mjs`.
// Same shape as craft-lab's scripts/build-site.ts writes (the page itself never calls any API).
// shortcut: the league is fixed here and in craft-lab (src/engine/prices.ts); change both when a new league starts.
import { readFileSync, writeFileSync } from "node:fs";

const LEAGUE = "Covens";
const TYPES = ["Currency", "Essence", "Fossil", "Resonator"];
const DIR = "docs/crafter/data";
const UA = { "User-Agent": "craft-lab/0.1 (contact: https://github.com/PlaaYz/exile-hub) daily price snapshot" };

async function get(path) {
  const r = await fetch(`https://poe.ninja${path}`, { headers: UA });
  if (!r.ok) throw new Error(`poe.ninja ${path}: HTTP ${r.status}`);
  return r.json();
}

const byCurrency = { "Chaos Orb": 1 };
for (const type of TYPES) {
  const ov = await get(`/poe1/api/economy/exchange/current/overview?league=${LEAGUE}&type=${type}`);
  const names = new Map(ov.items.map((i) => [i.id, i.name]));
  for (const l of ov.lines) {
    const name = names.get(l.id);
    if (name && l.primaryValue > 0 && byCurrency[name] === undefined) byCurrency[name] = l.primaryValue;
  }
}
try {
  const beasts = await get(`/poe1/api/economy/stash/current/item/overview?league=${LEAGUE}&type=Beast`);
  for (const l of beasts.lines) if (l.chaosValue > 0 && byCurrency[l.name] === undefined) byCurrency[l.name] = l.chaosValue;
} catch {
  /* beasts stay unpriced */
}

// a broken answer must not replace a good snapshot: compare with the one on the site
const divine = byCurrency["Divine Orb"] ?? 0;
const count = Object.keys(byCurrency).length;
if (count < 100 || !(divine > 10)) throw new Error(`snapshot looks wrong: ${count} prices, Divine ${divine}`);
try {
  const old = JSON.parse(readFileSync(`${DIR}/prices.json`, "utf8"));
  const ratio = divine / old.chaosPerDivine;
  if (ratio < 0.5 || ratio > 2) throw new Error(`Divine moved from ${old.chaosPerDivine} to ${divine} in one day`);
  if (count < 0.8 * Object.keys(old.byCurrency).length) throw new Error(`only ${count} prices, was ${Object.keys(old.byCurrency).length}`);
} catch (e) {
  if (!(e instanceof SyntaxError) && e.code !== "ENOENT") throw e;
}

const known = new Set(JSON.parse(readFileSync(`${DIR}/slim/bases.json`, "utf8")).map((b) => b.name));
const bases = await get(`/poe1/api/economy/stash/current/item/overview?league=${LEAGUE}&type=BaseType`);
const lines = bases.lines
  .filter((l) => known.has(l.name) && Number(l.listingCount ?? 0) >= 2 && Number(l.chaosValue) > 0)
  .map((l) => ({ name: l.name, levelRequired: l.levelRequired, variant: l.variant ?? null, chaosValue: l.chaosValue, listingCount: l.listingCount }));
if (lines.length < 1000) throw new Error(`only ${lines.length} base prices`);

writeFileSync(`${DIR}/prices.json`, JSON.stringify({ chaosPerDivine: divine, byCurrency, fetchedAt: new Date().toISOString() }));
writeFileSync(`${DIR}/bases.json`, JSON.stringify({ lines }));
console.log(`prices ${Object.keys(byCurrency).length}, bases ${lines.length}, divine ${divine}`);
