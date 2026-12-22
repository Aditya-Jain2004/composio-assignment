// Live guide generation.
//
// Three separate passes, deliberately. The extractor is optimistic by nature, so
// a second model call is given the draft and asked to attack it: which claims do
// the sources actually support, and which are plausible guesses. The evidence
// panel on a generated guide comes from that pass, not from the writer.
//
// Two backends, picked at runtime:
//   artifact  the claude.ai runtime's sample capability, no API key involved
//   server    POST /api/generate, a serverless function holding the key
// A plain static host has neither, and the page says so rather than failing.
//
// Everything a model returns is untrusted. It is shape-checked by
// normalizeGenerated before rendering, and app.js inserts it with textContent.

import { normalizeGenerated } from "./lib/guide-schema.js";

let MANAGED = null;
let BACKEND = undefined; // undefined = not probed yet, null = none available

async function managedList() {
  if (MANAGED) return MANAGED;
  try {
    const res = await fetch("data/managed-auth.json", { cache: "no-cache" });
    MANAGED = await res.json();
  } catch (e) {
    MANAGED = { captured: null, toolkits: [] };
  }
  return MANAGED;
}

// ---------- backends ----------

async function artifactBackend() {
  if (!window.claude || typeof window.claude.use !== "function") return null;
  let sample;
  try { sample = await window.claude.use("sample"); } catch (e) { return null; }
  if (!sample) return null;
  try {
    const limits = await sample.limits();
    if (!limits || !limits.webSearch) {
      return { kind: "artifact", ok: false, reason: "Claude is reachable here but web search is not available to this viewer, and a guide written without sources would not be worth reading." };
    }
  } catch (e) {
    return { kind: "artifact", ok: false, reason: "Could not read this viewer's Claude limits: " + (e.message || e) };
  }
  return {
    kind: "artifact",
    ok: true,
    label: "the Claude runtime on this page",
    json: function (prompt, opts) { return sample.json(prompt, opts); }
  };
}

async function serverBackend() {
  let probe;
  try {
    const res = await fetch("api/generate", { method: "GET", cache: "no-store" });
    if (!res.ok && res.status !== 503) return null;
    probe = await res.json();
  } catch (e) {
    return null; // no such route: a plain static host
  }
  if (!probe || typeof probe.ok !== "boolean") return null;
  if (!probe.ok) {
    return { kind: "server", ok: false, reason: probe.reason || "The generation endpoint on this deployment is not configured." };
  }
  return {
    kind: "server",
    ok: true,
    label: "this deployment's own generation endpoint",
    json: async function (prompt, opts) {
      const res = await fetch("api/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prompt: prompt,
          webSearch: !(opts && opts.webSearch === false),
          modelTier: (opts && opts.modelTier) || "default"
        })
      });
      let payload = null;
      try { payload = await res.json(); } catch (e) { /* fall through */ }
      if (!res.ok || !payload || !payload.ok) {
        throw new Error((payload && (payload.error || payload.detail)) || ("HTTP " + res.status));
      }
      return payload.data;
    }
  };
}

async function getBackend() {
  if (BACKEND !== undefined) return BACKEND;
  // The artifact runtime is preferred: it costs the viewer nothing and needs
  // no key. The server endpoint is the fallback for hosts outside claude.ai.
  const a = await artifactBackend();
  if (a && a.ok) return (BACKEND = a);
  const s = await serverBackend();
  if (s && s.ok) return (BACKEND = s);
  return (BACKEND = a || s || null);
}

export async function agentAvailable() {
  const b = await getBackend();
  if (b && b.ok) return { ok: true, via: b.label };
  if (b && b.reason) return { ok: false, reason: b.reason };
  return {
    ok: false,
    reason: "This page has no way to reach a model. That is expected on a plain static host: the claude.ai copy uses the artifact runtime, and a deployment with an ANTHROPIC_API_KEY set can serve /api/generate instead."
  };
}

function slugify(s) {
  return String(s).toLowerCase().replace(/^https?:\/\//, "").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 48) || "app";
}

const SHAPE = `
Return ONLY JSON matching this shape. Use null or [] where you genuinely do not know.
Never invent a URL. Never invent a number of days or a price.

{
  "name": "Canonical product name",
  "website": "https://...",
  "category": "one of: Developer tools, Productivity, Communication, CRM, Commerce, Storage, Finance, Marketing, Support, Other",
  "supports_oauth": true,
  "tier": 1,
  "gate": "none | soft-cap | paid-plan | platform-review | third-party-audit | per-customer-admin",
  "runway": {
    "class": "open | capped | per-customer | review-timed | review-untimed",
    "detail": "2 to 3 sentences on exactly what the wait is",
    "trigger": "the number or event at which it stops working, or null",
    "trigger_kind": "ceiling | condition | wait"
  },
  "verdict": "3 to 5 sentences. Lead with the single thing that decides this provider's difficulty.",
  "headline": {
    "to_test_connection": "e.g. 30 min",
    "to_public_launch": "e.g. Same day, or 2 to 6 weeks",
    "cost": "e.g. $0",
    "review": "e.g. None, or Marketplace review"
  },
  "time": {
    "first_connection": { "value": "...", "basis": "docs | community | inferred", "note": "..." },
    "public_launch": { "value": "...", "basis": "docs | community | inferred", "note": "..." }
  },
  "prereqs": ["..."],
  "scope_ladder": [
    { "band": "...", "scopes": ["..."], "unlocks": "...", "consequence": "...", "tier": 1,
      "gate": "none | soft-cap | plan-gate | rate-limited | paid-plan | platform-review | review-discretionary | third-party-audit | per-customer-admin | distribution-limited" }
  ],
  "steps": [
    { "actor": "agent | you | provider", "title": "...", "detail": "...", "url": "https://...", "time": "..." }
  ],
  "blockers": [ { "symptom": "...", "cause": "...", "fix": "..." } ],
  "ship_today": { "strategy": "...", "ceiling": "..." },
  "watch_out": ["..."],
  "tokens": { "access": "...", "refresh": "...", "rotation": "..." },
  "rate_limits": "...",
  "sources": [ { "url": "https://...", "title": "...", "kind": "official | community" } ]
}

Tier means how much work it is:
1 = register and go, no review, no user cap.
2 = real users can connect now but a hard ceiling, a user cap or a warning banner forces a review later.
3 = users outside your own account cannot connect until a review passes.
4 = a review plus a third-party security assessment, a real cost, or an annual renewal.

Runway class means what KIND of wait it is, which is a different question:
open           = nothing between registering and arbitrary users connecting.
capped         = works today, hits a documented ceiling later. Put that number in "trigger".
per-customer   = no central review exists; each customer's own administrator must approve.
review-timed   = blocked until a review passes AND the provider publishes a turnaround.
review-untimed = blocked until a review passes and NO turnaround is published anywhere.

The line between review-timed and review-untimed matters more than its length.
Only use review-timed if you actually found a published figure. If the provider
says nothing about how long review takes, it is review-untimed, however fast
people report it being.

"trigger_kind" says how the trigger reads in a sentence, so pick the one that
is true rather than the one the class suggests:
ceiling   = a number you stop at, e.g. "100 users, lifetime".
condition = something that must be true of every install or every customer.
wait      = time you serve.

Each scope band gets its own "gate", because what gates one band is often not
what gates the app, and calling everything a review is the most common error
here. Use:
rate-limited         = the scope works with no review, at a rate limit that may be too low to be useful.
plan-gate            = no review; whether it works depends on the plan the CUSTOMER pays for.
paid-plan            = no review; you pay the provider for a tier that includes it.
review-discretionary = reviewed case by case, with the provider saying it is unlikely to approve without a strong justification.
distribution-limited = no review to pass; the provider does not allow it for publicly distributed apps at all.
platform-review      = a review that a normal app can actually pass.
third-party-audit    = a review plus an independent security assessment.
per-customer-admin   = each customer's own administrator decides.
Do not label a scope "platform-review" or "third-party-audit" unless the
provider actually runs one. If a scope merely works slowly, or merely needs the
customer on a particular plan, say that instead.

Rules you must follow:
- "actor" is "you" for anything needing a human in a developer portal, "provider" for waiting on them, "agent" only for research or checks software can do.
- Keep the two clocks separate. first_connection is you connecting your own account. public_launch is an arbitrary stranger connecting.
- If the provider has no review at all, say so plainly rather than inventing one.
- If the provider charges YOU for connections or API volume, that is "paid-plan", and the price belongs in "cost" and in "trigger".
- Where documentation does not state a figure, write "Not stated" rather than estimating.
`;

export async function generateGuide(query, update) {
  const backend = await getBackend();
  if (!backend || !backend.ok) {
    throw new Error((backend && backend.reason) || "No model backend is reachable from this page.");
  }

  // ---- Stage 1: resolve, and check the managed directory locally ----
  update("resolve", "run", "Checking the Composio managed OAuth directory snapshot");
  const managed = await managedList();
  const needle = slugify(query).replace(/-/g, "");
  const hit = (managed.toolkits || []).find(function (t) {
    const a = slugify(t).replace(/-/g, "");
    return a === needle || a.startsWith(needle) || needle.startsWith(a);
  });

  let resolved;
  try {
    resolved = await backend.json(
      "A developer building an AI agent wants to connect user accounts for this app: \"" + query + "\".\n\n" +
      "Search the web and identify the provider. Return ONLY JSON:\n" +
      '{"name":"canonical product name","company":"...","website":"https://...",' +
      '"developer_docs_url":"https://... the OAuth or API docs landing page, or null",' +
      '"supports_oauth":true,"auth_summary":"one sentence on how third parties authenticate users",' +
      '"likely_gate":"one sentence on what, if anything, stands between registering an app and arbitrary users connecting",' +
      '"sources":[{"url":"https://...","title":"..."}]}\n\n' +
      "Never invent a URL. If you are not confident the app supports OAuth for third-party developers, set supports_oauth to false.",
      { webSearch: true, modelTier: "default" }
    );
  } catch (e) {
    update("resolve", "fail", String(e.message || e));
    throw new Error("Could not identify that app: " + (e.message || e));
  }

  if (!resolved || !resolved.name) {
    update("resolve", "fail", "No provider matched");
    throw new Error("Could not work out which app that is. Try the full name or its website.");
  }

  update("resolve", "done",
    resolved.name +
    (hit ? "\nIn Composio's managed OAuth directory as \"" + hit + "\", so you may not need your own app."
         : "\nNot in the managed directory snapshot, so you likely need to register your own app.") +
    (resolved.supports_oauth === false ? "\nWarning: this provider may not offer OAuth to third-party developers." : "") +
    "\nResearching via " + backend.label + ".");

  // ---- Stage 2: extract the full guide ----
  update("search", "run", "Reading " + resolved.name + " developer documentation");
  update("extract", "run", "");

  let draft;
  try {
    draft = await backend.json(
      "You are researching what a developer must do to create an OAuth app with " + resolved.name +
      " and get it to the point where arbitrary end users can connect their own " + resolved.name + " accounts to a third-party AI agent.\n\n" +
      "Known: website " + (resolved.website || "unknown") + ", docs " + (resolved.developer_docs_url || "unknown") + ".\n" +
      "Context: " + (resolved.likely_gate || "") + "\n\n" +
      "Search the web for that provider's OWN documentation and answer these questions before writing:\n" +
      "1. Where exactly do you register the OAuth app, and what fields are required?\n" +
      "2. Is there any review, verification, approval or marketplace listing required before users outside your own organization can authorize it? Quote the policy if you find it.\n" +
      "3. Is there a cap on how many users can connect before approval is required? Caps like this are the single most useful fact and are usually buried.\n" +
      "4. Which scopes or permissions escalate the review, need extra justification, or require the customer's administrator?\n" +
      "5. Redirect URI rules, token lifetimes, refresh token rotation, rate limits.\n" +
      "6. What can a developer ship today without waiting, and what is the ceiling on that?\n" +
      "7. Does the provider publish anywhere how long its review takes? If you cannot find a published figure, say so; do not substitute what users report.\n\n" +
      SHAPE,
      { webSearch: true, modelTier: "complex" }
    );
  } catch (e) {
    update("search", "fail", String(e.message || e));
    update("extract", "fail", "");
    throw new Error("The research pass failed: " + (e.message || e));
  }

  if (!draft || typeof draft !== "object") {
    update("extract", "fail", "The research pass returned nothing usable");
    throw new Error("The research pass returned nothing usable for that app.");
  }

  const srcCount = (draft.sources && draft.sources.length) || 0;
  update("search", "done", srcCount ? srcCount + " source" + (srcCount === 1 ? "" : "s") + " cited" : "No sources returned, which lowers confidence sharply");
  update("extract", "done",
    "Tier " + (draft.tier || "?") + ", gate: " + (draft.gate || "unknown") +
    "\nRunway: " + ((draft.runway || {}).class || "not stated, will be derived") +
    "\nFirst connection: " + (((draft.time || {}).first_connection || {}).value || "?") +
    "\nPublic launch: " + (((draft.time || {}).public_launch || {}).value || "?"));

  // ---- Stage 3: adversarial verification ----
  update("verify", "run", "Challenging the draft against its own sources");

  let audit;
  try {
    audit = await backend.json(
      "Below is a draft guide about creating an OAuth app with " + resolved.name + ", written by another agent from web search.\n\n" +
      "Your job is to attack it, not to improve it. For each specific factual claim, decide whether a provider document plainly supports it or whether it is a plausible guess. Be strict. Numbers of days, prices, user caps and review turnaround times are the claims most often invented, so scrutinise those hardest.\n\n" +
      "Check one thing in particular: if the draft claims a review turnaround, does the provider actually publish that figure, or is it something users report? If it is not published by the provider, say so explicitly in unverified.\n\n" +
      "You may search the web to check.\n\n" +
      "DRAFT:\n" + JSON.stringify(draft).slice(0, 14000) + "\n\n" +
      "Return ONLY JSON:\n" +
      '{"level":"docs-verified | partial | agent-draft",' +
      '"tested":["claims a provider document plainly supports, each naming the claim"],' +
      '"unverified":["claims the sources do not support, figures that look estimated, and anything important the draft does not cover"],' +
      '"corrections":["any claim you believe is wrong, with what it should say"],' +
      '"tier_challenge":"if the tier looks wrong, say what it should be and why, else null"}\n\n' +
      'Use "agent-draft" as the level unless provider documentation was clearly quoted. Most live drafts deserve "agent-draft" or "partial".',
      { webSearch: true, modelTier: "complex" }
    );
  } catch (e) {
    audit = { level: "agent-draft", tested: [], unverified: ["The verification pass itself failed: " + (e.message || e) + ". Treat the whole guide as unchecked."], corrections: [] };
  }
  if (!audit || typeof audit !== "object") {
    audit = { level: "agent-draft", tested: [], unverified: ["The verification pass returned nothing usable, so nothing here has been challenged."], corrections: [] };
  }

  const unverified = []
    .concat(audit.unverified || [])
    .concat((audit.corrections || []).map(function (c) { return "Possible error flagged on review: " + c; }))
    .concat(audit.tier_challenge ? ["Difficulty rating challenged on review: " + audit.tier_challenge] : []);

  update("verify", "done",
    "Confidence: " + (audit.level || "agent-draft") +
    "\n" + ((audit.tested || []).length) + " claims supported, " + unverified.length + " flagged");

  // ---- Stage 4: assemble, shape-checking everything the model produced ----
  update("render", "run", "");

  const composioNote = hit
    ? "Listed in Composio's managed OAuth app directory as \"" + hit + "\" in the snapshot taken on " +
      (managed.captured || "an unknown date") +
      ", so Composio can provide the OAuth app and you may not need to register one. Confirm against the live toolkit API before relying on it."
    : "Not found in the managed OAuth directory snapshot taken on " + (managed.captured || "an unknown date") +
      ", so you probably need to register your own OAuth app. The directory changes, so confirm with GET https://backend.composio.dev/api/v3.1/toolkits/" +
      slugify(resolved.name).replace(/-/g, "") + " and read composio_managed_auth_schemes.";

  const result = normalizeGenerated(draft, {
    slug: "gen-" + slugify(resolved.name),
    name: resolved.name,
    website: resolved.website || draft.website,
    composio: { toolkit: hit || null, managed: !!hit, note: composioNote },
    extraSources: resolved.sources,
    evidence: {
      level: audit.level,
      tested: audit.tested,
      unverified: unverified.length ? unverified : ["The verification pass flagged nothing specific, which is not the same as the guide being correct."]
    }
  });

  // A ragged response is worth saying out loud rather than quietly patching.
  if (result.dropped.length) {
    result.guide.evidence.unverified.unshift(
      "The model's output was malformed in " + result.dropped.length + " place" +
      (result.dropped.length === 1 ? "" : "s") + " (" + result.dropped.join(", ") +
      ") and was repaired automatically. Treat this guide with extra suspicion.");
  }

  update("render", "done", result.dropped.length
    ? "Guide ready, with " + result.dropped.length + " field(s) repaired"
    : "Guide ready");
  return result.guide;
}
