// Tests for the only part of this project that handles input nobody wrote:
// live model output, which reaches the renderer when a reviewer types an app
// name the library has never seen.
//
//   node --test test/
//
// The renderer is defensive about text but not about shape, so these mostly
// check that a badly shaped response is repaired rather than thrown on.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  normalizeGenerated, validateGuide, deriveRunway, publishesTurnaround,
  cleanSources, clampTier, strArr, objArr, RUNWAY_CLASSES,
  triggerPhrase, deriveTriggerKind, RUNG_GATES, GATES
} from "../src/lib/guide-schema.js";
import { extractJSON, textOf } from "../api/generate.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// ---------- the shape the renderer depends on ----------

test("normalizeGenerated always returns the arrays the renderer maps over", () => {
  const hostile = {
    tier: "not a number",
    gate: "made-up-gate",
    prereqs: "a single string where an array belongs",
    scope_ladder: "nonsense",
    steps: null,
    blockers: 42,
    watch_out: { not: "an array" },
    sources: "https://example.com",
    headline: null,
    time: "later",
    tokens: []
  };
  const { guide } = normalizeGenerated(hostile, { slug: "gen-x", name: "X" });

  for (const key of ["prereqs", "scope_ladder", "steps", "blockers", "watch_out", "sources"]) {
    assert.ok(Array.isArray(guide[key]), `${key} must be an array`);
  }
  assert.equal(typeof guide.headline.to_public_launch, "string");
  assert.equal(typeof guide.time.public_launch.value, "string");
  assert.equal(typeof guide.tokens.access, "string");
  assert.ok(RUNWAY_CLASSES.includes(guide.runway.class));
});

test("normalizeGenerated survives junk without throwing", () => {
  for (const junk of [null, undefined, 0, "", "a string", [], [1, 2], { steps: [[[]]] }, { sources: [null, 3] }]) {
    assert.doesNotThrow(() => normalizeGenerated(junk, {}), `threw on ${JSON.stringify(junk)}`);
  }
});

test("scope ladder rungs keep their scopes as an array of strings", () => {
  const { guide } = normalizeGenerated({
    scope_ladder: [
      { band: "Read only", scopes: "single.scope", unlocks: "reading", tier: 1 },
      { band: "Write", scopes: ["a.write", { nested: "junk" }], tier: "3" },
      "a rung flattened into a sentence"
    ]
  }, {});
  assert.ok(guide.scope_ladder.every((r) => Array.isArray(r.scopes)));
  assert.deepEqual(guide.scope_ladder[0].scopes, ["single.scope"]);
  assert.equal(guide.scope_ladder[1].tier, 3);
  assert.equal(guide.scope_ladder[2].band, "a rung flattened into a sentence");
});

// ---------- untrusted URLs ----------

test("non-https source URLs are dropped, not rendered", () => {
  const sources = cleanSources([
    { url: "https://good.example/docs", title: "ok" },
    { url: "http://insecure.example", title: "plain http" },
    { url: "javascript:alert(1)", title: "hostile" },
    { url: "data:text/html,<script>", title: "hostile" },
    { url: "https://good.example/docs", title: "duplicate" },
    "https://bare-string.example",
    null
  ]);
  assert.deepEqual(sources.map((s) => s.url), ["https://good.example/docs", "https://bare-string.example"]);
});

test("a step keeps only an https url", () => {
  const { guide } = normalizeGenerated({
    steps: [
      { title: "Good", url: "https://ok.example" },
      { title: "Bad", url: "javascript:alert(1)" },
      { title: "Odd actor", actor: "wizard" }
    ]
  }, {});
  assert.equal(guide.steps[0].url, "https://ok.example");
  assert.equal(guide.steps[1].url, undefined);
  assert.equal(guide.steps[2].actor, "you", "an unknown actor falls back to you");
});

// ---------- bounds ----------

test("tier is clamped to 1 to 4", () => {
  assert.equal(clampTier(0), null);
  assert.equal(clampTier(5), null);
  assert.equal(clampTier("3"), 3);
  assert.equal(clampTier(2.4), 2);
  assert.equal(clampTier("many"), null);
  assert.equal(normalizeGenerated({ tier: 99 }, {}).guide.tier, 2, "out of range falls back to 2");
});

test("an unrecognised gate falls back and is reported as repaired", () => {
  const { guide, dropped } = normalizeGenerated({ gate: "invented-gate" }, {});
  assert.equal(guide.gate, "none");
  assert.ok(dropped.includes("gate"));
});

test("repairs are reported so the page can say the output was ragged", () => {
  const clean = normalizeGenerated({
    tier: 2, gate: "soft-cap", verdict: "Fine.",
    sources: [{ url: "https://example.com" }],
    steps: [{ title: "Register" }]
  }, {});
  assert.deepEqual(clean.dropped, []);

  const ragged = normalizeGenerated({ tier: "x", gate: "nope" }, {});
  assert.ok(ragged.dropped.length >= 2);
});

// ---------- the distinction the planner turns on ----------

test("a published turnaround is recognised, an unpublished one is not", () => {
  assert.equal(publishesTurnaround({ headline: { to_public_launch: "2 to 6 weeks" } }), true);
  assert.equal(publishesTurnaround({ headline: { to_public_launch: "10 business days" } }), true);
  assert.equal(publishesTurnaround({ headline: { to_public_launch: "Not stated" } }), false);
  assert.equal(publishesTurnaround({ headline: { to_public_launch: "Unknown, Shopify publishes no turnaround" } }), false);
  assert.equal(publishesTurnaround({}), false);
});

test("'not stated' beats a number in the same sentence", () => {
  // The failure mode worth guarding: a note that mentions a number while
  // saying the figure is not published must not count as published.
  const g = { headline: { to_public_launch: "Not stated; users report 3 weeks" } };
  assert.equal(publishesTurnaround(g), false);
});

test("runway is derived from the gate, then the tier", () => {
  assert.equal(deriveRunway({ gate: "per-customer-admin", tier: 3 }), "per-customer");
  assert.equal(deriveRunway({ gate: "none", tier: 1 }), "open");
  assert.equal(deriveRunway({ gate: "soft-cap", tier: 2 }), "capped");
  assert.equal(
    deriveRunway({ gate: "platform-review", tier: 3, headline: { to_public_launch: "Not stated" } }),
    "review-untimed");
  assert.equal(
    deriveRunway({ gate: "platform-review", tier: 3, headline: { to_public_launch: "10 business days" } }),
    "review-timed");
});

test("a model-supplied runway class is honoured only if recognised", () => {
  const good = normalizeGenerated({ gate: "none", tier: 1, runway: { class: "review-untimed" } }, {});
  assert.equal(good.guide.runway.class, "review-untimed", "a valid class wins over derivation");

  const bad = normalizeGenerated({ gate: "soft-cap", tier: 2, runway: { class: "catastrophic" } }, {});
  assert.equal(bad.guide.runway.class, "capped", "an invented class is replaced by derivation");
  assert.ok(bad.dropped.includes("runway.class"));
});

// ---------- parsing what the API returns ----------

test("extractJSON copes with fenced, prefaced and bare JSON", () => {
  assert.deepEqual(extractJSON('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJSON('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJSON('Here you go:\n{"a":1}\nHope that helps.'), { a: 1 });
  assert.equal(extractJSON("no json here"), null);
  assert.equal(extractJSON(""), null);
  assert.equal(extractJSON(null), null);
});

test("textOf reads only text blocks, ignoring tool traffic", () => {
  const content = [
    { type: "text", text: "before" },
    { type: "server_tool_use", name: "web_search", input: { query: "x" } },
    { type: "web_search_tool_result", content: [] },
    { type: "text", text: "after" }
  ];
  assert.equal(textOf(content), "before\nafter");
  assert.equal(textOf(null), "");
});

// ---------- the curated library holds to the same standard ----------

test("every library guide passes validation", async () => {
  const dir = join(root, "src", "data", "guides");
  const names = (await readdir(dir)).filter((n) => n.endsWith(".json"));
  assert.ok(names.length > 0, "no guides found");

  const problems = [];
  for (const n of names) {
    const g = JSON.parse(await readFile(join(dir, n), "utf8"));
    problems.push(...validateGuide(g, n));
  }
  assert.deepEqual(problems, []);
});

test("validateGuide reports what is missing", () => {
  const problems = validateGuide({ name: "Half a guide" }, "x.json");
  assert.ok(problems.some((p) => p.includes('missing "slug"')));
  assert.ok(problems.some((p) => p.includes("tier")));
  assert.ok(problems.some((p) => p.includes("no sources")));
});

// ---------- what gates a scope band, as distinct from what gates the app ----------

test("a scope rung may carry its own gate, and an invalid one is reported", () => {
  const ok = validateGuide({
    slug: "a", name: "A", tier: 2, gate: "soft-cap", verdict: "v",
    headline: {}, time: {}, evidence: { level: "partial" },
    runway: { class: "capped" },
    sources: [{ url: "https://example.com/a" }],
    scope_ladder: [{ band: "b", tier: 2, gate: "rate-limited" }]
  }, "a.json");
  assert.deepEqual(ok, []);

  const bad = validateGuide({
    slug: "a", name: "A", tier: 2, gate: "soft-cap", verdict: "v",
    headline: {}, time: {}, evidence: { level: "partial" },
    runway: { class: "capped" },
    sources: [{ url: "https://example.com/a" }],
    scope_ladder: [{ band: "b", tier: 2, gate: "needs-a-wizard" }]
  }, "a.json");
  assert.ok(bad.some((p) => p.includes("scope rung gate")));
});

test("rung gates are a superset of app gates, and include the non-review kinds", () => {
  for (const g of GATES) assert.ok(RUNG_GATES.includes(g), g);
  // The three the first version got wrong by forcing them onto the review scale.
  for (const g of ["plan-gate", "rate-limited", "review-discretionary"]) {
    assert.ok(RUNG_GATES.includes(g), g);
  }
});

test("a model-supplied rung gate survives normalization, a junk one does not", () => {
  const { guide } = normalizeGenerated({
    scope_ladder: [
      { band: "Throttled", gate: "rate-limited", tier: 2 },
      { band: "Invented", gate: "ask-nicely", tier: 2 }
    ]
  }, {});
  assert.equal(guide.scope_ladder[0].gate, "rate-limited");
  assert.equal(guide.scope_ladder[1].gate, undefined);
});

// ---------- how a runway trigger reads in a sentence ----------

test("the trigger verb follows the kind of trigger, not just the class", () => {
  assert.equal(deriveTriggerKind("capped"), "ceiling");
  assert.equal(deriveTriggerKind("per-customer"), "condition");
  assert.equal(deriveTriggerKind("review-untimed"), "wait");

  assert.equal(
    triggerPhrase({ runway: { class: "capped", trigger: "100 users, lifetime" } }),
    "stops at 100 users, lifetime"
  );
  // A capped provider whose trigger is a per-install condition, not a number.
  assert.equal(
    triggerPhrase({ runway: { class: "capped", trigger: "every install", trigger_kind: "condition" } }),
    "gated by every install"
  );
  assert.equal(
    triggerPhrase({ runway: { class: "per-customer", trigger: "each customer separately" } }),
    "gated by each customer separately"
  );
  assert.equal(triggerPhrase({ runway: { class: "capped" } }), "");
});

test("an unusable trigger_kind is replaced and reported", () => {
  const { guide, dropped } = normalizeGenerated({
    gate: "soft-cap",
    runway: { class: "capped", trigger: "50 users", trigger_kind: "vibes" }
  }, {});
  assert.equal(guide.runway.trigger_kind, "ceiling");
  assert.ok(dropped.includes("runway.trigger_kind"));
});

test("a provider's own paid plan is a cap, not a review", () => {
  assert.equal(deriveRunway({ gate: "paid-plan", tier: 2 }), "capped");
  assert.ok(GATES.includes("paid-plan"));
});

// ---------- helpers ----------

test("strArr flattens objects to their useful text", () => {
  assert.deepEqual(strArr(["a", { text: "b" }, { title: "c" }, "", null]), ["a", "b", "c"]);
});

test("objArr keeps a flattened sentence rather than dropping the item", () => {
  const out = objArr(["just a sentence"], ["symptom", "cause", "fix"]);
  assert.equal(out.length, 1);
  assert.equal(out[0].symptom, "just a sentence");
  assert.equal(out[0].cause, "");
});
