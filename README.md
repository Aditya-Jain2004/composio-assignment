# OAuth Runway

A library of provider OAuth app setup guides for developers building AI agents, plus an agent that
researches any app you name and drafts a guide live.

**Live experience (full, with the generation agent):** https://claude.ai/artifact/TkdY1dJZSVYQH5SPB47ULp

**Static mirror on GitHub Pages:** https://aditya-jain2004.github.io/composio-assignment/ — the guide
library and the planner. No account or sign-in of any kind is needed to read it.

Built for the Composio APM Integrations take-home. Research done 22 December 2026.

---

## The problem, as I understood it

A developer building an agent wants their users to connect Slack, or Gmail, or Shopify. Composio
handles the connection plumbing, and for 159 toolkits it also provides the OAuth app itself. For the
other 930, and for anyone who wants their own branding, scopes or rate limit quota, the developer has
to go and register an OAuth app with the provider and, often, get it approved.

What makes this painful is not that the steps are hard to find. Providers document the steps. What is
hard to find is the answer to the only question that affects a launch date:

> Can real users connect next week, and if not, what exactly is standing in the way?

Provider documentation almost never answers that, because the setup guide and the approval policy live
on different pages, written by different teams, and neither page tells you that the other one exists.
Slack's "create an app" page does not mention that unlisted apps are throttled to fifteen messages per
history call. Google's OAuth client page does not mention that an unverified app has a lifetime cap of
one hundred users that can never be reset. Dropbox's OAuth guide does not mention that your fiftieth
user starts a two-week countdown to a hard freeze.

Those three facts determine whether each of those integrations ships. So the product is built around
finding and foregrounding exactly that class of fact.

## What I built, and why it is shaped this way

Four decisions carry the whole thing.

**1. Answer "do you need your own app at all?" first.** For 159 toolkits Composio already provides the
OAuth app, which means the correct answer to "how do I set up a Gmail OAuth app and pass CASA" is often
"you do not". Every guide opens with that, and the live agent checks a captured snapshot of the managed
directory before it researches anything. A guide that walks you competently through work you did not
need to do is a bad guide.

**2. Two clocks, never merged.** Every guide reports *time to your first working connection* and *time
until arbitrary users can connect* as separate numbers. These differ by three orders of magnitude on
some providers and are identical on others, and conflating them is the single biggest reason setup
estimates are wrong. GitHub is fifteen minutes and fifteen minutes. Google with Gmail scopes is an hour
and a quarter.

**3. A scope ladder, because scope is the real variable.** The same provider can be a fifteen minute job
or an annual third-party security audit depending on what you request. Google Drive with `drive.file`
needs no verification; Google Drive with `drive.readonly` is a sensitive scope; Gmail read access is
restricted and brings a CASA assessment repeated every twelve months. A per-provider difficulty rating
without a scope dimension is close to useless, so each guide tiers the scopes, not just the provider.

**4. "What you can ship today", with its ceiling.** A blocked developer wants a move, not a timeline.
Nearly every provider has a path that works right now and a number at which it stops. Dropbox: ship in
development status, ceiling 50 users before a two-week clock starts. Slack: activate public
distribution and design around the Events API, ceiling is Tier 1 history limits. Shopify: a custom app
needs no review at all, ceiling is that it cannot leave your Shopify organization. Naming the ceiling is
what makes the advice honest rather than optimistic.

### The difficulty model

Difficulty is expressed as a tier plus a gate, because *how hard* and *what kind of hard* are different
questions.

| Tier | Meaning |
| --- | --- |
| T1 Open | Register and go. No review, no cap. |
| T2 Capped | Users can connect today, but a ceiling or warning forces a review later. |
| T3 Review first | Nobody outside your own account connects until a review passes. |
| T4 Audit | Review plus a third-party assessment, a real cost, or an annual renewal. |

The gate says who or what is actually blocking you: `none`, `soft-cap`, `platform-review`,
`third-party-audit`, or `per-customer-admin`. That last one exists because of Microsoft, where there is
no review queue to join at all. The blocker is each individual customer's tenant administrator, and no
amount of work on your side removes it. Calling that "a review that takes N weeks" would be wrong in a
way that costs someone a quarter.

### Runway, and the stack planner

Tier answers "how hard is this one". It does not answer the question a developer actually has, which is
"I need these five apps, so when can I launch". So each guide also carries a **runway class**, which
names the *kind* of wait rather than its size:

| Class | Meaning |
| --- | --- |
| Open | Nothing between registering and arbitrary users connecting. |
| Capped | Works today, hits a documented ceiling later. |
| Per customer | No central review. Each customer's own admin approves. |
| Review, timed | Blocked until review, turnaround published. |
| Review, untimed | Blocked until review, no turnaround published at all. |

The split between the last two is the most useful line in the model, and it is not a difficulty
distinction. Ten weeks is long, but you can submit ten weeks early and hold your date. An unpublished
queue cannot be planned against at any lead time, so it has to be started on day one and every
downstream commitment stays conditional. Shopify and Zoom sit on the wrong side of that line; Intuit,
despite being slower on paper, sits on the right side.

**The planner** (`#plan`) takes a set of apps and reasons over it. It names which provider sets the
launch date, groups the rest by what kind of wait they are, and emits an ordered plan sequenced by lead
time rather than by effort, so the queues you do not control get submitted first. It then runs the
counterfactual that no provider's own documentation can: how many of your apps Composio already covers,
and specifically whether the one blocking you is managed. If it is, your longest wait disappears
entirely. If it is not, that wait is yours to serve, and the planner says so rather than burying it.

## The 15 providers in the library

Chosen for contrast rather than popularity, so that every gate type and every tier is represented.

| Provider | Tier | What gates you |
| --- | --- | --- |
| Airtable | T1 | Nothing, but you need TOS, privacy and support URLs first |
| GitHub | T1 | Nothing from GitHub. Each customer's org blocks OAuth apps by default |
| Atlassian (Jira, Confluence) | T1 | Nothing. Shared link works, with an unreviewed warning |
| Linear | T1 | Nothing |
| Notion | T1 | Nothing. The page picker is the real design problem |
| Discord | T2 | 100 servers, then verification; 10k users for privileged intents |
| Dropbox | T2 | 50 linked users starts a two-week clock, 500 is the ceiling |
| HubSpot | T2 | A warning banner the user must accept by typing "I accept the risk" |
| Slack | T2 | Unlisted apps throttled; Marketplace needs 10 workspaces first |
| Xero | T2 | A price list: 5 connections free, 50 for $35 AUD a month, certification at 1,000 |
| Microsoft 365 (Outlook, Graph) | T3 | Each customer's tenant admin, forever |
| Shopify | T3 | Review, including for unlisted apps |
| Zoom | T3 | Review before any external account can install |
| Google (Gmail, Drive, Calendar) | T4 | Verification, then CASA assessment, annually |
| Intuit QuickBooks Online | T4 | No production credentials until a questionnaire is approved |

Thirteen of the fifteen have a Composio-managed OAuth app, which looks like the wrong sample until you
notice it is the answer the guides exist to give. For a managed provider the correct recommendation is
usually **do not register your own**, and a developer only reaches that conclusion by reading what
registering would have cost: the cap, the review, the audit, the annual renewal. A guide that ends in
"do not do this" is still the guide that saved the week.

That leaves exactly three reasons to register your own anyway, and they are the same three on every
provider. **Branding**, because the consent screen names the app the user is trusting and on a managed
app that name is not yours. **Scopes**, because you can only request what the managed app requests.
**Quota**, because rate limits and user caps attach to the OAuth app, so a shared app is a shared
ceiling with a blast radius you do not control. Every managed guide states those three in place, next
to the managed banner, so the comparison is on the page rather than in the reader's head.

**Shopify and Xero are the other case**, and they are what the roughly 930 non-managed toolkits look
like. Shopify has no managed app and an unpublished review. Xero has no managed app and no review at
all for the scopes most agents need: just a price list, an annual security self-assessment above a
thousand connections, and a limit that belongs to the customer rather than to you, since each Xero
organisation can connect at most five uncertified apps.

## The live generation flow

Submit any app name or URL on the **Generate a guide** tab. The agent runs four visible stages:

1. **Resolve.** Identify the provider, and check it against the captured snapshot of Composio's managed
   OAuth directory. This step is deterministic, not a model call, because "is this toolkit in a list of
   159 names" should never be a guess.
2. **Research.** A web-search-grounded pass over the provider's own OAuth and approval documentation,
   asking the six questions that matter, including the one that is almost always buried: is there a cap
   on how many users can connect before approval is required.
3. **Verify.** A *separate* model pass that is given the draft and told to attack it, not improve it.
   Which claims does a provider document plainly support, and which are plausible guesses? Numbers of
   days, prices, user caps and turnaround times are called out as the claims most often invented.
4. **Assemble.** The guide is built client-side from the structured output. The evidence panel comes
   from the verifier, not the writer.

Generated guides are banner-marked as unverified agent drafts and default to the lowest confidence
level. This is deliberate. A guide that looks as authoritative as the researched ones but is not would
be worse than no guide at all, and the reviewer should be able to tell them apart at a glance.

### Seeing it run

Live generation needs a model, and a model needs either the claude.ai runtime or a server holding an
API key. The GitHub Pages link above has neither, so the Generate tab there says so immediately,
disables the button, and points here. Two ways to see the flow actually run:

- **Recording of one live run:** _<!-- RECORDING -->(link to be added)_. A single unfamiliar app,
  submitted and researched end to end, with the four stages and the evidence panel visible. This is
  the one to watch if you cannot open the claude.ai copy.
- **The claude.ai copy**, which is the same build with the artifact runtime behind it:
  <https://claude.ai/artifact/TkdY1dJZSVYQH5SPB47ULp>. It is private unless its owner has shared it
  with you.

Reviewers are welcome to submit an app the library has never seen; that is what the tab is for. What
it cannot do is sign in anywhere or open a developer portal, so every generated guide is labelled an
unverified draft and the second pass writes the evidence panel.

## Running it

No dependencies, no build toolchain, no API keys.

```bash
node build.mjs
```

That validates every guide file (required fields, tier in range, slug matches filename, every source an
https URL) and writes `dist/`. Then serve it:

```bash
cd dist && python3 -m http.server 8777 --bind 127.0.0.1
```

Open http://127.0.0.1:8777. The library works offline. Live generation needs the page to be served from
claude.ai, because the research agent uses the artifact runtime's `sample` capability with web search
rather than an API key of its own.

### Tests

```
npm test
```

Twenty-four tests over `src/lib/guide-schema.js`, which is the one place untrusted input lands. A
reviewer can type any app name into the generator, so model output reaches the renderer directly; the
renderer is defensive about text but not about shape. The tests feed it strings where arrays belong,
invented tier numbers, `javascript:` URLs and flattened objects, and check that it repairs rather than
throws, that non-https URLs never survive, and that a stated "not stated" is never read as a published
turnaround. The same file validates the curated library at build time, so both are held to one
standard, including the newer parts of the vocabulary: each scope band's own gate, and whether a
runway trigger reads as a ceiling, a condition or a wait.

### Deploying

`node build.mjs` writes a fully static `dist/` with no dependencies, so any static host serves it.

**GitHub Pages** (what the link above points at): `./scripts/publish-pages.sh` builds and force-pushes
`dist/` to the `gh-pages` branch. Nothing to install, nothing to sign into beyond the git access you
already have.

**Vercel:** `vercel.json` sets the build command and output directory, and `api/generate.js` is a
serverless function, so importing this repo in the Vercel dashboard works with no further
configuration. Two things are worth being precise about, because they are often confused:

- *Hosting on Vercel requires a Vercel account.* There is no anonymous deploy: the platform has to
  know whose project it is, for quota and billing. The repo being public does not change that. It is
  one sign-in, once, and it is not something this project can remove.
- *Live generation requires model access, which is a separate matter.* On claude.ai the page uses the
  artifact runtime and no key exists. Anywhere else there is no model in the browser, so the page
  posts to `/api/generate`, which calls the Messages API with `ANTHROPIC_API_KEY` from the
  environment. Without that variable the endpoint reports itself unavailable and the page falls back
  to the library, exactly as it does on GitHub Pages.

So the only thing Vercel buys over GitHub Pages is the serverless function, and the function only
does anything with a key set. Set `ANTHROPIC_API_KEY` in the Vercel project's environment variables
and the public URL gets live generation too. Leave it unset and Vercel is a slower way to get what
Pages already gives you. `MODEL_DEFAULT` and `MODEL_COMPLEX` optionally override the models.

**A warning about that endpoint.** `/api/generate` spends the API key of whoever deployed it, and a
public URL means the public can spend it. The function caps prompt length, output tokens, web
searches and continuations per call, but nothing caps the number of calls. Before leaving it running
anywhere that matters, put it behind authentication or a rate limiter. For a demo, set a low monthly
spend limit on the key itself and treat the deployment as disposable.

### Repository layout

```
src/index.html            page shell
src/app.css               design tokens and layout
src/app.js                router, rendering, Markdown export
src/agent.js              the three-pass live generation pipeline
src/data/guides/*.json    one file per provider, the source of truth
src/data/managed-auth.json  snapshot of Composio's 159 managed toolkits
src/lib/guide-schema.js   one definition of a valid guide, shared by build, agent and tests
api/generate.js           serverless Messages API backend, used off claude.ai
test/guide-schema.test.js the 24 tests
build.mjs                 validate and bundle into dist/
docs/VERIFICATION.md      what was checked, what was corrected, what failed
dist/                     generated, this is what gets deployed
```

Adding a provider means adding one JSON file and rebuilding. The schema is enforced by the build.

## Evidence: what I checked, corrected, and could not verify

The full log is in [docs/VERIFICATION.md](docs/VERIFICATION.md). The short version:

**Corrected.** Several widely repeated beliefs did not survive contact with the documentation. Unlisted
Shopify apps are *not* exempt from review; Shopify's own help pages say both listed and unlisted public
apps undergo it. HubSpot's two most-linked OAuth documentation pages now serve content for a legacy
product that could no longer be created after 23 June 2026. The Google page everyone cites for basic
verification returns 404, and the support article everyone cites for publishing status now serves a
different article.

**Verified by rendering, after automated fetching failed.** Intuit's documentation returns a 55-character
JavaScript shell to any plain HTTP fetch, so a research agent that scrapes without rendering gets
nothing and will either hallucinate or give up. Opened in a real browser, those pages yielded the
sharpest facts in the library: production credentials are withheld until an App Assessment Questionnaire
is approved, and the three App Store review stages have published response times of 10, 30 and 5
business days.

**Could not verify.** Salesforce's developer documentation returns 403 to automated fetching and its
help centre serves a loading shell, so there is no Salesforce guide rather than a guessed one. Discord's
verification help article returns 403, so the Discord guide states the 100-server threshold but no
timeline. Zoom's and HubSpot's rate limit pages both 404. Google publishes no price for a CASA
assessment, so this library quotes none, despite figures circulating in forums.

**Where the agent had to stop.** I tried to complete a real setup in GitHub's developer settings. The
registration form sits behind a sign-in wall, and entering someone's credentials is not something an
agent should do. That boundary is now a product feature rather than a limitation: every step in every
guide is tagged `agent`, `you`, or `provider`, so a developer can see at a glance which parts can be
automated and which need a human in a browser. The honest answer for most providers is that research,
scope selection and redirect URI configuration can be prepared for you, and the portal clicks cannot.

## Limitations

- **15 guides, not 100.** The brief asked for a demonstration rather than the full library. The schema,
  the validator and the renderer are built for 100; the constraint is research time per provider, which
  ran about twenty minutes each when done properly, and longer for the two whose documentation only
  renders with JavaScript.
- **Generated guides are not persisted server-side.** They are saved in the viewer's `localStorage` and
  can be copied out as Markdown. I chose this over the artifact database because database reads require
  the viewer to be signed in and exclude outside viewers with a link, which would have broken sharing
  for exactly the people meant to read a shared guide. The tradeoff is that a generated guide's URL only
  resolves in the browser that made it.
- **The live agent can search but cannot fetch a given URL,** and cannot sign in or attempt setup. It is
  a research assistant, not a setup bot. The library guides, researched with tools that *could* fetch
  and render pages, are a materially higher evidence tier, which is why the two are labelled differently.
- **Everything is a snapshot.** Deadlines inside the guides are already ticking: GitHub stops supporting
  non-expiring tokens for new apps on 5 January 2027, Shopify delists public apps using non-expiring
  offline tokens on 1 January 2027, and HubSpot deprecates OAuth v1 on 16 February 2027. Guides carry a
  research date for this reason.
- **No provider approval was actually completed.** Nothing here reports a review outcome I observed.
  Timelines come from providers' published figures, and are labelled with whether the basis is
  documentation or a community report.

## Known gaps

**Salesforce has no guide**, deliberately. Its developer documentation returned HTTP 403 to every
automated fetch, and a guide written from memory would have looked exactly as authoritative as the
fourteen that were read from source. An absent guide is the honest output of a failed fetch.

**Nothing here was tested against a live provider portal.** No OAuth app was registered, no plan was
bought, no review was submitted and no approval was waited out. Every figure is the provider's published
claim, read on the provider's own page on 22 December 2026, and each guide's evidence panel says which
claims could not be confirmed even on paper. Several of the sharpest numbers in the library, notably
Google's unresettable 100-user lifetime cap and Xero's five-uncertified-apps-per-organisation limit, are
documented in places a developer would only find after being bitten by them.

## Credentials

There are none in this repository, and the deployed page holds none. The live agent uses the artifact
runtime's own Claude access, scoped to whoever is viewing the page. No Composio API key is used; the
managed-directory check reads a committed snapshot instead, because the artifact sandbox blocks
cross-origin requests.
