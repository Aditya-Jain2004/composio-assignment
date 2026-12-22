// One definition of what a valid guide is, shared by three callers:
//
//   build.mjs   validates the hand-researched library at build time
//   agent.js    coerces live model output into the same shape before rendering
//   test/       exercises the coercion against deliberately broken input
//
// A reviewer can type any app name into the generator, so model output reaches
// the renderer directly. The renderer is defensive about text (everything goes
// in via textContent) but not about shape: it calls .map on arrays and reads
// fields off objects. A model that returns a string where an array belongs
// would throw and show a blank page. So nothing reaches the renderer without
// passing through normalizeGenerated first.
//
// Plain ESM with no imports, so Node and the browser both load it as is.

export const RUNWAY_CLASSES = ["open", "capped", "per-customer", "review-timed", "review-untimed"];
// What stands between you and arbitrary users connecting. Headline gates sit on
// the guide; RUNG_GATES additionally covers things that gate one scope band
// without gating the app, which is where the first version was wrong: a scope
// that is throttled, or that needs the customer to be on a particular plan, is
// not the same as a scope that needs a review, and labelling both "review"
// told developers to wait for something that was never going to arrive.
export const GATES = ["none", "soft-cap", "paid-plan", "platform-review", "third-party-audit", "per-customer-admin"];
export const RUNG_GATES = GATES.concat(["plan-gate", "rate-limited", "review-discretionary", "distribution-limited"]);

// How to read runway.trigger in a sentence. A ceiling is a number you stop at,
// a condition is something that must be true of each install, a wait is time
// you serve. Using one verb for all three produced lines like "stops at each
// enterprise customer separately".
export const TRIGGER_KINDS = ["ceiling", "condition", "wait"];
export const EVIDENCE_LEVELS = ["docs-verified", "partial", "agent-draft"];
export const ACTORS = ["agent", "you", "provider"];
export const REQUIRED = ["slug", "name", "tier", "gate", "verdict", "headline", "time", "sources", "evidence", "runway"];

// ---------- coercion helpers ----------

/** A trimmed string, or "" for anything that is not usefully a string. */
export function str(v, max) {
  if (typeof v === "number" && Number.isFinite(v)) v = String(v);
  if (typeof v !== "string") return "";
  const s = v.trim();
  return max && s.length > max ? s.slice(0, max) : s;
}

/** An array, dropping empties. A bare value becomes a one-item array. */
export function arr(v) {
  if (Array.isArray(v)) return v.filter(function (x) { return x !== null && x !== undefined && x !== ""; });
  if (v === null || v === undefined || v === "") return [];
  return [v];
}

/** An array of plain strings. */
export function strArr(v, max) {
  return arr(v).map(function (x) {
    return typeof x === "object" ? str(x.text || x.title || x.detail || "", max) : str(x, max);
  }).filter(Boolean);
}

/** An array of objects, each reduced to `fields` as trimmed strings. */
export function objArr(v, fields, extra) {
  return arr(v).map(function (x) {
    const o = {};
    if (typeof x !== "object" || x === null) {
      // A model sometimes flattens an object into a sentence. Keep the
      // sentence in the first field rather than dropping the item.
      o[fields[0]] = str(x, 600);
      fields.slice(1).forEach(function (f) { o[f] = ""; });
    } else {
      fields.forEach(function (f) { o[f] = str(x[f], 600); });
    }
    if (extra) extra(o, typeof x === "object" && x !== null ? x : {});
    return o;
  }).filter(function (o) { return fields.some(function (f) { return o[f]; }); });
}

export function isHttps(u) {
  return typeof u === "string" && u.startsWith("https://");
}

/** https sources only, deduped by URL. Non-https is dropped, never rendered. */
export function cleanSources(v, limit) {
  return arr(v)
    .map(function (s) {
      if (typeof s === "string") return { url: s, title: s, kind: "source" };
      if (typeof s !== "object" || s === null) return null;
      return {
        url: str(s.url, 500),
        title: str(s.title, 300) || str(s.url, 300),
        kind: str(s.kind, 40) || "source",
        read: str(s.read, 40) || undefined
      };
    })
    .filter(function (s) { return s && isHttps(s.url); })
    .filter(function (s, i, a) { return a.findIndex(function (x) { return x.url === s.url; }) === i; })
    .slice(0, limit || 14);
}

export function clampTier(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 && n <= 4 ? Math.round(n) : null;
}

// ---------- the runway axis ----------

const TIMED = /\b\d+\s*(?:to\s*\d+\s*)?(?:business\s+)?(?:hour|day|week|month)s?\b/i;
const UNTIMED = /\b(not stated|no turnaround|unknown|unpublished|not published|varies|indefinite)\b/i;

/**
 * Does the provider publish a number you could plan against?
 * This is the distinction the whole planner turns on, so it is deliberately
 * conservative: anything that does not plainly state a figure counts as
 * unpublished, because promising a date against a guess is the failure mode.
 */
export function publishesTurnaround(g) {
  const text = [
    ((g.time || {}).public_launch || {}).value,
    ((g.time || {}).public_launch || {}).note,
    (g.headline || {}).to_public_launch,
    (g.headline || {}).review
  ].filter(function (x) { return typeof x === "string"; }).join(" ");
  if (!text) return false;
  if (UNTIMED.test(text)) return false;
  return TIMED.test(text);
}

/**
 * Infer a runway class when the model did not give a usable one.
 * Gate is the strongest signal, tier is the fallback.
 */
export function deriveRunway(g) {
  const gate = str(g.gate);
  const tier = clampTier(g.tier) || 2;

  if (gate === "per-customer-admin") return "per-customer";
  if (gate === "none") return tier >= 3 ? "review-untimed" : "open";
  if (gate === "soft-cap" || gate === "paid-plan") return "capped";
  if (gate === "platform-review" || gate === "third-party-audit") {
    return publishesTurnaround(g) ? "review-timed" : "review-untimed";
  }
  if (tier === 1) return "open";
  if (tier === 2) return "capped";
  return publishesTurnaround(g) ? "review-timed" : "review-untimed";
}

/**
 * The default verb for a runway trigger, from the class. Guides override it
 * where the trigger is not the kind of thing its class usually implies, which
 * HubSpot is: capped, but by a per-install warning rather than by a number.
 */
export function deriveTriggerKind(cls) {
  if (cls === "per-customer") return "condition";
  if (cls === "review-timed" || cls === "review-untimed") return "wait";
  return "ceiling";
}

/** The trigger as a readable clause, or "" when there is nothing to say. */
export function triggerPhrase(g) {
  const t = str((g.runway || {}).trigger);
  if (!t) return "";
  const cls = str((g.runway || {}).class);
  let kind = str((g.runway || {}).trigger_kind);
  if (!TRIGGER_KINDS.includes(kind)) kind = deriveTriggerKind(cls);
  if (kind === "condition") return "gated by " + t;
  if (kind === "wait") return "waits on " + t;
  return "stops at " + t;
}

// ---------- validation (used on the curated library at build time) ----------

export function validateGuide(g, label) {
  const problems = [];
  const at = label || (g && g.slug) || "guide";

  if (!g || typeof g !== "object") return [`${at}: not an object`];

  for (const k of REQUIRED) {
    if (g[k] === undefined) problems.push(`${at}: missing "${k}"`);
  }
  if (clampTier(g.tier) === null) problems.push(`${at}: tier must be 1 to 4, got ${g.tier}`);
  if (!GATES.includes(g.gate)) problems.push(`${at}: gate must be one of ${GATES.join(", ")}, got ${g.gate}`);
  if (!g.runway || !RUNWAY_CLASSES.includes(g.runway.class)) {
    problems.push(`${at}: runway.class must be one of ${RUNWAY_CLASSES.join(", ")}, got ${g.runway && g.runway.class}`);
  }
  if (g.evidence && !EVIDENCE_LEVELS.includes(g.evidence.level)) {
    problems.push(`${at}: evidence.level must be one of ${EVIDENCE_LEVELS.join(", ")}, got ${g.evidence.level}`);
  }
  if (!Array.isArray(g.sources) || g.sources.length === 0) {
    problems.push(`${at}: no sources`);
  }
  for (const s of g.sources || []) {
    if (!isHttps(s && s.url)) problems.push(`${at}: source URL is not https (${s && s.url})`);
  }
  for (const s of g.steps || []) {
    if (s && s.actor && !ACTORS.includes(s.actor)) {
      problems.push(`${at}: step actor must be one of ${ACTORS.join(", ")}, got ${s.actor}`);
    }
  }
  for (const r of g.scope_ladder || []) {
    if (r && r.gate !== undefined && !RUNG_GATES.includes(r.gate)) {
      problems.push(`${at}: scope rung gate must be one of ${RUNG_GATES.join(", ")}, got ${r.gate}`);
    }
    if (r && clampTier(r.tier) === null && r.tier !== undefined) {
      problems.push(`${at}: scope rung tier must be 1 to 4, got ${r.tier}`);
    }
  }
  if (g.runway && g.runway.trigger_kind !== undefined && !TRIGGER_KINDS.includes(g.runway.trigger_kind)) {
    problems.push(`${at}: runway.trigger_kind must be one of ${TRIGGER_KINDS.join(", ")}, got ${g.runway.trigger_kind}`);
  }
  if (g.runway && g.runway.trigger_kind !== undefined && !str(g.runway.trigger)) {
    problems.push(`${at}: runway.trigger_kind set with no runway.trigger to describe`);
  }
  return problems;
}

// ---------- coercion (used on live model output) ----------

/**
 * Turn whatever the model returned into something the renderer can handle.
 * Never throws. Returns { guide, dropped } where dropped names the fields that
 * had to be repaired, so the page can tell the reader the output was ragged
 * rather than quietly presenting a patched guide as a clean one.
 */
export function normalizeGenerated(raw, extras) {
  const d = raw && typeof raw === "object" ? raw : {};
  const e = extras || {};
  const dropped = [];
  function note(field) { if (dropped.indexOf(field) === -1) dropped.push(field); }

  const tier = clampTier(d.tier);
  if (tier === null && d.tier !== undefined) note("tier");

  let gate = str(d.gate);
  if (!GATES.includes(gate)) {
    if (gate) note("gate");
    gate = "none";
  }

  const guide = {
    slug: e.slug || "gen-app",
    name: e.name || str(d.name, 120) || "Unknown app",
    website: isHttps(e.website) ? e.website : (isHttps(d.website) ? d.website : null),
    category: str(d.category, 60) || "Other",
    composio: e.composio || { toolkit: null, managed: false, note: "" },
    tier: tier === null ? 2 : tier,
    gate: gate,
    verdict: str(d.verdict, 1600),
    headline: {
      to_test_connection: str((d.headline || {}).to_test_connection, 80) || "Not stated",
      to_public_launch: str((d.headline || {}).to_public_launch, 160) || "Not stated",
      cost: str((d.headline || {}).cost, 80) || "Not stated",
      review: str((d.headline || {}).review, 120) || "Not stated"
    },
    time: {
      first_connection: {
        value: str(((d.time || {}).first_connection || {}).value, 160) || "Not stated",
        basis: str(((d.time || {}).first_connection || {}).basis, 40) || "inferred",
        note: str(((d.time || {}).first_connection || {}).note, 700)
      },
      public_launch: {
        value: str(((d.time || {}).public_launch || {}).value, 300) || "Not stated",
        basis: str(((d.time || {}).public_launch || {}).basis, 40) || "inferred",
        note: str(((d.time || {}).public_launch || {}).note, 700)
      }
    },
    prereqs: strArr(d.prereqs, 500).slice(0, 12),
    scope_ladder: objArr(d.scope_ladder, ["band", "unlocks", "consequence"], function (o, src) {
      o.scopes = strArr(src.scopes, 120).slice(0, 10);
      o.tier = clampTier(src.tier) || undefined;
      o.gate = RUNG_GATES.includes(str(src.gate)) ? str(src.gate) : undefined;
    }).slice(0, 8),
    steps: objArr(d.steps, ["title", "detail", "time"], function (o, src) {
      o.actor = ACTORS.includes(src.actor) ? src.actor : "you";
      o.url = isHttps(src.url) ? str(src.url, 500) : undefined;
    }).slice(0, 20),
    blockers: objArr(d.blockers, ["symptom", "cause", "fix"]).slice(0, 12),
    ship_today: (function () {
      const s = d.ship_today;
      if (!s || typeof s !== "object") return null;
      const o = { strategy: str(s.strategy, 900), ceiling: str(s.ceiling, 500) };
      return o.strategy || o.ceiling ? o : null;
    })(),
    watch_out: strArr(d.watch_out, 500).slice(0, 12),
    tokens: {
      access: str((d.tokens || {}).access, 240) || "Not stated",
      refresh: str((d.tokens || {}).refresh, 240) || "Not stated",
      rotation: str((d.tokens || {}).rotation, 240) || "Not stated"
    },
    rate_limits: str(d.rate_limits, 600) || "Not stated",
    sources: cleanSources([].concat(arr(d.sources), arr(e.extraSources)), 14),
    generated: "agent",
    updated: new Date().toISOString().slice(0, 10)
  };

  if (!guide.verdict) note("verdict");
  if (!guide.sources.length) note("sources");
  if (!guide.steps.length) note("steps");

  // Runway: trust the model only if it named a class we recognise.
  const given = str((d.runway || {}).class);
  const cls = RUNWAY_CLASSES.includes(given) ? given : deriveRunway(guide);
  if (given && !RUNWAY_CLASSES.includes(given)) note("runway.class");
  const kindGiven = str((d.runway || {}).trigger_kind);
  if (kindGiven && !TRIGGER_KINDS.includes(kindGiven)) note("runway.trigger_kind");
  guide.runway = {
    class: cls,
    detail: str((d.runway || {}).detail, 900) || guide.verdict.slice(0, 400),
    trigger: str((d.runway || {}).trigger, 200) || null,
    trigger_kind: TRIGGER_KINDS.includes(kindGiven) ? kindGiven : deriveTriggerKind(cls)
  };

  guide.evidence = {
    level: EVIDENCE_LEVELS.includes(str((e.evidence || {}).level)) ? e.evidence.level : "agent-draft",
    tested: strArr((e.evidence || {}).tested, 500).slice(0, 20),
    unverified: strArr((e.evidence || {}).unverified, 500).slice(0, 25)
  };

  return { guide: guide, dropped: dropped };
}
