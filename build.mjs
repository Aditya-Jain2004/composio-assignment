// Build: copy the page's files into dist/ and bundle the per-provider guide
// files into one data/guides.json the page fetches. No dependencies.
//
//   node build.mjs
//
// Validation is shared with the live generator: src/lib/guide-schema.js holds
// the only definition of a valid guide, so a hand-written library guide and an
// agent-generated one are held to the same standard.

import { readdir, readFile, writeFile, mkdir, copyFile, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { validateGuide, deriveRunway, RUNWAY_CLASSES } from "./src/lib/guide-schema.js";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "src");
const dist = join(root, "dist");

const PAGE_FILES = ["index.html", "app.css", "app.js", "agent.js"];
const LIB_FILES = ["guide-schema.js"];

async function main() {
  await rm(dist, { recursive: true, force: true });
  await mkdir(join(dist, "data"), { recursive: true });
  await mkdir(join(dist, "lib"), { recursive: true });

  for (const f of PAGE_FILES) {
    await copyFile(join(src, f), join(dist, f));
  }
  for (const f of LIB_FILES) {
    await copyFile(join(src, "lib", f), join(dist, "lib", f));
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

    problems.push(...validateGuide(g, n));

    if (g.slug !== n.replace(/\.json$/, "")) {
      problems.push(`${n}: slug "${g.slug}" does not match the filename`);
    }

    // A curated guide states its runway class by hand. Warn, loudly but
    // without failing, when that disagrees with what the data implies: it
    // usually means a time field changed and the class was not revisited.
    if (g.runway && RUNWAY_CLASSES.includes(g.runway.class)) {
      const implied = deriveRunway(g);
      if (implied !== g.runway.class && !g.runway.override_reason) {
        problems.push(
          `${n}: marked runway "${g.runway.class}" but tier and gate imply "${implied}". ` +
          `Fix the data, or add runway.override_reason explaining the judgement.`);
      } else if (implied !== g.runway.class) {
        console.log(`  override: ${n} keeps "${g.runway.class}" over "${implied}" (reason recorded)`);
      }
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
  const byRun = guides.reduce((acc, g) => ((acc[g.runway.class] = (acc[g.runway.class] || 0) + 1), acc), {});
  console.log(`Built ${guides.length} guides into dist/`);
  console.log(`  by tier: ${Object.entries(byTier).map(([t, n]) => `T${t}=${n}`).join("  ")}`);
  console.log(`  by runway: ${RUNWAY_CLASSES.filter((c) => byRun[c]).map((c) => `${c}=${byRun[c]}`).join("  ")}`);
  console.log(`  managed: ${guides.filter((g) => g.composio?.managed).length}  bring-your-own: ${guides.filter((g) => !g.composio?.managed).length}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
