// OAuth Runway: router and rendering.
// All guide text is inserted with textContent. Agent-generated guides are
// treated as untrusted: nothing from them is ever assigned to innerHTML.

import { generateGuide, agentAvailable } from "./agent.js";

const DRAFT_KEY = "oauth-runway-drafts-v1";

// The research agent uses the artifact runtime's Claude access, so live
// generation only runs on the claude.ai copy. Static hosts get a pointer.
const ARTIFACT_URL = "https://claude.ai/artifact/TkdY1dJZSVYQH5SPB47ULp";

const TIERS = {
  1: { label: "T1 OPEN", name: "Open", blurb: "Register and go. No review, no cap on how many users can connect." },
  2: { label: "T2 CAPPED", name: "Capped", blurb: "Real users can connect today, but a hard ceiling or a warning forces a review later." },
  3: { label: "T3 REVIEW", name: "Review first", blurb: "Users outside your own account cannot connect until a review passes." },
  4: { label: "T4 AUDIT", name: "Audit", blurb: "A review plus a third-party security assessment, a cost, or an annual renewal." }
};

const GATES = {
  "none": "No gate",
  "soft-cap": "User cap or warning",
  "platform-review": "Provider review",
  "third-party-audit": "Security assessment",
  "per-customer-admin": "Each customer's admin"
};

let LIBRARY = [];
let loadError = null;

// ---------- tiny DOM helpers ----------

function el(tag, attrs, children) {
  const n = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k === "html") n.innerHTML = v; // only ever called with literals in this file
      else n.setAttribute(k, v);
    }
  }
  for (const c of [].concat(children || [])) {
    if (c === null || c === undefined || c === false) continue;
    n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return n;
}

// Only https links are rendered as links. Anything else becomes plain text.
function safeLink(url, label) {
  const text = label || url || "";
  if (typeof url === "string" && url.startsWith("https://")) {
    return el("a", { href: url, rel: "noopener noreferrer", text });
  }
  return el("span", { text });
}

function chipTier(tier) {
  const t = TIERS[tier] || TIERS[1];
  return el("span", { class: "chip t" + (tier || 1), text: t.label, title: t.blurb });
}

function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

// ---------- data ----------

function readDrafts() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) { return []; }
}

function saveDraft(guide) {
  try {
    const drafts = readDrafts().filter(function (d) { return d.slug !== guide.slug; });
    drafts.unshift(guide);
    localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts.slice(0, 25)));
  } catch (e) { /* storage may be unavailable; the guide still renders */ }
}

function allGuides() { return LIBRARY.concat(readDrafts()); }

function findGuide(slug) {
  return allGuides().find(function (g) { return g.slug === slug; }) || null;
}

async function loadLibrary() {
  try {
    const res = await fetch("data/guides.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    LIBRARY = Array.isArray(data) ? data : (data.guides || []);
  } catch (e) {
    loadError = e.message || String(e);
  }
}

// ---------- index ----------

const filterState = { tier: "all", managed: "all", q: "" };

function renderIndex(view) {
  const thesis = el("section", { class: "thesis" }, [
    el("h1", { text: "Two clocks decide your launch date" }),
    el("p", {}, [
      "Before your users can connect an app, you may need your own OAuth app with that provider. The question developers actually ask is not how to fill in the form. It is ",
      el("strong", { text: "whether anything stands between registering and real users connecting" }),
      ", and how long that takes."
    ]),
    el("p", {}, [
      "So every guide here reports two separate times. Most documentation blurs them into one, which is why setup estimates are wrong so often."
    ]),
    el("div", { class: "clocks" }, [
      el("div", { class: "clock" }, [
        el("span", { class: "k", text: "Clock one" }),
        el("span", { class: "v", text: "Time to your first working connection. Usually minutes to an hour." })
      ]),
      el("div", { class: "clock" }, [
        el("span", { class: "k", text: "Clock two" }),
        el("span", { class: "v", text: "Time until arbitrary users can connect. Minutes, or months." })
      ]),
      el("div", { class: "clock" }, [
        el("span", { class: "k", text: "The variable" }),
        el("span", { class: "v", text: "Scope. The same provider can be either clock depending on what you ask for." })
      ])
    ])
  ]);
  view.appendChild(thesis);

  if (loadError) {
    view.appendChild(el("div", { class: "notice" }, [
      el("b", { text: "The guide library did not load. " }),
      "Fetching data/guides.json failed with: " + loadError + ". The generator below still works."
    ]));
  }

  // toolbar
  const sel = el("select", { "aria-label": "Filter by difficulty tier" });
  sel.appendChild(el("option", { value: "all", text: "All tiers" }));
  for (const k of Object.keys(TIERS)) {
    sel.appendChild(el("option", { value: k, text: "T" + k + " " + TIERS[k].name }));
  }
  sel.value = filterState.tier;
  sel.addEventListener("change", function () { filterState.tier = sel.value; paint(); });

  const msel = el("select", { "aria-label": "Filter by Composio managed auth" }, [
    el("option", { value: "all", text: "Managed or not" }),
    el("option", { value: "yes", text: "Composio manages it" }),
    el("option", { value: "no", text: "Bring your own app" })
  ]);
  msel.value = filterState.managed;
  msel.addEventListener("change", function () { filterState.managed = msel.value; paint(); });

  const q = el("input", { type: "text", placeholder: "Filter by name", "aria-label": "Filter by name", value: filterState.q });
  q.addEventListener("input", function () { filterState.q = q.value; paint(); });

  const count = el("span", { class: "count" });

  view.appendChild(el("div", { class: "toolbar" }, [
    el("label", { text: "Filter" }), sel, msel, q, count
  ]));

  const scroll = el("div", { class: "index-scroll" });
  view.appendChild(scroll);

  function paint() {
    clear(scroll);
    let rows = allGuides();
    if (filterState.tier !== "all") rows = rows.filter(function (g) { return String(g.tier) === filterState.tier; });
    if (filterState.managed !== "all") {
      const want = filterState.managed === "yes";
      rows = rows.filter(function (g) { return !!(g.composio && g.composio.managed) === want; });
    }
    if (filterState.q.trim()) {
      const needle = filterState.q.trim().toLowerCase();
      rows = rows.filter(function (g) { return (g.name || "").toLowerCase().includes(needle); });
    }
    rows.sort(function (a, b) { return (a.tier - b.tier) || (a.name || "").localeCompare(b.name || ""); });

    count.textContent = rows.length + " of " + allGuides().length;

    const table = el("table", { class: "index" });
    const cg = el("colgroup");
    ["c-prov", "c-diff", "c-gate", "c-t1", "c-t2", "c-mg"].forEach(function (c) {
      cg.appendChild(el("col", { class: c }));
    });
    table.appendChild(cg);
    const thead = el("thead", {}, [el("tr", {}, [
      el("th", { text: "Provider" }),
      el("th", { text: "Difficulty" }),
      el("th", { text: "What gates you" }),
      el("th", { text: "To first connection" }),
      el("th", { text: "To public launch" }),
      el("th", { text: "Composio" })
    ])]);
    table.appendChild(thead);

    const tbody = el("tbody");
    if (!rows.length) {
      tbody.appendChild(el("tr", {}, [el("td", { colspan: "6", text: "Nothing matches that filter." })]));
    }
    for (const g of rows) {
      const head = g.headline || {};
      tbody.appendChild(el("tr", {}, [
        el("td", {}, [
          el("div", { class: "pname" }, [el("a", { href: "#" + g.slug, text: g.name || g.slug })]),
          el("div", { class: "pcat" }, [
            g.category || "",
            g.generated === "agent" ? el("span", { class: "chip gen", text: "AGENT DRAFT", style: "margin-left:6px" }) : null
          ])
        ]),
        el("td", {}, [chipTier(g.tier)]),
        el("td", {}, [el("span", { class: "gate", text: GATES[g.gate] || g.gate || "" })]),
        el("td", {}, [el("span", { class: "tnum", text: head.to_test_connection || "" })]),
        el("td", {}, [el("span", { class: "tnum", text: head.to_public_launch || "" })]),
        el("td", {}, [
          g.composio && g.composio.managed
            ? el("span", { class: "chip managed", text: "MANAGED", title: "Composio provides the OAuth app, so you may not need to register one at all." })
            : el("span", { class: "chip byo", text: "BRING YOUR OWN", title: "No Composio-managed OAuth app, so you must register your own." })
        ])
      ]));
    }
    table.appendChild(tbody);
    scroll.appendChild(table);

    // Markdown export for the whole index
    const exportRows = rows.map(function (g) {
      return {
        "Provider": g.name || g.slug,
        "Difficulty": (TIERS[g.tier] || {}).label || "",
        "What gates you": GATES[g.gate] || g.gate || "",
        "To first connection": (g.headline || {}).to_test_connection || "",
        "To public launch": (g.headline || {}).to_public_launch || "",
        "Composio managed": g.composio && g.composio.managed ? "yes" : "no",
        "Verdict": g.verdict || ""
      };
    });
    window.__exportRows = exportRows;
  }

  paint();

  addEventListener("claude:export", function (e) {
    if (window.__exportRows) e.detail.setRows("table.index", window.__exportRows);
  }, { once: true });
}

// ---------- dossier ----------

function renderGuide(view, g) {
  view.appendChild(el("a", { class: "back", href: "#index", text: "\u2190 All providers" }));

  const grid = el("div", { class: "dossier" });
  const main = el("div");
  const rail = el("aside", { class: "rail" });

  // head
  const dmeta = el("div", { class: "dmeta" }, [
    chipTier(g.tier),
    el("span", { text: GATES[g.gate] || g.gate || "" }),
    g.website ? safeLink(g.website, new URL(g.website).hostname) : null,
    g.updated ? el("span", { text: "Researched " + g.updated }) : null
  ]);
  main.appendChild(el("div", { class: "dhead" }, [
    el("h1", { text: g.name || g.slug }),
    dmeta
  ]));

  if (g.generated === "agent") {
    main.appendChild(el("div", { class: "draft-banner" }, [
      el("b", { text: "Agent draft. " }),
      "This guide was written by an agent from a live web search a moment ago. Nobody has checked it against the provider's portal. Treat every number as a lead to verify, not a fact, and follow the sources before you plan around it."
    ]));
  }

  // verdict
  main.appendChild(el("div", { class: "verdict" }, [
    el("span", { class: "lab", text: "The short answer" }),
    el("span", { text: g.verdict || "" })
  ]));

  // managed note
  if (g.composio) {
    main.appendChild(el("div", { class: "managed-note" }, [
      el("span", {
        class: "lab",
        text: g.composio.managed
          ? "You may not need your own OAuth app here"
          : "You need your own OAuth app here"
      }),
      el("span", { text: g.composio.note || "" })
    ]));
  }

  // two clocks
  const t = g.time || {};
  main.appendChild(el("section", { class: "block" }, [
    el("h2", {}, ["Time and effort", el("span", { class: "hint", text: "the two clocks, kept apart" })]),
    el("div", { class: "twoclock" }, [
      el("div", { class: "tc" }, [
        el("span", { class: "k", text: "To your first working connection" }),
        el("div", { class: "big", text: (t.first_connection || {}).value || "Unknown" }),
        el("div", { class: "note", text: (t.first_connection || {}).note || "" })
      ]),
      el("div", { class: "tc" }, [
        el("span", { class: "k", text: "Until arbitrary users can connect" }),
        el("div", { class: "big", text: (t.public_launch || {}).value || "Unknown" }),
        el("div", { class: "note", text: (t.public_launch || {}).note || "" })
      ]),
      el("div", { class: "tc" }, [
        el("span", { class: "k", text: "Cost" }),
        el("div", { class: "big", text: (g.headline || {}).cost || "Not stated" }),
        el("div", { class: "note", text: (g.headline || {}).review ? "Review: " + g.headline.review : "" })
      ])
    ])
  ]));

  // ship today
  if (g.ship_today) {
    main.appendChild(el("section", { class: "block" }, [
      el("h2", {}, ["What you can ship today"]),
      el("div", { class: "ship" }, [
        el("p", { text: g.ship_today.strategy || "" }),
        el("div", { class: "ceiling" }, [el("b", { text: "Ceiling: " }), g.ship_today.ceiling || ""])
      ])
    ]));
  }

  // prerequisites
  if (g.prereqs && g.prereqs.length) {
    main.appendChild(el("section", { class: "block" }, [
      el("h2", {}, ["Before you start"]),
      el("ul", { class: "plain" }, g.prereqs.map(function (p) { return el("li", { text: p }); }))
    ]));
  }

  // scope ladder
  if (g.scope_ladder && g.scope_ladder.length) {
    main.appendChild(el("section", { class: "block" }, [
      el("h2", {}, ["Scope ladder", el("span", { class: "hint", text: "what you ask for decides the difficulty" })]),
      el("div", { class: "ladder" }, g.scope_ladder.map(function (r) {
        return el("div", { class: "rung" }, [
          el("div", { class: "band" }, [
            el("div", { text: r.band || "" }),
            r.tier ? chipTier(r.tier) : null
          ]),
          el("div", {}, [
            el("div", {}, (r.scopes || []).map(function (s) { return el("code", { text: s }); })),
            el("div", { class: "unlocks", text: r.unlocks || "" }),
            el("div", { class: "conseq", text: r.consequence || "" })
          ])
        ]);
      }))
    ]));
  }

  // steps
  if (g.steps && g.steps.length) {
    main.appendChild(el("section", { class: "block" }, [
      el("h2", {}, ["Steps", el("span", { class: "hint", text: "who does each one" })]),
      el("div", { class: "steps" }, g.steps.map(function (s) {
        const actorText = s.actor === "agent" ? "Agent" : s.actor === "provider" ? "Provider" : "You";
        return el("div", { class: "step" }, [
          el("span", { class: "actor " + (s.actor || "you"), text: actorText }),
          el("div", {}, [
            el("h3", { text: s.title || "" }),
            el("p", { text: s.detail || "" }),
            s.url ? el("div", {}, [el("span", { class: "go" }, [safeLink(s.url)])]) : null
          ]),
          el("span", { class: "est", text: s.time || "" })
        ]);
      }))
    ]));
  }

  // blockers
  if (g.blockers && g.blockers.length) {
    main.appendChild(el("section", { class: "block" }, [
      el("h2", {}, ["When it breaks", el("span", { class: "hint", text: "symptom, cause, what to do" })]),
      el("div", {}, g.blockers.map(function (b) {
        return el("details", { class: "blocker" }, [
          el("summary", { text: b.symptom || "" }),
          el("div", { class: "body" }, [
            el("span", { class: "k", text: "Why it happens" }),
            el("div", { text: b.cause || "" }),
            el("span", { class: "k", text: "What to do" }),
            el("div", { text: b.fix || "" })
          ])
        ]);
      }))
    ]));
  }

  // watch out
  if (g.watch_out && g.watch_out.length) {
    main.appendChild(el("section", { class: "block" }, [
      el("h2", {}, ["Things that catch people out"]),
      el("ul", { class: "plain" }, g.watch_out.map(function (w) { return el("li", { text: w }); }))
    ]));
  }

  // copy button
  const copyBtn = el("button", { class: "btn", text: "Copy this guide as Markdown" });
  copyBtn.addEventListener("click", async function () {
    try {
      await navigator.clipboard.writeText(toMarkdown(g));
      copyBtn.textContent = "Copied";
      setTimeout(function () { copyBtn.textContent = "Copy this guide as Markdown"; }, 2000);
    } catch (e) {
      copyBtn.textContent = "Could not copy, your browser blocked it";
    }
  });
  main.appendChild(el("section", { class: "block" }, [
    el("h2", {}, ["Share it"]),
    el("p", { style: "margin:0 0 10px;font-size:14px;color:var(--muted)", text: "Paste it into a ticket, a pull request description or a channel so the rest of your team sees the same timeline." }),
    copyBtn
  ]));

  // ---------- rail ----------

  const ev = g.evidence || {};
  const evCard = el("div", { class: "card" }, [
    el("h3", { text: "Evidence" }),
    el("span", { class: "ev-level " + (ev.level || "partial"), text: (ev.level || "partial").replace(/-/g, " ") })
  ]);
  if (ev.tested && ev.tested.length) {
    evCard.appendChild(el("div", { class: "ev-h", text: "Checked directly" }));
    evCard.appendChild(el("ul", {}, ev.tested.map(function (x) { return el("li", { text: x }); })));
  }
  if (ev.unverified && ev.unverified.length) {
    evCard.appendChild(el("div", { class: "ev-h", text: "Could not verify" }));
    evCard.appendChild(el("ul", {}, ev.unverified.map(function (x) { return el("li", { text: x }); })));
  }
  rail.appendChild(evCard);

  const tok = g.tokens || {};
  rail.appendChild(el("div", { class: "card" }, [
    el("h3", { text: "Tokens and limits" }),
    el("div", { class: "kv" }, [
      el("div", {}, [el("span", { class: "k", text: "Access token" }), tok.access || "Not stated"]),
      el("div", {}, [el("span", { class: "k", text: "Refresh token" }), tok.refresh || "Not stated"]),
      el("div", {}, [el("span", { class: "k", text: "Rotation" }), tok.rotation || "Not stated"]),
      el("div", {}, [el("span", { class: "k", text: "Rate limits" }), g.rate_limits || "Not stated"])
    ])
  ]));

  if (g.sources && g.sources.length) {
    rail.appendChild(el("div", { class: "card" }, [
      el("h3", { text: "Sources (" + g.sources.length + ")" }),
      el("div", {}, g.sources.map(function (s) {
        return el("div", { class: "src" }, [
          el("span", { class: "kind", text: (s.kind || "source") + (s.read ? " \u00b7 read " + s.read : "") }),
          safeLink(s.url, s.title || s.url)
        ]);
      }))
    ]));
  }

  grid.appendChild(main);
  grid.appendChild(rail);
  view.appendChild(grid);
}

function toMarkdown(g) {
  const L = [];
  const tier = TIERS[g.tier] || {};
  L.push("# " + (g.name || g.slug) + ": OAuth app setup");
  L.push("");
  L.push("**Difficulty:** " + (tier.label || "") + " (" + (tier.name || "") + ")  ");
  L.push("**What gates you:** " + (GATES[g.gate] || g.gate || "") + "  ");
  L.push("**To first working connection:** " + ((g.time || {}).first_connection || {}).value + "  ");
  L.push("**Until arbitrary users can connect:** " + ((g.time || {}).public_launch || {}).value + "  ");
  L.push("**Cost:** " + ((g.headline || {}).cost || "Not stated"));
  L.push("");
  L.push("> " + (g.verdict || ""));
  L.push("");
  if (g.composio) {
    L.push("## Do you need your own OAuth app?");
    L.push(g.composio.managed
      ? "Composio provides a managed OAuth app for this provider. " + (g.composio.note || "")
      : "No Composio-managed OAuth app. " + (g.composio.note || ""));
    L.push("");
  }
  if (g.ship_today) {
    L.push("## What you can ship today");
    L.push(g.ship_today.strategy || "");
    L.push("");
    L.push("**Ceiling:** " + (g.ship_today.ceiling || ""));
    L.push("");
  }
  if (g.prereqs && g.prereqs.length) {
    L.push("## Before you start");
    g.prereqs.forEach(function (p) { L.push("- " + p); });
    L.push("");
  }
  if (g.scope_ladder && g.scope_ladder.length) {
    L.push("## Scope ladder");
    g.scope_ladder.forEach(function (r) {
      L.push("### " + (r.band || "") + (r.tier ? " (" + (TIERS[r.tier] || {}).label + ")" : ""));
      L.push("`" + (r.scopes || []).join("`, `") + "`");
      L.push("");
      L.push("Unlocks: " + (r.unlocks || ""));
      L.push("");
      L.push("Consequence: " + (r.consequence || ""));
      L.push("");
    });
  }
  if (g.steps && g.steps.length) {
    L.push("## Steps");
    g.steps.forEach(function (s, i) {
      const who = s.actor === "agent" ? "AGENT" : s.actor === "provider" ? "PROVIDER" : "YOU";
      L.push((i + 1) + ". **[" + who + "] " + (s.title || "") + "**" + (s.time ? " _(" + s.time + ")_" : ""));
      L.push("   " + (s.detail || ""));
      if (s.url) L.push("   " + s.url);
    });
    L.push("");
  }
  if (g.blockers && g.blockers.length) {
    L.push("## When it breaks");
    g.blockers.forEach(function (b) {
      L.push("**" + (b.symptom || "") + "**");
      L.push("");
      L.push("- Why: " + (b.cause || ""));
      L.push("- Fix: " + (b.fix || ""));
      L.push("");
    });
  }
  if (g.watch_out && g.watch_out.length) {
    L.push("## Things that catch people out");
    g.watch_out.forEach(function (w) { L.push("- " + w); });
    L.push("");
  }
  const ev = g.evidence || {};
  L.push("## Evidence");
  L.push("Level: " + (ev.level || "partial"));
  if (ev.tested && ev.tested.length) {
    L.push("");
    L.push("Checked directly:");
    ev.tested.forEach(function (x) { L.push("- " + x); });
  }
  if (ev.unverified && ev.unverified.length) {
    L.push("");
    L.push("Could not verify:");
    ev.unverified.forEach(function (x) { L.push("- " + x); });
  }
  if (g.sources && g.sources.length) {
    L.push("");
    L.push("## Sources");
    g.sources.forEach(function (s) { L.push("- [" + (s.title || s.url) + "](" + s.url + ")" + (s.read ? " (read " + s.read + ")" : "")); });
  }
  L.push("");
  L.push("_" + (g.generated === "agent" ? "Agent draft, unverified." : "Researched from provider documentation.") + " Generated by OAuth Runway." + (g.updated ? " " + g.updated + "." : "") + "_");
  return L.join("\n");
}

// ---------- generate ----------

function renderGenerate(view) {
  const wrap = el("section", { class: "gen" });
  wrap.appendChild(el("h1", { text: "Generate a guide for any app" }));
  wrap.appendChild(el("p", { text: "Name an app or paste its website. An agent searches the web for that provider's OAuth documentation, works out what stands between you and real users, and drafts a guide in the same shape as the library ones. It takes about a minute." }));

  const input = el("input", { type: "text", id: "gen-input", placeholder: "Calendly, Intercom, Zendesk, monday.com, https://plaid.com", autocomplete: "off" });
  const go = el("button", { class: "btn btn-primary", text: "Investigate" });
  const form = el("form", { class: "genform" }, [input, go]);
  wrap.appendChild(form);
  wrap.appendChild(el("p", { class: "genhint", text: "The agent can search the web but cannot open your developer portal or sign in anywhere. Everything it produces is labelled as an unverified draft." }));

  const ex = el("div", { class: "examples" });
  ["Calendly", "Intercom", "Zendesk", "Asana", "Plaid", "Twilio", "Monday.com", "Xero"].forEach(function (name) {
    const b = el("button", { type: "button", text: name });
    b.addEventListener("click", function () { input.value = name; form.requestSubmit(); });
    ex.appendChild(b);
  });
  wrap.appendChild(ex);

  const out = el("div");
  wrap.appendChild(out);
  view.appendChild(wrap);

  const drafts = readDrafts();
  if (drafts.length) {
    const list = el("ul", { class: "plain" }, drafts.map(function (d) {
      return el("li", {}, [el("a", { href: "#" + d.slug, text: d.name }), " "]);
    }));
    wrap.appendChild(el("section", { class: "block", style: "margin-top:34px" }, [
      el("h2", {}, ["Guides you generated", el("span", { class: "hint", text: "saved in this browser only" })]),
      list
    ]));
  }

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    const query = input.value.trim();
    if (!query) return;
    go.disabled = true;
    go.textContent = "Working";
    clear(out);

    const pipeline = el("div", { class: "pipeline" });
    out.appendChild(pipeline);
    const stageNodes = {};

    function stage(id, title) {
      const node = el("div", { class: "stage wait" }, [
        el("span", { class: "dot", text: "\u25cb" }),
        el("div", {}, [el("div", { class: "t", text: title }), el("div", { class: "d" })])
      ]);
      stageNodes[id] = node;
      pipeline.appendChild(node);
      return node;
    }

    stage("resolve", "Identify the provider and check Composio's managed list");
    stage("search", "Search the provider's own OAuth and approval documentation");
    stage("extract", "Work out the gate, the two clocks and the scope ladder");
    stage("verify", "Mark what the sources support and what they do not");
    stage("render", "Draft the guide");

    function update(id, state, detail) {
      const n = stageNodes[id];
      if (!n) return;
      n.className = "stage " + state;
      n.querySelector(".dot").textContent =
        state === "done" ? "\u25cf" : state === "run" ? "\u25d0" : state === "fail" ? "\u00d7" : "\u25cb";
      if (detail !== undefined) n.querySelector(".d").textContent = detail;
    }

    try {
      const guide = await generateGuide(query, update);
      saveDraft(guide);
      location.hash = "#" + guide.slug;
    } catch (err) {
      out.appendChild(el("div", { class: "notice" }, [
        el("b", { text: "The agent could not finish. " }),
        String((err && err.message) || err)
      ]));
      go.disabled = false;
      go.textContent = "Investigate";
    }
  });

  // Tell the viewer up front if the agent cannot run here.
  agentAvailable().then(function (status) {
    if (status.ok) return;
    out.appendChild(el("div", { class: "notice" }, [
      el("b", { text: "Live generation is not available in this view. " }),
      status.reason,
      " Every library guide still works here. To watch the agent research an app live, open the hosted copy on claude.ai: ",
      el("a", { href: ARTIFACT_URL, rel: "noopener noreferrer", text: ARTIFACT_URL })
    ]));
    go.disabled = true;
  });
}

// ---------- method ----------

function renderMethod(view) {
  const wrap = el("section", { class: "gen" });
  wrap.appendChild(el("h1", { text: "How these guides were made, and what to distrust" }));

  wrap.appendChild(el("section", { class: "block", style: "margin-top:24px" }, [
    el("h2", {}, ["The product decision"]),
    el("p", { style: "margin:0 0 12px", text: "A list of setup steps is not what a developer is missing. Provider documentation already has those. What is missing is a straight answer to: can I launch next week, and if not, what exactly is in the way." }),
    el("p", { style: "margin:0 0 12px", text: "So each guide is built around four things that normal documentation does not put together. First, whether you need your own OAuth app at all, since Composio provides a managed one for 159 toolkits. Second, the two clocks, kept apart. Third, a scope ladder, because the same provider can be a fifteen minute job or an annual audit depending on what you request. Fourth, what you can ship today and where the ceiling is." })
  ]));

  wrap.appendChild(el("section", { class: "block" }, [
    el("h2", {}, ["The tier model"]),
    el("div", { class: "ladder" }, Object.keys(TIERS).map(function (k) {
      return el("div", { class: "rung" }, [
        el("div", { class: "band" }, [chipTier(Number(k))]),
        el("div", {}, [
          el("div", { class: "unlocks", text: TIERS[k].name }),
          el("div", { class: "conseq", text: TIERS[k].blurb })
        ])
      ]);
    }))
  ]));

  wrap.appendChild(el("section", { class: "block" }, [
    el("h2", {}, ["Two kinds of guide, labelled differently"]),
    el("p", { style: "margin:0 0 12px", text: "Library guides were researched by agents that fetched and read the provider's own documentation pages, with the facts quoted back and cross-checked. They carry an evidence panel listing what was read directly and what could not be confirmed." }),
    el("p", { style: "margin:0", text: "Generated guides are produced live in your browser by an agent with web search. It cannot open a specific URL on demand, cannot sign in to a developer portal, and cannot attempt the setup. Those guides are banner-marked as unverified drafts, and the evidence panel says so. The distinction is deliberate: a guide that looks authoritative and is not is worse than no guide." })
  ]));

  wrap.appendChild(el("section", { class: "block" }, [
    el("h2", {}, ["What the research actually turned up"]),
    el("ul", { class: "plain" }, [
      el("li", { text: "Several of the most-cited documentation URLs for this topic are dead. Google's basic-verification page returns 404 and its publishing-status support article now serves a different page. HubSpot's two main OAuth URLs serve legacy content for a product that can no longer be created. Zoom's rate limits page returns 404." }),
      el("li", { text: "Two providers could not be read at all by automated fetching: Intuit QuickBooks serves a JavaScript shell, and Salesforce's developer docs returned 403. Both are marked as unverified rather than filled in from memory." }),
      el("li", { text: "The assumption that an unlisted app skips review is false on Shopify, where the help documentation states that both listed and unlisted public apps undergo review." }),
      el("li", { text: "The hardest numbers are the ones nobody documents on the setup page: Dropbox freezes new links two weeks after your fiftieth user, Google's 100-user cap is for the lifetime of the project and cannot be reset, and Slack will not let you submit to its Marketplace until ten workspaces already use your app." })
    ])
  ]));

  view.appendChild(wrap);
}

// ---------- router ----------

function route() {
  const view = document.getElementById("view");
  clear(view);
  const hash = (location.hash || "").replace(/^#/, "");

  document.querySelectorAll("[data-nav]").forEach(function (a) {
    a.classList.toggle("on", a.getAttribute("data-nav") === (hash || "index"));
  });

  if (!hash || hash === "index") { renderIndex(view); }
  else if (hash === "generate") { renderGenerate(view); }
  else if (hash === "method") { renderMethod(view); }
  else {
    const g = findGuide(hash);
    if (g) renderGuide(view, g);
    else {
      view.appendChild(el("section", { class: "gen" }, [
        el("h1", { text: "No guide for that" }),
        el("p", { text: "There is no guide at that address. It may have been generated in a different browser, since generated guides are saved locally." }),
        el("p", { style: "margin-top:14px" }, [el("a", { href: "#index", text: "Back to the library" })])
      ]));
    }
  }
  window.scrollTo(0, 0);
}

addEventListener("hashchange", route);

loadLibrary().then(route);
