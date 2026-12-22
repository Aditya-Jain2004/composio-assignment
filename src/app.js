// OAuth Runway: router and rendering.
// All guide text is inserted with textContent. Agent-generated guides are
// treated as untrusted: nothing from them is ever assigned to innerHTML.

import { generateGuide, agentAvailable } from "./agent.js";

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
          rw.trigger ? " \u00b7 stops at " + rw.trigger : ""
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
        "Stops at": (g.runway || {}).trigger || "",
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

  // Grouped breakdown, worst first, because that is the reading order that matters.
  const GROUP_COPY = {
    "review-untimed": "Start these on day one. You cannot shorten a queue whose length nobody publishes, so the only lever you have is submitting early.",
    "review-timed": "Published turnarounds. Count backwards from your launch date and submit with room to spare.",
    "per-customer": "No queue to join. This becomes an onboarding step for each customer, so document it for whoever runs your sales calls.",
    "capped": "These work today. Write the trigger number into your metrics now, so you find out before your users do.",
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
            (g.runway || {}).trigger ? el("span", { class: "trig", text: "stops at " + g.runway.trigger }) : null
          ]),
          el("span", { class: "dt", text: (g.runway || {}).detail || g.verdict || "" })
        ]);
      }))
    ]));
  });

  // Ordered plan. Sequenced by lead time, not by provider name.
  const orders = [];
  if (byClass["review-untimed"].length) {
    orders.push({
      when: "Today, before anything else",
      h: "Submit " + byClass["review-untimed"].map(function (g) { return g.name; }).join(" and ") + " for review",
      p: "These publish no turnaround, so the elapsed time is entirely outside your control and the only thing you can influence is the start date. Submitting on day one costs you nothing and is the single highest-leverage action in this plan."
    });
  }
  if (byClass["review-timed"].length) {
    orders.push({
      when: "Today, in parallel",
      h: "Submit " + byClass["review-timed"].map(function (g) { return g.name; }).join(" and "),
      p: "A published turnaround is still a turnaround. Submit alongside the untimed ones so the clocks overlap instead of running end to end."
    });
  }
  const quick = byClass["open"].concat(byClass["capped"]);
  if (quick.length) {
    orders.push({
      when: "Today, an hour at most",
      h: "Register " + quick.map(function (g) { return g.name; }).join(", "),
      p: "Nothing here needs permission to start working, so get real connections running and build against them while the reviews sit in someone else's queue."
    });
  }
  if (byClass["capped"].length) {
    orders.push({
      when: "Before you scale",
      h: "Instrument the ceilings",
      p: byClass["capped"].map(function (g) {
        return g.name + " stops at " + ((g.runway || {}).trigger || "a documented limit");
      }).join(". ") + ". Each of these is a number you can watch, and each becomes an outage the day you pass it without noticing."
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
      await navigator.clipboard.writeText(planMarkdown(picked, worst, byClass, orders, managed));
      copy.textContent = "Copied";
      setTimeout(function () { copy.textContent = "Copy this plan as Markdown"; }, 2000);
    } catch (e) { copy.textContent = "Your browser blocked the clipboard"; }
  });
  const edit = el("a", { class: "btn", href: "#index", text: "Change the apps" });
  wrap.appendChild(el("div", { class: "toolbar" }, [copy, edit]));

  view.appendChild(wrap);
}

function planMarkdown(picked, worst, byClass, orders, managed) {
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
  L.push("| Provider | Runway | What gates you | Stops at |");
  L.push("| --- | --- | --- | --- |");
  RUNWAY_ORDER.slice().reverse().forEach(function (c) {
    byClass[c].forEach(function (g) {
      L.push("| " + g.name + " | " + RUNWAY[c].label + " | " + (GATES[g.gate] || g.gate || "") +
        " | " + ((g.runway || {}).trigger || "no limit stated") + " |");
    });
  });
  L.push("");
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
        r.tier ? pillTier(r.tier) : null,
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
          r.tier ? pillTier(r.tier) : null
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
  wrap.appendChild(el("p", { text: "Name an app or paste its website. An agent searches the web for that provider's OAuth documentation, works out what stands between you and real users, and drafts a guide in the same shape as the library ones. A second agent then tries to pull the draft apart. It takes about a minute." }));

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
    el("h2", {}, ["Two kinds of guide, labelled differently"]),
    el("p", { style: "margin:0 0 12px", text: "Library guides were researched by agents that fetched and read the provider's own documentation pages, with the facts quoted back and cross-checked. They carry an evidence panel listing what was read directly and what could not be confirmed." }),
    el("p", { style: "margin:0", text: "Generated guides are produced live in your browser by an agent with web search, then handed to a second agent whose instruction is to attack the draft rather than improve it. That second pass writes the evidence panel, not the first. Generated guides are banner-marked as unverified drafts and default to the lowest confidence level, because a guide that looks authoritative and is not is worse than no guide." })
  ]));

  wrap.appendChild(el("section", { class: "block" }, [
    el("h2", {}, ["What the research actually turned up"]),
    el("ul", { class: "plain" }, [
      el("li", { text: "Several of the most-cited documentation URLs for this topic are dead. Google's basic-verification page returns 404 and its publishing-status support article now serves a different page. HubSpot's two main OAuth URLs serve legacy content for a product that can no longer be created. Zoom's rate limits page returns 404." }),
      el("li", { text: "Two providers could not be read by automated fetching at all: Intuit QuickBooks serves a 55-character JavaScript shell to any plain request, and Salesforce's developer docs returned 403. Intuit was read by opening it in a real browser, which produced the sharpest facts in the library. Salesforce has no guide rather than a guessed one." }),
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
