// Live guide generation.
//
// Three separate passes, deliberately. The extractor is optimistic by nature, so
// a second model call is given the draft and asked to attack it: which claims do
// the sources actually support, and which are plausible guesses. The evidence
// panel on a generated guide comes from that pass, not from the writer.
//
// Everything the model returns is untrusted text. app.js inserts it with
// textContent and links only https URLs.

let MANAGED = null;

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

async function getSampler() {
  if (!window.claude || typeof window.claude.use !== "function") return null;
  try { return await window.claude.use("sample"); } catch (e) { return null; }
}

export async function agentAvailable() {
  const sample = await getSampler();
  if (!sample) {
    return { ok: false, reason: "This page cannot reach Claude from here, which happens when the page is opened outside claude.ai or when the capability has not been granted." };
  }
  try {
    const limits = await sample.limits();
    if (!limits || !limits.webSearch) {
      return { ok: false, reason: "Claude is reachable but web search is not available to this viewer, and a guide written without sources would not be worth reading." };
    }
  } catch (e) {
    return { ok: false, reason: "Could not read this viewer's Claude limits: " + (e.message || e) };
  }
  return { ok: true };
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
  "gate": "none | soft-cap | platform-review | third-party-audit | per-customer-admin",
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
    { "band": "...", "scopes": ["..."], "unlocks": "...", "consequence": "...", "tier": 1 }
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

Tier means:
1 = register and go, no review, no user cap.
2 = real users can connect now but a hard ceiling, a user cap or a warning banner forces a review later.
3 = users outside your own account cannot connect until a review passes.
4 = a review plus a third-party security assessment, a real cost, or an annual renewal.

Rules you must follow:
- "actor" is "you" for anything needing a human in a developer portal, "provider" for waiting on them, "agent" only for research or checks software can do.
- Keep the two clocks separate. first_connection is you connecting your own account. public_launch is an arbitrary stranger connecting.
- If the provider has no review at all, say so plainly rather than inventing one.
- Where documentation does not state a figure, write "Not stated" rather than estimating.
`;

export async function generateGuide(query, update) {
  const sample = await getSampler();
  if (!sample) throw new Error("Claude is not reachable from this page.");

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
    resolved = await sample.json(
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
    (resolved.supports_oauth === false ? "\nWarning: this provider may not offer OAuth to third-party developers." : ""));

  // ---- Stage 2: extract the full guide ----
  update("search", "run", "Reading " + resolved.name + " developer documentation");
  update("extract", "run", "");

  let draft;
  try {
    draft = await sample.json(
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
      "6. What can a developer ship today without waiting, and what is the ceiling on that?\n\n" +
      SHAPE,
      { webSearch: true, modelTier: "complex" }
    );
  } catch (e) {
    update("search", "fail", String(e.message || e));
    update("extract", "fail", "");
    throw new Error("The research pass failed: " + (e.message || e));
  }

  const srcCount = (draft && draft.sources && draft.sources.length) || 0;
  update("search", "done", srcCount ? srcCount + " source" + (srcCount === 1 ? "" : "s") + " cited" : "No sources returned, which lowers confidence sharply");
  update("extract", "done",
    "Tier " + (draft.tier || "?") + ", gate: " + (draft.gate || "unknown") +
    "\nFirst connection: " + (((draft.time || {}).first_connection || {}).value || "?") +
    "\nPublic launch: " + (((draft.time || {}).public_launch || {}).value || "?"));

  // ---- Stage 3: adversarial verification ----
  update("verify", "run", "Challenging the draft against its own sources");

  let audit;
  try {
    audit = await sample.json(
      "Below is a draft guide about creating an OAuth app with " + resolved.name + ", written by another agent from web search.\n\n" +
      "Your job is to attack it, not to improve it. For each specific factual claim, decide whether a provider document plainly supports it or whether it is a plausible guess. Be strict. Numbers of days, prices, user caps and review turnaround times are the claims most often invented, so scrutinise those hardest.\n\n" +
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

  const unverified = []
    .concat(audit.unverified || [])
    .concat((audit.corrections || []).map(function (c) { return "Possible error flagged on review: " + c; }))
    .concat(audit.tier_challenge ? ["Difficulty rating challenged on review: " + audit.tier_challenge] : []);

  update("verify", "done",
    "Confidence: " + (audit.level || "agent-draft") +
    "\n" + (audit.tested || []).length + " claims supported, " + unverified.length + " flagged");

  // ---- Stage 4: assemble ----
  update("render", "run", "");

  const guide = {
    slug: "gen-" + slugify(resolved.name),
    name: resolved.name,
    website: resolved.website || draft.website || null,
    category: draft.category || "Other",
    composio: {
      toolkit: hit ? hit : null,
      managed: !!hit,
      note: hit
        ? "Listed in Composio's managed OAuth app directory as \"" + hit + "\" in the snapshot taken on " +
          (managed.captured || "an unknown date") +
          ", so Composio can provide the OAuth app and you may not need to register one. Confirm against the live toolkit API before relying on it."
        : "Not found in the managed OAuth directory snapshot taken on " + (managed.captured || "an unknown date") +
          ", so you probably need to register your own OAuth app. The directory changes, so confirm with GET https://backend.composio.dev/api/v3.1/toolkits/" +
          slugify(resolved.name).replace(/-/g, "") + " and read composio_managed_auth_schemes."
    },
    tier: Number(draft.tier) >= 1 && Number(draft.tier) <= 4 ? Number(draft.tier) : 2,
    gate: draft.gate || "none",
    verdict: draft.verdict || "",
    headline: draft.headline || {},
    time: draft.time || {},
    prereqs: draft.prereqs || [],
    scope_ladder: draft.scope_ladder || [],
    steps: draft.steps || [],
    blockers: draft.blockers || [],
    ship_today: draft.ship_today || null,
    watch_out: draft.watch_out || [],
    tokens: draft.tokens || {},
    rate_limits: draft.rate_limits || "Not stated",
    sources: ([]).concat(draft.sources || [], resolved.sources || [])
      .filter(function (s) { return s && typeof s.url === "string" && s.url.startsWith("https://"); })
      .filter(function (s, i, a) { return a.findIndex(function (x) { return x.url === s.url; }) === i; })
      .slice(0, 14),
    evidence: {
      level: ["docs-verified", "partial", "agent-draft"].includes(audit.level) ? audit.level : "agent-draft",
      tested: audit.tested || [],
      unverified: unverified.length ? unverified : ["The verification pass flagged nothing specific, which is not the same as the guide being correct."]
    },
    generated: "agent",
    updated: new Date().toISOString().slice(0, 10)
  };

  update("render", "done", "Guide ready");
  return guide;
}
