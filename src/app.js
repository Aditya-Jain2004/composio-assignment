// OAuth Runway: router and rendering.
// All guide text is inserted with textContent. Agent-generated guides are
// treated as untrusted: nothing from them is ever assigned to innerHTML.

import { generateGuide, agentAvailable } from "./agent.js";
import { triggerPhrase } from "./lib/guide-schema.js";

const DRAFT_KEY = "oauth-runway-drafts-v1";
const PLAN_KEY = "oauth-runway-plan-v1";
const THEME_KEY = "oauth-runway-theme";

// The research agent uses the artifact runtime's Claude access, so live
// generation only runs on the claude.ai copy. Static hosts get a pointer.
const ARTIFACT_URL = "https://claude.ai/artifact/TkdY1dJZSVYQH5SPB47ULp";

// Runway class says what KIND of wait you face. This is the axis you plan on,
// and it is not the same as difficulty: an unpublished review queue is worse to
// plan around than a long published one, because you cannot promise a date
// against a number nobody publishes.
const RUNWAY = {
  "open": {
    label: "OPEN", order: 0, short: "Ships now",
    head: "Nothing stands between registering and arbitrary users connecting."
  },
  "capped": {
    label: "CAPPED", order: 1, short: "Ships now, stops later",
    head: "Real users can connect today. A ceiling or a warning forces a review before you grow."
  },
  "per-customer": {
    label: "PER CUSTOMER", order: 2, short: "Each customer gates itself",
    head: "There is no central review to pass. Each customer's own administrator decides, and no work on your side removes that."
  },
  "review-timed": {
    label: "REVIEW, TIMED", order: 3, short: "Blocked, but countable",
    head: "Blocked until a review passes, and the provider publishes a turnaround you can plan against."
  },
  "review-untimed": {
    label: "REVIEW, UNTIMED", order: 4, short: "Blocked, uncountable",
    head: "Blocked until a review passes, and the provider publishes no turnaround at all."
  }
};
const RUNWAY_ORDER = ["open", "capped", "per-customer", "review-timed", "review-untimed"];

const TIERS = {
  1: { label: "T1 OPEN", name: "Open", blurb: "Register and go. No review, no cap on how many users can connect." },
  2: { label: "T2 CAPPED", name: "Capped", blurb: "Real users can connect today, but a hard ceiling or a warning forces a review later." },
  3: { label: "T3 REVIEW", name: "Review first", blurb: "Users outside your own account cannot connect until a review passes." },
  4: { label: "T4 AUDIT", name: "Audit", blurb: "A review plus a third-party security assessment, a cost, or an annual renewal." }
};

const GATES = {
  "none": "No gate",
  "soft-cap": "User cap or warning",
  "paid-plan": "The provider's own paid plan",
  "platform-review": "Provider review",
  "third-party-audit": "Security assessment",
  "per-customer-admin": "Each customer's admin"
};

// A scope band can be gated by something that does not gate the app. Labelling
// a throttled scope "REVIEW" told readers to wait for an approval that does not
// exist, and labelling a plan-gated scope "REVIEW" pointed them at the wrong
// party entirely: the gate there is the customer's own subscription.
const RUNG_GATES = {
  "none": { label: "NO GATE", blurb: "Nothing stands in the way of requesting this." },
  "soft-cap": { label: "CAPPED", blurb: "Works now, but a documented ceiling applies." },
  "plan-gate": { label: "CUSTOMER'S PLAN", blurb: "No review. Whether this scope works depends on the plan the customer is paying for, and installs fail for accounts below it." },
  "rate-limited": { label: "THROTTLED", blurb: "No review and no cap on who can connect. The scope works, at a rate limit that may be too low to be useful." },
  "paid-plan": { label: "YOUR PAID PLAN", blurb: "No review. You pay the provider for the tier that includes this." },
  "platform-review": { label: "REVIEW", blurb: "A review has to pass before users outside your own account can use this scope." },
  "review-discretionary": { label: "REVIEW, AT DISCRETION", blurb: "Reviewed case by case, with the provider stating it is unlikely to approve this without a strong justification. There is no checklist that guarantees a pass." },
  "third-party-audit": { label: "AUDIT", blurb: "A review plus an independent security assessment, usually with a cost and an annual renewal." },
  "per-customer-admin": { label: "CUSTOMER'S ADMIN", blurb: "Each customer's own administrator decides, separately." },
  "distribution-limited": { label: "NOT FOR PUBLIC APPS", blurb: "No review to pass. The provider restricts this to apps that are not publicly distributed, so a multi-customer integration cannot use it at all." }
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

function hostOf(url) {
  try { return new URL(url).hostname; } catch (e) { return url || ""; }
}

function runwayOf(g) {
  const c = (g.runway && g.runway.class) || "capped";
  return RUNWAY[c] ? c : "capped";
}

function pillRunway(g) {
  const c = runwayOf(g);
  return el("span", { class: "pill " + c, text: RUNWAY[c].label, title: RUNWAY[c].head });
}

// A rung's badge reads from its own gate where it has one, because the tier
// scale alone cannot tell "throttled" from "reviewed" from "needs a paid plan".
function pillRung(r) {
  const g = r && r.gate && RUNG_GATES[r.gate];
  if (g) return el("span", { class: "pill g-" + r.gate, text: g.label, title: g.blurb });
  return pillTier(r && r.tier);
}

function pillTier(tier) {
  const t = TIERS[tier] || TIERS[1];
  return el("span", { class: "pill t" + (tier || 1), text: t.label, title: t.blurb });
}

function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

// ---------- stored state ----------

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch (e) { return fallback; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage may be unavailable */ }
}

function readDrafts() { return readJSON(DRAFT_KEY, []); }
function saveDraft(guide) {
  const drafts = readDrafts().filter(function (d) { return d.slug !== guide.slug; });
  drafts.unshift(guide);
  writeJSON(DRAFT_KEY, drafts.slice(0, 25));
}

function readPlan() { return readJSON(PLAN_KEY, []); }
function inPlan(slug) { return readPlan().indexOf(slug) !== -1; }
function togglePlan(slug) {
  const plan = readPlan();
  const i = plan.indexOf(slug);
  if (i === -1) plan.push(slug); else plan.splice(i, 1);
  writeJSON(PLAN_KEY, plan);
  paintPlanBadge();
  return plan;
}
function clearPlan() { writeJSON(PLAN_KEY, []); paintPlanBadge(); }

function allGuides() { return LIBRARY.concat(readDrafts()); }
function findGuide(slug) {
  return allGuides().find(function (g) { return g.slug === slug; }) || null;
}
function planGuides() {
  const plan = readPlan();
  return plan.map(findGuide).filter(Boolean);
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

function paintPlanBadge() {
  const badge = document.getElementById("plan-count");
  if (!badge) return;
  const n = readPlan().length;
  badge.textContent = n ? String(n) : "";
  badge.style.display = n ? "" : "none";
}

// ---------- index ----------

const filterState = { runway: "all", managed: "all", q: "" };

function renderIndex(view) {
  view.appendChild(el("section", { class: "hero" }, [
    el("h1", { text: "Two clocks decide your launch date" }),
    el("p", {}, [
      "Provider documentation tells you how to fill in the registration form. It almost never tells you ",
      el("strong", { text: "whether anything stands between registering and real users connecting" }),
      ", which is the only question that moves a launch date."
    ]),
    el("p", {}, [
      "So every guide here keeps two times apart: how long until your own first connection works, and how long until anyone can connect. ",
      "Then it says which of five kinds of wait you are facing, because that is what you actually plan around."
    ]),
    el("p", {}, [
      el("strong", { text: "Building against several apps at once? " }),
      "Tick them below and open the planner. It works out which one sets your launch date, which you can start today, and whether Composio's managed apps let you skip the blocker entirely."
    ])
  ]));

  if (loadError) {
    view.appendChild(el("div", { class: "notice" }, [
      el("b", { text: "The guide library did not load. " }),
      "Fetching data/guides.json failed with: " + loadError + ". The generator still works."
    ]));
  }

  // Summary strip doubles as the primary filter.
  const base = allGuides();
  const strip = el("div", { class: "summary" });
  const cells = {};
  RUNWAY_ORDER.forEach(function (c) {
    const n = base.filter(function (g) { return runwayOf(g) === c; }).length;
    const cell = el("button", {
      class: "sumcell " + c, type: "button",
      "aria-pressed": filterState.runway === c ? "true" : "false",
      title: RUNWAY[c].head
    }, [
      el("div", { class: "n", text: String(n) }),
      el("div", { class: "l", text: RUNWAY[c].short })
    ]);
    cell.addEventListener("click", function () {
      filterState.runway = filterState.runway === c ? "all" : c;
      RUNWAY_ORDER.forEach(function (k) {
        cells[k].setAttribute("aria-pressed", filterState.runway === k ? "true" : "false");
      });
      paint();
    });
    cells[c] = cell;
    strip.appendChild(cell);
  });
  view.appendChild(strip);

  // toolbar
  const msel = el("select", { "aria-label": "Filter by Composio managed auth" }, [
    el("option", { value: "all", text: "Managed or not" }),
    el("option", { value: "yes", text: "Composio manages it" }),
    el("option", { value: "no", text: "Bring your own app" })
  ]);
  msel.value = filterState.managed;
  msel.addEventListener("change", function () { filterState.managed = msel.value; paint(); });

  const q = el("input", {
    type: "search", placeholder: "Search names, gates, caveats",
    "aria-label": "Search the library", value: filterState.q
  });
  q.addEventListener("input", function () { filterState.q = q.value; paint(); });

  const count = el("span", { class: "count" });
  view.appendChild(el("div", { class: "toolbar" }, [
    el("span", { class: "lab", text: "Narrow" }), msel, q, count
  ]));

  const rows = el("div", { class: "rows" });
  view.appendChild(rows);

  const bar = el("div", { class: "planbar", hidden: true });
  view.appendChild(bar);

  function paintBar() {
    clear(bar);
    const picked = planGuides();
    if (!picked.length) { bar.hidden = true; return; }
    bar.hidden = false;
    const worst = worstClass(picked);
    bar.appendChild(el("span", { class: "pill " + worst, text: RUNWAY[worst].label }));
    bar.appendChild(el("span", { class: "txt" }, [
      el("b", { text: String(picked.length) }),
      picked.length === 1 ? " app in your stack. " : " apps in your stack. ",
      "Your launch date is set by " + picked.filter(function (g) { return runwayOf(g) === worst; })
        .map(function (g) { return g.name; }).join(", ") + "."
    ]));
    const open = el("a", { class: "btn btn-primary btn-sm", href: "#plan", text: "Open the planner" });
    const drop = el("button", { class: "btn btn-sm", type: "button", text: "Clear" });
    drop.addEventListener("click", function () { clearPlan(); paint(); });
    bar.appendChild(el("span", { class: "sp" }, [open, drop]));
  }

  function paint() {
    clear(rows);
    let list = allGuides();
    if (filterState.runway !== "all") {
      list = list.filter(function (g) { return runwayOf(g) === filterState.runway; });
    }
    if (filterState.managed !== "all") {
      const want = filterState.managed === "yes";
      list = list.filter(function (g) { return !!(g.composio && g.composio.managed) === want; });
    }
    if (filterState.q.trim()) {
      const needle = filterState.q.trim().toLowerCase();
      list = list.filter(function (g) {
        return [g.name, g.category, g.verdict, (g.runway || {}).detail, (g.runway || {}).trigger,
          GATES[g.gate], (g.ship_today || {}).ceiling]
          .concat(g.watch_out || [])
          .filter(Boolean).join(" ").toLowerCase().includes(needle);
      });
    }
    list.sort(function (a, b) {
      return (RUNWAY[runwayOf(a)].order - RUNWAY[runwayOf(b)].order)
        || (a.name || "").localeCompare(b.name || "");
    });

    count.textContent = list.length + " of " + allGuides().length;

    if (!list.length) {
      rows.appendChild(el("div", { class: "row" }, [
        el("span", {}), el("span", { text: "Nothing matches that." })
      ]));
    }

    for (const g of list) {
      const head = g.headline || {};
      const rw = g.runway || {};
      const box = el("input", {
        type: "checkbox", "aria-label": "Add " + (g.name || g.slug) + " to your stack"
      });
      box.checked = inPlan(g.slug);
      box.addEventListener("change", function () { togglePlan(g.slug); paintBar(); });

      rows.appendChild(el("div", { class: "row" }, [
        el("span", { class: "pick" }, [box]),
        el("span", { class: "who" }, [
          el("a", { href: "#" + g.slug, text: g.name || g.slug }),
          el("span", { class: "cat" }, [
            g.category || "",
            g.generated === "agent" ? el("span", { class: "pill gen", text: "DRAFT", style: "margin-left:6px" }) : null
          ])
        ]),
        el("span", { class: "state" }, [
          pillRunway(g),
          g.composio && g.composio.managed
            ? el("span", { class: "pill managed", text: "MANAGED", title: "Composio provides the OAuth app, so you may not need to register one at all." })
            : el("span", { class: "pill byo", text: "BRING YOUR OWN", title: "No Composio-managed OAuth app, so you must register your own." })
        ]),
        el("span", { class: "what" }, [
          el("b", { text: GATES[g.gate] || g.gate || "" }),
          triggerPhrase(g) ? " \u00b7 " + triggerPhrase(g) : ""
        ]),
        el("span", { class: "clocks2" }, [
          el("i", { text: "first " }), (head.to_test_connection || "?"),
          el("br"),
          el("i", { text: "all users " }), (head.to_public_launch || "?")
        ])
      ]));
    }

    paintBar();

    window.__exportRows = list.map(function (g) {
      return {
        "Provider": g.name || g.slug,
        "Runway": RUNWAY[runwayOf(g)].label,
        "What gates you": GATES[g.gate] || g.gate || "",
        "Runway trigger": triggerPhrase(g) || "",
        "To first connection": (g.headline || {}).to_test_connection || "",
        "To all users": (g.headline || {}).to_public_launch || "",
        "Composio managed": g.composio && g.composio.managed ? "yes" : "no",
        "Verdict": g.verdict || ""
      };
    });
  }

  paint();

  addEventListener("claude:export", function (e) {
    if (window.__exportRows) e.detail.setRows("library", window.__exportRows);
  }, { once: true });
}

// ---------- planner ----------

function worstClass(list) {
  let worst = "open";
  for (const g of list) {
    if (RUNWAY[runwayOf(g)].order > RUNWAY[worst].order) worst = runwayOf(g);
  }
  return worst;
}

const PLAN_VERDICT = {
  "open": {
    h: "Nothing in this stack blocks your launch.",
    p: "Every provider here lets arbitrary users connect as soon as you have registered. Your launch date is set by your own engineering, not by anyone's review queue."
  },
  "capped": {
    h: "You can launch this stack now. Growth is what stops you.",
    p: "Every provider here will connect real users today. The constraint is a ceiling you hit later, so the work is not getting permission, it is knowing which number you are approaching and starting the review before you reach it."
  },
  "per-customer": {
    h: "You can launch, but your enterprise customers gate themselves.",
    p: "At least one provider here has no central review to pass, and instead needs each customer's own administrator to approve. That is not a queue you can join early. It becomes part of your sales and onboarding motion, not your engineering schedule."
  },
  "review-timed": {
    h: "Your launch date is set by a review, and it is published.",
    p: "At least one provider here will not let outside users connect until it has reviewed you, and it publishes a turnaround. That is the good case: you can put it in a plan, work backwards, and submit early enough."
  },
  "review-untimed": {
    h: "You cannot commit a launch date for this stack.",
    p: "At least one provider here blocks outside users until a review passes and publishes no turnaround for it. A long timeline can be planned around; an unpublished one cannot. Submit those first, on the day you start, and treat every date you give downstream as conditional until they clear."
  }
};

function isManaged(g) { return !!(g.composio && g.composio.managed); }
function notManaged(g) { return !isManaged(g); }
function names(list) { return list.map(function (g) { return g.name; }).join(", "); }
function andNames(list) {
  const n = list.map(function (g) { return g.name; });
  if (n.length < 2) return n.join("");
  return n.slice(0, -1).join(", ") + " and " + n[n.length - 1];
}

// The headline runway class answers "what happens at the scopes most people
// start with". It is not the whole answer, because on several providers one
// scope band is a different kind of problem altogether: Gmail read access on
// your own Google app is an annual third-party security assessment, not a user
// cap. The planner used to hide that, which made it wrong for exactly the
// stacks it was built for.
//
// A rung is worth surfacing only when it is WORSE IN KIND than the headline,
// so each rung gate maps to the runway class it would imply on its own. The
// three review gates collapse to one level here: the timed/untimed distinction
// is about the whole app, not about one scope band.
const RUNG_IMPLIES = {
  "none": 0,
  "rate-limited": 1,
  "soft-cap": 1,
  "paid-plan": 1,
  "plan-gate": 2,            // decided by each customer's own subscription
  "per-customer-admin": 2,
  "distribution-limited": 2,
  "platform-review": 3,
  "review-discretionary": 3,
  "third-party-audit": 3
};

function rungOrder(r) {
  if (r && r.gate && RUNG_IMPLIES[r.gate] !== undefined) return RUNG_IMPLIES[r.gate];
  const t = Number((r && r.tier) || 1);
  return t >= 3 ? 3 : t - 1;   // fall back to the tier for a guide with no rung gates
}

function scopeEscalations(picked) {
  return picked.map(function (g) {
    const rungs = (g.scope_ladder || []).filter(Boolean);
    if (!rungs.length) return null;
    let top = rungs[0];
    rungs.forEach(function (r) {
      if (rungOrder(r) > rungOrder(top) ||
         (rungOrder(r) === rungOrder(top) && Number(r.tier || 1) > Number(top.tier || 1))) top = r;
    });
    if (rungOrder(top) <= RUNWAY[runwayOf(g)].order) return null;
    return { g: g, rung: top };
  }).filter(Boolean);
}

function renderPlan(view) {
  const wrap = el("section", { class: "plan" });
  wrap.appendChild(el("h1", { text: "Your stack's runway" }));

  const picked = planGuides();

  if (!picked.length) {
    wrap.appendChild(el("p", { class: "lede", text: "Pick the apps your agent needs to connect and this works out what your launch actually waits on." }));
    wrap.appendChild(el("div", { class: "emptyplan" }, [
      el("p", { text: "Nothing selected yet. Tick the apps you are integrating in the library and come back." }),
      el("a", { class: "btn btn-primary", href: "#index", text: "Choose your apps" })
    ]));
    view.appendChild(wrap);
    return;
  }

  const worst = worstClass(picked);
  const byClass = {};
  RUNWAY_ORDER.forEach(function (c) {
    byClass[c] = picked.filter(function (g) { return runwayOf(g) === c; });
  });

  wrap.appendChild(el("p", { class: "lede" }, [
    "Reading " + picked.length + (picked.length === 1 ? " app" : " apps") + ": ",
    picked.map(function (g) { return g.name; }).join(", ") + "."
  ]));

  wrap.appendChild(el("div", { class: "verdictbox " + worst }, [
    el("span", { class: "k", text: "The answer" }),
    el("h2", { text: PLAN_VERDICT[worst].h }),
    el("p", { text: PLAN_VERDICT[worst].p })
  ]));

  // The counterfactual. This is the part a provider's own docs can never tell
  // you: whether the thing blocking you is one you have to own at all.
  const managed = picked.filter(function (g) { return g.composio && g.composio.managed; });
  const byo = picked.filter(function (g) { return !(g.composio && g.composio.managed); });
  if (managed.length) {
    const kids = [
      el("b", { text: managed.length + " of " + picked.length + " covered by Composio's managed OAuth app. " }),
      "Those need no registration, no review and no approval wait from you at all. "
    ];
    if (byo.length) {
      const worstByo = worstClass(byo);
      kids.push(byo.length === 1
        ? "The one you have to register yourself is " + byo[0].name + "."
        : "The ones you have to register yourself are " + byo.map(function (g) { return g.name; }).join(", ") + ".");
      if (worstByo !== worst) {
        kids.push(" Drop those and the worst wait left is " + RUNWAY[worstByo].label + ", not " + RUNWAY[worst].label + ".");
      }
    } else {
      kids.push("That is all of them, so on this stack you could have working connections today and never register an OAuth app at all.");
    }

    // Which side of the managed line the blocker falls on is the single most
    // actionable fact here, so say it either way rather than only the happy one.
    const blockers = picked.filter(function (g) { return runwayOf(g) === worst; });
    if (RUNWAY[worst].order >= 2) {
      const blockersByo = blockers.filter(function (g) { return !(g.composio && g.composio.managed); });
      const names = blockers.map(function (g) { return g.name; }).join(" and ");
      if (!blockersByo.length) {
        kids.push(" And the provider setting your launch date, " + names +
          ", is itself managed. Using Composio's app there removes your longest wait outright.");
      } else {
        kids.push(" The catch: the provider setting your launch date, " +
          blockersByo.map(function (g) { return g.name; }).join(" and ") +
          ", is not one of them. That wait is yours to serve.");
      }
    }
    wrap.appendChild(el("div", { class: "counterfact" }, kids));
  }

  // What the scopes would change. Placed before the breakdown because it can
  // invalidate the breakdown: a stack that reads CAPPED at sign-in scopes can
  // be an annual audit at mailbox scopes, and that is the same stack.
  const esc = scopeEscalations(picked);
  if (esc.length) {
    wrap.appendChild(el("div", { class: "grp esc" }, [
      el("h3", {}, ["What your scopes would change"]),
      el("p", { class: "gd", text: "The runway above is read at the scopes most agents start with. On " + (esc.length === 1 ? "one of these providers" : "these providers") + " a higher scope band is a different kind of problem, not a bigger version of the same one. Check the ladder on each guide before you commit to a date." }),
      el("ul", {}, esc.map(function (x) {
        return el("li", {}, [
          el("span", { class: "nm" }, [
            el("a", { href: "#" + x.g.slug, text: x.g.name }),
            el("span", { class: "trig", text: RUNWAY[runwayOf(x.g)].label + " at the usual scopes" })
          ]),
          el("span", { class: "dt" }, [
            (x.rung.tier || x.rung.gate) ? pillRung(x.rung) : null,
            el("b", { text: " " + (x.rung.band || "") + ": " }),
            (x.rung.unlocks || "") + ". " + (x.rung.consequence || "")
          ])
        ]);
      }))
    ]));
  }

  // Grouped breakdown, worst first, because that is the reading order that matters.
  const GROUP_COPY = {
    "review-untimed": "Start these on day one. You cannot shorten a queue whose length nobody publishes, so the only lever you have is submitting early.",
    "review-timed": "Published turnarounds. Count backwards from your launch date and submit with room to spare.",
    "per-customer": "No queue to join. This becomes an onboarding step for each customer, so document it for whoever runs your sales calls.",
    "capped": "These work today. Put the trigger on a dashboard now, so you find out before your users do.",
    "open": "Register and move on. Nothing here needs permission."
  };

  RUNWAY_ORDER.slice().reverse().forEach(function (c) {
    const members = byClass[c];
    if (!members.length) return;
    wrap.appendChild(el("div", { class: "grp" }, [
      el("h3", {}, [
        el("span", { class: "pill " + c, text: RUNWAY[c].label }),
        members.length + (members.length === 1 ? " provider" : " providers")
      ]),
      el("p", { class: "gd", text: GROUP_COPY[c] }),
      el("ul", {}, members.map(function (g) {
        return el("li", {}, [
          el("span", { class: "nm" }, [
            el("a", { href: "#" + g.slug, text: g.name }),
            triggerPhrase(g) ? el("span", { class: "trig", text: triggerPhrase(g) }) : null
          ]),
          el("span", { class: "dt", text: (g.runway || {}).detail || g.verdict || "" })
        ]);
      }))
    ]));
  });

  // Ordered plan. Sequenced by lead time, not by provider name. Every step here
  // names only the providers it actually applies to: an earlier version told
  // you Composio covered Slack and then told you to go and register Slack.
  const orders = [];
  const untimedByo = byClass["review-untimed"].filter(notManaged);
  const timedByo = byClass["review-timed"].filter(notManaged);
  const quickByo = byClass["open"].concat(byClass["capped"]).filter(notManaged);
  const cappedByo = byClass["capped"].filter(notManaged);
  const cappedManaged = byClass["capped"].filter(isManaged);

  if (untimedByo.length) {
    orders.push({
      when: "Today, before anything else",
      h: "Submit " + andNames(untimedByo) + " for review",
      p: "These publish no turnaround, so the elapsed time is entirely outside your control and the only thing you can influence is the start date. Submitting on day one costs you nothing and is the single highest-leverage action in this plan."
    });
  }
  if (timedByo.length) {
    orders.push({
      when: "Today, in parallel",
      h: "Submit " + andNames(timedByo),
      p: "A published turnaround is still a turnaround. Submit alongside the untimed ones so the clocks overlap instead of running end to end."
    });
  }
  if (quickByo.length) {
    orders.push({
      when: "Today, an hour at most",
      h: "Register " + names(quickByo),
      p: "Nothing here needs permission to start working, so get real connections running and build against them while the reviews sit in someone else's queue."
    });
  }
  if (managed.length) {
    orders.push({
      when: "Today, nothing to register",
      h: "Connect " + names(managed) + " through Composio's managed app",
      p: "No developer account, no redirect URI, no review and no approval wait: Composio already owns a verified OAuth app for " +
        (managed.length === 1 ? "this provider" : "these providers") +
        ". You would only register your own if you need your own name on the consent screen, a scope Composio's app does not request, or a quota that is yours rather than shared. If that is you, treat " +
        (managed.length === 1 ? "it" : "them") + " as belonging to the steps above instead."
    });
  }
  if (cappedByo.length) {
    orders.push({
      when: "Before you scale",
      h: "Instrument the ceilings on your own apps",
      p: cappedByo.map(function (g) {
        return g.name + " " + (triggerPhrase(g) || "stops at a documented limit");
      }).join(". ") + ". Each of these is something you can watch, and each becomes an outage the day you pass it without noticing."
    });
  }
  if (cappedManaged.length) {
    orders.push({
      when: "Only if you leave the managed app",
      h: "Ceilings you do not own yet: " + names(cappedManaged),
      p: "These caps sit on the OAuth app, and on this stack that app is Composio's, already past the thresholds. " +
        cappedManaged.map(function (g) {
          return g.name + " " + (triggerPhrase(g) || "has a documented limit");
        }).join(". ") + ". They become your problem on the day you register your own app, so price them into that decision rather than discovering them after it."
    });
  }
  if (byClass["per-customer"].length) {
    orders.push({
      when: "Ongoing, per customer",
      h: "Build admin consent into onboarding for " + byClass["per-customer"].map(function (g) { return g.name; }).join(", "),
      p: "There is no date on which this is finished. Whoever runs onboarding needs to know, before the call, that an administrator has to approve."
    });
  }

  wrap.appendChild(el("div", { class: "grp" }, [
    el("h3", {}, ["What to do, in order"]),
    el("p", { class: "gd", text: "Ordered by lead time rather than by effort, so the waits you do not control start first." }),
    el("div", { class: "ordered" }, orders.map(function (o) {
      return el("div", { class: "o" }, [
        el("span", { class: "when", text: o.when }),
        el("h4", { text: o.h }),
        el("p", { text: o.p })
      ]);
    }))
  ]));

  const copy = el("button", { class: "btn btn-primary", text: "Copy this plan as Markdown" });
  copy.addEventListener("click", async function () {
    try {
      await navigator.clipboard.writeText(planMarkdown(picked, worst, byClass, orders, managed, esc));
      copy.textContent = "Copied";
      setTimeout(function () { copy.textContent = "Copy this plan as Markdown"; }, 2000);
    } catch (e) { copy.textContent = "Your browser blocked the clipboard"; }
  });
  const edit = el("a", { class: "btn", href: "#index", text: "Change the apps" });
  wrap.appendChild(el("div", { class: "toolbar" }, [copy, edit]));

  view.appendChild(wrap);
}

function planMarkdown(picked, worst, byClass, orders, managed, esc) {
  const L = [];
  L.push("# Integration runway: " + picked.map(function (g) { return g.name; }).join(", "));
  L.push("");
  L.push("**" + PLAN_VERDICT[worst].h + "**");
  L.push("");
  L.push(PLAN_VERDICT[worst].p);
  L.push("");
  if (managed.length) {
    L.push("Composio provides a managed OAuth app for " + managed.length + " of these " + picked.length +
      " (" + managed.map(function (g) { return g.name; }).join(", ") + "), which need no registration or approval from you.");
    L.push("");
  }
  L.push("| Provider | Runway | What gates you | What that turns on | Composio |");
  L.push("| --- | --- | --- | --- | --- |");
  RUNWAY_ORDER.slice().reverse().forEach(function (c) {
    byClass[c].forEach(function (g) {
      L.push("| " + g.name + " | " + RUNWAY[c].label + " | " + (GATES[g.gate] || g.gate || "") +
        " | " + (triggerPhrase(g) || "nothing stated") +
        " | " + (g.composio && g.composio.managed ? "managed" : "your own app") + " |");
    });
  });
  L.push("");
  if (esc && esc.length) {
    L.push("## What your scopes would change");
    L.push("");
    L.push("The runway above is read at the scopes most agents start with.");
    L.push("");
    esc.forEach(function (x) {
      L.push("- **" + x.g.name + "** reads as " + RUNWAY[runwayOf(x.g)].label +
        " at the usual scopes. At " + (x.rung.band || "the top band") + " (" + (x.rung.unlocks || "") + ") it is not: " +
        (x.rung.consequence || ""));
    });
    L.push("");
  }
  L.push("## What to do, in order");
  L.push("");
  orders.forEach(function (o, i) {
    L.push((i + 1) + ". **" + o.h + "** _(" + o.when + ")_");
    L.push("   " + o.p);
  });
  L.push("");
  L.push("_Generated by OAuth Runway. Each provider's own guide carries its sources and what could not be verified._");
  return L.join("\n");
}

// ---------- dossier ----------

function renderGuide(view, g) {
  view.appendChild(el("a", { class: "back", href: "#index", text: "\u2190 All providers" }));

  const grid = el("div", { class: "dossier" });
  const nav = el("nav", { class: "secnav", "aria-label": "Sections of this guide" });
  const main = el("div");
  const rail = el("aside", { class: "rail" });

  const sections = [];
  function section(id, label, heading, hint, body) {
    sections.push({ id: id, label: label });
    const s = el("section", { class: "block", id: id }, [
      el("h2", {}, [heading, hint ? el("span", { class: "hint", text: hint }) : null])
    ].concat([].concat(body)));
    main.appendChild(s);
    return s;
  }

  // head
  main.appendChild(el("div", { class: "dhead" }, [
    el("h1", { text: g.name || g.slug }),
    el("div", { class: "dmeta" }, [
      pillRunway(g),
      pillTier(g.tier),
      el("span", { text: GATES[g.gate] || g.gate || "" }),
      g.website ? safeLink(g.website, hostOf(g.website)) : null,
      g.updated ? el("span", { text: "Researched " + g.updated }) : null
    ])
  ]));

  if (g.generated === "agent") {
    main.appendChild(el("div", { class: "draft-banner" }, [
      el("b", { text: "Agent draft. " }),
      "This guide was written by an agent from a live web search a moment ago. Nobody has checked it against the provider's portal. Treat every number as a lead to verify, not a fact, and follow the sources before you plan around it."
    ]));
  }

  main.appendChild(el("div", { class: "verdict" }, [
    el("span", { class: "lab", text: "The short answer" }),
    el("span", { text: g.verdict || "" })
  ]));

  // add to stack
  const addBtn = el("button", { class: "btn btn-sm", type: "button" });
  function paintAdd() {
    addBtn.textContent = inPlan(g.slug) ? "\u2713 In your stack" : "+ Add to your stack";
    addBtn.className = inPlan(g.slug) ? "btn btn-sm btn-primary" : "btn btn-sm";
  }
  paintAdd();
  addBtn.addEventListener("click", function () { togglePlan(g.slug); paintAdd(); });
  main.appendChild(el("div", { class: "toolbar", style: "padding-top:0" }, [
    addBtn,
    el("a", { class: "btn btn-sm", href: "#plan", text: "See the whole stack" })
  ]));

  if (g.composio) {
    const mnote = el("div", { class: "managed-note" }, [
      el("span", {
        class: "lab",
        text: g.composio.managed
          ? "You may not need your own OAuth app here"
          : "You need your own OAuth app here"
      }),
      el("span", { text: g.composio.note || "" })
    ]);
    // Most of this library is managed, so the obvious question is why the rest
    // of the guide is worth reading at all. Three reasons, stated once, on
    // every managed guide rather than buried in the method page.
    if (g.composio.managed) {
      mnote.appendChild(el("span", { class: "why-own" }, [
        el("b", { text: "Why you might still register your own. " }),
        "Three reasons, and only three. Branding: the consent screen names the app the user is trusting, and on a managed app that name is not yours. Scopes: you are limited to what the managed app requests, so anything outside that set needs your own. Quota: rate limits and user caps sit on the OAuth app, so a shared app means a shared ceiling and a blast radius you do not control. If none of those apply to you, the rest of this guide is a cost you can skip, and that is the useful answer."
      ]));
    }
    main.appendChild(mnote);
  }

  // two clocks
  const t = g.time || {};
  section("clocks", "Time and effort", "Time and effort", "the two clocks, kept apart", [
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
    ]),
    g.runway && g.runway.detail
      ? el("p", { style: "margin:13px 0 0;font-size:14px;color:var(--muted)", text: g.runway.detail })
      : null
  ]);

  if (g.ship_today) {
    section("ship", "Ship today", "What you can ship today", null, [
      el("div", { class: "ship" }, [
        el("p", { text: g.ship_today.strategy || "" }),
        el("div", { class: "ceiling" }, [el("b", { text: "Ceiling: " }), g.ship_today.ceiling || ""])
      ])
    ]);
  }

  if (g.prereqs && g.prereqs.length) {
    section("prereqs", "Before you start", "Before you start", null, [
      el("ul", { class: "plain" }, g.prereqs.map(function (p) { return el("li", { text: p }); }))
    ]);
  }

  // scope ladder, with a picker that answers "what does MY agent need"
  if (g.scope_ladder && g.scope_ladder.length) {
    const rungs = g.scope_ladder;
    const rungNodes = [];
    const chosen = new Set();

    const out = el("div", { class: "out" });
    const opts = el("div", { class: "opts" });

    function recompute() {
      clear(out);
      rungNodes.forEach(function (n, i) { n.classList.toggle("lit", chosen.has(i)); });
      if (!chosen.size) {
        out.appendChild(el("p", { text: "Nothing selected. Tick what your agent has to do and this works out which band you land in." }));
        return;
      }
      let worstIdx = -1;
      chosen.forEach(function (i) {
        const ti = rungs[i].tier || 1;
        if (worstIdx === -1 || ti > (rungs[worstIdx].tier || 1)) worstIdx = i;
      });
      const r = rungs[worstIdx];
      out.appendChild(el("div", { class: "hd" }, [
        (r.tier || r.gate) ? pillRung(r) : null,
        el("b", { text: r.band || "" })
      ]));
      out.appendChild(el("p", { text: r.consequence || "" }));
      const scopes = [];
      chosen.forEach(function (i) { (rungs[i].scopes || []).forEach(function (s) { scopes.push(s); }); });
      const uniq = Array.from(new Set(scopes));
      if (uniq.length) {
        const row = el("p", { style: "margin-top:8px" });
        row.appendChild(el("span", { text: "You would request: " }));
        uniq.forEach(function (s) { row.appendChild(el("code", { text: s })); });
        out.appendChild(row);
      }
    }

    rungs.forEach(function (r, i) {
      const cb = el("input", { type: "checkbox" });
      cb.addEventListener("change", function () {
        if (cb.checked) chosen.add(i); else chosen.delete(i);
        recompute();
      });
      opts.appendChild(el("label", {}, [cb, el("span", { text: r.unlocks || r.band || "" })]));
    });

    const ladder = el("div", { class: "ladder" }, rungs.map(function (r) {
      const node = el("div", { class: "rung" }, [
        el("div", { class: "band" }, [
          el("div", { text: r.band || "" }),
          (r.tier || r.gate) ? pillRung(r) : null
        ]),
        el("div", {}, [
          el("div", {}, (r.scopes || []).map(function (s) { return el("code", { text: s }); })),
          el("div", { class: "unlocks", text: r.unlocks || "" }),
          el("div", { class: "conseq", text: r.consequence || "" })
        ])
      ]);
      rungNodes.push(node);
      return node;
    }));

    recompute();

    section("scope", "Scope ladder", "Scope ladder", "what you ask for decides the difficulty", [
      el("div", { class: "picker" }, [
        el("p", { class: "q", text: "What does your agent actually need to do here?" }),
        opts, out
      ]),
      ladder
    ]);
  }

  if (g.steps && g.steps.length) {
    section("steps", "Steps", "Steps", "who does each one", [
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
    ]);
  }

  if (g.blockers && g.blockers.length) {
    section("breaks", "When it breaks", "When it breaks", "symptom, cause, what to do", [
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
    ]);
  }

  if (g.watch_out && g.watch_out.length) {
    section("gotchas", "Gotchas", "Things that catch people out", null, [
      el("ul", { class: "plain" }, g.watch_out.map(function (w) { return el("li", { text: w }); }))
    ]);
  }

  const copyBtn = el("button", { class: "btn", text: "Copy this guide as Markdown" });
  copyBtn.addEventListener("click", async function () {
    try {
      await navigator.clipboard.writeText(toMarkdown(g));
      copyBtn.textContent = "Copied";
      setTimeout(function () { copyBtn.textContent = "Copy this guide as Markdown"; }, 2000);
    } catch (e) { copyBtn.textContent = "Your browser blocked the clipboard"; }
  });
  section("share", "Share it", "Share it", null, [
    el("p", { style: "margin:0 0 10px;font-size:14px;color:var(--muted)", text: "Paste it into a ticket, a pull request description or a channel so the rest of your team reads the same timeline." }),
    copyBtn
  ]);

  // section nav
  sections.forEach(function (s) {
    nav.appendChild(el("a", { href: "#" + g.slug, text: s.label, "data-sec": s.id }));
  });
  nav.addEventListener("click", function (e) {
    const a = e.target.closest("a[data-sec]");
    if (!a) return;
    e.preventDefault();
    const target = document.getElementById(a.getAttribute("data-sec"));
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // rail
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

  grid.appendChild(nav);
  grid.appendChild(main);
  grid.appendChild(rail);
  view.appendChild(grid);

  // highlight the section you are reading
  if ("IntersectionObserver" in window) {
    const links = {};
    nav.querySelectorAll("a[data-sec]").forEach(function (a) { links[a.getAttribute("data-sec")] = a; });
    const obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        const a = links[en.target.id];
        if (a && en.isIntersecting) {
          Object.values(links).forEach(function (x) { x.classList.remove("here"); });
          a.classList.add("here");
        }
      });
    }, { rootMargin: "-78px 0px -70% 0px" });
    sections.forEach(function (s) {
      const node = document.getElementById(s.id);
      if (node) obs.observe(node);
    });
  }
}

function toMarkdown(g) {
  const L = [];
  const tier = TIERS[g.tier] || {};
  L.push("# " + (g.name || g.slug) + ": OAuth app setup");
  L.push("");
  L.push("**Runway:** " + RUNWAY[runwayOf(g)].label + " \u2014 " + RUNWAY[runwayOf(g)].head + "  ");
  L.push("**Difficulty:** " + (tier.label || "") + " (" + (tier.name || "") + ")  ");
  L.push("**What gates you:** " + (GATES[g.gate] || g.gate || "") + "  ");
  L.push("**To first working connection:** " + (((g.time || {}).first_connection || {}).value || "Unknown") + "  ");
  L.push("**Until arbitrary users can connect:** " + (((g.time || {}).public_launch || {}).value || "Unknown") + "  ");
  L.push("**Cost:** " + ((g.headline || {}).cost || "Not stated"));
  L.push("");
  L.push("> " + (g.verdict || ""));
  L.push("");
  if (g.composio) {
    L.push("## Do you need your own OAuth app?");
    L.push(g.composio.managed
      ? "Composio provides a managed OAuth app for this provider. " + (g.composio.note || "") +
        "\n\nYou would still register your own for one of three reasons: branding (the consent screen names the app, and that name is not yours), scopes (you are limited to what the managed app requests), or quota (rate limits and user caps sit on the OAuth app, so a shared app is a shared ceiling). If none apply, the rest of this guide is a cost you can skip."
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
      const rlab = (r.gate && RUNG_GATES[r.gate]) ? RUNG_GATES[r.gate].label
        : (r.tier ? (TIERS[r.tier] || {}).label : "");
      L.push("### " + (r.band || "") + (rlab ? " (" + rlab + ")" : ""));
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
  wrap.appendChild(el("p", { text: "Name an app or paste its website. An agent searches the web for that provider's OAuth documentation, works out what stands between you and real users, and drafts a guide in the same shape as the library ones. A second agent then tries to pull the draft apart. It takes about a minute." }));

  const input = el("input", { type: "text", id: "gen-input", placeholder: "Calendly, Intercom, Zendesk, monday.com, https://plaid.com", autocomplete: "off" });
  // Disabled until the backend probe answers. It used to render enabled and go
  // dead a few seconds later, which is the worst order to learn this in.
  const go = el("button", { class: "btn btn-primary", text: "Checking for a model", disabled: "disabled" });
  const form = el("form", { class: "genform" }, [input, go]);
  wrap.appendChild(form);
  const hint = el("p", { class: "genhint", text: "The agent can search the web but cannot open your developer portal or sign in anywhere. Everything it produces is labelled as an unverified draft." });
  wrap.appendChild(hint);

  // Stated before the controls, not after a failed click.
  const avail = el("div", { class: "notice wait" }, [
    el("b", { text: "Checking whether this copy of the page can reach a model. " }),
    "The agent needs either the Claude runtime on claude.ai or a deployment holding an API key at /api/generate."
  ]);
  wrap.appendChild(avail);

  const ex = el("div", { class: "examples" });
  ["Calendly", "Intercom", "Zendesk", "Asana", "Plaid", "Twilio", "Monday.com", "Pipedrive"].forEach(function (name) {
    const b = el("button", { type: "button", text: name });
    b.addEventListener("click", function () {
      input.value = name;
      if (!go.disabled) form.requestSubmit();
    });
    ex.appendChild(b);
  });
  wrap.appendChild(ex);

  const out = el("div");
  wrap.appendChild(out);
  view.appendChild(wrap);

  const drafts = readDrafts();
  if (drafts.length) {
    wrap.appendChild(el("section", { class: "block", style: "margin-top:34px" }, [
      el("h2", {}, ["Guides you generated", el("span", { class: "hint", text: "saved in this browser only" })]),
      el("ul", { class: "plain" }, drafts.map(function (d) {
        return el("li", {}, [el("a", { href: "#" + d.slug, text: d.name })]);
      }))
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
    stage("verify", "Attack the draft and mark what the sources do not support");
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

  agentAvailable().then(function (status) {
    clear(avail);
    if (status.ok) {
      avail.className = "notice ok";
      avail.appendChild(el("b", { text: "Live generation is available here. " }));
      avail.appendChild(document.createTextNode("Research runs through " + (status.via || "a model backend") + "."));
      go.disabled = false;
      go.textContent = "Investigate";
      return;
    }
    avail.className = "notice";
    avail.appendChild(el("b", { text: "Live generation does not run on this host. " }));
    avail.appendChild(document.createTextNode(status.reason + " "));
    avail.appendChild(el("br"));
    avail.appendChild(el("br"));
    avail.appendChild(document.createTextNode(
      "Nothing else is affected: all " + LIBRARY.filter(function (g) { return g.generated === "curated"; }).length +
      " library guides are complete on this host, with their sources and evidence panels. The live flow runs on the claude.ai copy of this same build: "));
    avail.appendChild(el("a", { href: ARTIFACT_URL, rel: "noopener noreferrer", text: ARTIFACT_URL }));
    avail.appendChild(document.createTextNode(
      " That copy is private unless its owner has shared it with you. The repository's README, under \u201cSeeing it run\u201d, is where a recording of one live run is linked for anyone who cannot."));
    go.disabled = true;
    go.textContent = "Not available on this host";
  });
}

// ---------- method ----------

function renderMethod(view) {
  const wrap = el("section", { class: "gen" });
  wrap.appendChild(el("h1", { text: "How these guides were made, and what to distrust" }));

  wrap.appendChild(el("section", { class: "block", style: "margin-top:24px" }, [
    el("h2", {}, ["The product decision"]),
    el("p", { style: "margin:0 0 12px", text: "A list of setup steps is not what a developer is missing. Provider documentation already has those. What is missing is a straight answer to: can I launch next week, and if not, what exactly is in the way." }),
    el("p", { style: "margin:0 0 12px", text: "So each guide is built around four things normal documentation does not put together. Whether you need your own OAuth app at all, since Composio provides a managed one for 159 toolkits. The two clocks, kept apart. A scope ladder, because the same provider can be a fifteen minute job or an annual audit depending on what you request. And what you can ship today, with the number at which it stops." }),
    el("p", { style: "margin:0", text: "The planner exists because nobody integrates one app. Once you are connecting five, the question stops being how hard each one is and becomes which one sets the date for all of them, and whether you can sidestep that one." })
  ]));

  wrap.appendChild(el("section", { class: "block" }, [
    el("h2", {}, ["Runway, and why it is not difficulty"]),
    el("p", { style: "margin:0 0 12px", text: "Difficulty asks how much work something is. Runway asks what kind of wait you are in, which is a different and more useful question when you are holding a launch date." }),
    el("p", { style: "margin:0 0 14px", text: "The sharpest line in the model is between a published review turnaround and an unpublished one. Ten weeks is long, but you can submit ten weeks early. An unpublished queue cannot be planned against at all, so it has to be started on day one and every downstream date stays conditional until it clears. Shopify and Zoom sit on the wrong side of that line." }),
    el("div", { class: "ladder" }, RUNWAY_ORDER.map(function (c) {
      return el("div", { class: "rung" }, [
        el("div", { class: "band" }, [el("span", { class: "pill " + c, text: RUNWAY[c].label })]),
        el("div", {}, [
          el("div", { class: "unlocks", text: RUNWAY[c].short }),
          el("div", { class: "conseq", text: RUNWAY[c].head })
        ])
      ]);
    }))
  ]));

  wrap.appendChild(el("section", { class: "block" }, [
    el("h2", {}, ["Why most of this library is apps Composio already manages"]),
    el("p", { style: "margin:0 0 12px", text: "Thirteen of these fifteen providers have a Composio-managed OAuth app, which looks like the wrong sample until you notice that it is the answer the guides exist to give. For a managed provider the correct recommendation is usually do not register your own, and a developer only learns that by reading what registering would have cost: the cap, the review, the audit, the annual renewal. A guide that ends in do not do this is still the guide that saved the week." }),
    el("p", { style: "margin:0 0 12px", text: "That leaves exactly three reasons to register your own anyway, and they are the same three everywhere. Branding, because the consent screen names the app a user is trusting and on a managed app that name is not yours. Scopes, because you can only request what the managed app requests. Quota, because rate limits and user caps attach to the OAuth app, so a shared app means a shared ceiling. Each managed guide states those three in place, next to the managed banner, so the comparison is on the page rather than in your head." }),
    el("p", { style: "margin:0", text: "Shopify and Xero are here as the other case. Shopify because it has no managed app and an unpublished review, and Xero because it has no managed app and no review at all, only a price list and a limit that belongs to your customer. Those two are what the other 930 toolkits look like." })
  ]));

  wrap.appendChild(el("section", { class: "block" }, [
    el("h2", {}, ["Two kinds of guide, labelled differently"]),
    el("p", { style: "margin:0 0 12px", text: "Library guides were researched by agents that fetched and read the provider's own documentation pages, with the facts quoted back and cross-checked. They carry an evidence panel listing what was read directly and what could not be confirmed." }),
    el("p", { style: "margin:0", text: "Generated guides are produced live in your browser by an agent with web search, then handed to a second agent whose instruction is to attack the draft rather than improve it. That second pass writes the evidence panel, not the first. Generated guides are banner-marked as unverified drafts and default to the lowest confidence level, because a guide that looks authoritative and is not is worse than no guide." })
  ]));

  wrap.appendChild(el("section", { class: "block" }, [
    el("h2", {}, ["What the research actually turned up"]),
    el("ul", { class: "plain" }, [
      el("li", { text: "Several of the most-cited documentation URLs for this topic are dead. Google's basic-verification page returns 404 and its publishing-status support article now serves a different page. HubSpot's two main OAuth URLs serve legacy content for a product that can no longer be created. Zoom's rate limits page returns 404." }),
      el("li", { text: "Three providers could not be read by automated fetching at all. Intuit QuickBooks serves a 55-character JavaScript shell to any plain request, Xero returns its page title and nothing else, and Salesforce's developer docs returned 403. Intuit and Xero were read by opening them in a real browser, which produced the sharpest facts in the library. Salesforce has no guide rather than a guessed one." }),
      el("li", { text: "On Xero the first limit you hit is not yours. Each Xero organisation can connect a maximum of five uncertified apps, so an uncertified integration is competing for a slot with every other uncertified tool the customer already runs. No provider in this library gates you on your own customer's inventory of other vendors, and nothing in Xero's setup flow mentions it." }),
      el("li", { text: "Xero is also the only provider here where the gate is a published price rather than a queue: free to 5 connections, $35 AUD a month to 50, and $245 with certification attached at 1,000. Its own pages then disagree about whether the security assessment lands at 1,000 connections or at 10,000, which is recorded in that guide rather than resolved." }),
      el("li", { text: "The common belief that an unlisted app skips review is false on Shopify, where the documentation states that both listed and unlisted public apps are reviewed." }),
      el("li", { text: "Slack's real constraint is not review. Public distribution needs no approval, but unlisted apps are rate limited to one history call per minute, and you cannot submit to the Marketplace until ten workspaces already use the app." }),
      el("li", { text: "The hardest numbers are the ones nobody puts on the setup page: Dropbox freezes new links two weeks after your fiftieth user, Google's 100-user cap is for the lifetime of the project and cannot be reset, and Intuit withholds production credentials until a compliance questionnaire is approved." })
    ])
  ]));

  view.appendChild(wrap);
}

// ---------- theme ----------

function initTheme() {
  let stored = null;
  try { stored = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
  if (stored === "light" || stored === "dark") {
    document.documentElement.setAttribute("data-theme", stored);
  }
  const btn = document.getElementById("theme-btn");
  if (!btn) return;
  function paint() {
    const cur = document.documentElement.getAttribute("data-theme");
    const dark = cur === "dark" || (!cur && matchMedia("(prefers-color-scheme: dark)").matches);
    btn.textContent = dark ? "\u2600" : "\u263d";
    btn.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  }
  paint();
  btn.addEventListener("click", function () {
    const cur = document.documentElement.getAttribute("data-theme");
    const dark = cur === "dark" || (!cur && matchMedia("(prefers-color-scheme: dark)").matches);
    const next = dark ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
    paint();
  });
}

// ---------- router ----------

function route() {
  const view = document.getElementById("view");
  clear(view);
  const hash = (location.hash || "").replace(/^#/, "");

  document.querySelectorAll("[data-nav]").forEach(function (a) {
    a.classList.toggle("on", a.getAttribute("data-nav") === (hash || "index"));
  });
  paintPlanBadge();

  if (!hash || hash === "index") { renderIndex(view); }
  else if (hash === "plan") { renderPlan(view); }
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

initTheme();
loadLibrary().then(route);
