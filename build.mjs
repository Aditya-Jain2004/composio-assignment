// Build: copy the page's files into dist/ and bundle the per-provider guide
// files into one data/guides.json the page fetches. No dependencies.
//
//   node build.mjs

import { readdir, readFile, writeFile, mkdir, copyFile, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "src");
const dist = join(root, "dist");

const PAGE_FILES = ["index.html", "app.css", "app.js", "agent.js"];

const REQUIRED = ["slug", "name", "tier", "gate", "verdict", "headline", "time", "sources", "evidence", "runway"];
const RUNWAY_CLASSES = ["open", "capped", "per-customer", "review-timed", "review-untimed"];

async function main() {
  await rm(dist, { recursive: true, force: true });
  await mkdir(join(dist, "data"), { recursive: true });

  for (const f of PAGE_FILES) {
    await copyFile(join(src, f), join(dist, f));
  }

  const guideDir = join(src, "data", "guides");
  const names = (await readdir(guideDir)).filter((n) => n.endsWith(".json")).sort();

  const guides = [];
  const problems = [];

  for (const n of names) {
    const raw = await readFile(join(guideDir, n), "utf8");
    let g;
    try {
      g = JSON.parse(raw);
    } catch (e) {
      problems.push(`${n}: invalid JSON (${e.message})`);
      continue;
    }
    for (const k of REQUIRED) {
      if (g[k] === undefined) problems.push(`${n}: missing "${k}"`);
    }
    if (![1, 2, 3, 4].includes(g.tier)) problems.push(`${n}: tier must be 1 to 4, got ${g.tier}`);
    if (!RUNWAY_CLASSES.includes(g.runway?.class)) {
      problems.push(`${n}: runway.class must be one of ${RUNWAY_CLASSES.join(", ")}, got ${g.runway?.class}`);
    }
    if (g.slug !== n.replace(/\.json$/, "")) problems.push(`${n}: slug "${g.slug}" does not match the filename`);
    if (!Array.isArray(g.sources) || g.sources.length === 0) problems.push(`${n}: no sources`);
    for (const s of g.sources || []) {
      if (!String(s.url || "").startsWith("https://")) problems.push(`${n}: source URL is not https (${s.url})`);
    }
    guides.push(g);
  }

  if (problems.length) {
    console.error("Guide validation failed:\n" + problems.map((p) => "  " + p).join("\n"));
    process.exit(1);
  }

  guides.sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));

  await writeFile(join(dist, "data", "guides.json"), JSON.stringify(guides, null, 1));
  await copyFile(join(src, "data", "managed-auth.json"), join(dist, "data", "managed-auth.json"));

  const byTier = guides.reduce((acc, g) => ((acc[g.tier] = (acc[g.tier] || 0) + 1), acc), {});
  console.log(`Built ${guides.length} guides into dist/`);
  console.log(`  by tier: ${Object.entries(byTier).map(([t, n]) => `T${t}=${n}`).join("  ")}`);
  const byRun = guides.reduce((acc, g) => ((acc[g.runway.class] = (acc[g.runway.class] || 0) + 1), acc), {});
  console.log(`  by runway: ${RUNWAY_CLASSES.filter((c) => byRun[c]).map((c) => `${c}=${byRun[c]}`).join("  ")}`);
  console.log(`  managed: ${guides.filter((g) => g.composio?.managed).length}  bring-your-own: ${guides.filter((g) => !g.composio?.managed).length}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
