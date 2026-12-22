# OAuth Runway

**APM Integrations take-home assignment · Aditya Jain · 22 December 2026**

**Working experience (live):** <https://aditya-jain2004.github.io/composio-assignment/>

**Source repository:** <https://github.com/Aditya-Jain2004/composio-assignment>

---

## What it is

A reference for developers who need a provider OAuth app before their agent can launch.
Provider documentation already explains how to fill in the registration form. It almost never
says whether anything stands between registering and real users connecting, which is the only
question that moves a launch date.

So every guide keeps **two clocks apart**: how long until your own first connection works, and
how long until an arbitrary stranger can connect. It then names which of **five kinds of wait**
you are in, because the kind matters more than the length. A ten week published review can be
planned around by submitting ten weeks early. An unpublished queue cannot be planned against at
any lead time, so it has to start on day one and every downstream date stays conditional.

## What to look at first

1. **The planner** (`#plan`). Tick several providers and it works out which one sets your launch
   date, groups the rest by kind of wait, and orders the work by lead time rather than effort.
   It then runs the counterfactual no provider's own documentation can: how many of your apps
   Composio already covers, and specifically whether the one blocking you is managed.
2. **Any guide's scope ladder.** The same provider can be a fifteen minute job or an annual audit
   depending on what you request. Tick what your agent needs and it tells you which band you land
   in and what that band costs.
3. **The Generate tab.** Submit any app the library has never seen. An agent researches it live,
   a second agent is given the draft and told to attack it rather than improve it, and the
   evidence panel comes from the second pass. Live generation needs a model, so it runs on the
   claude.ai copy of the same build rather than on the static host. See *Seeing it run* in the
   README.
4. **`docs/VERIFICATION.md`.** What was checked, what was wrong and got corrected, and what could
   not be verified at all.

## The library

Fifteen providers, chosen for contrast rather than popularity, so every kind of gate appears:
Airtable, Atlassian, GitHub, Linear, Notion, Discord, Dropbox, Google, HubSpot, Slack, Xero,
Microsoft 365, Shopify, Zoom and Intuit QuickBooks.

Thirteen of the fifteen have a Composio-managed OAuth app, which is the point rather than an
accident: for a managed provider the correct recommendation is usually *do not register your own*,
and a developer only reaches that conclusion by reading what registering would have cost. Each
managed guide states the three reasons to register one anyway, in place: branding, scopes, quota.
Shopify and Xero are the other case, and they are what the roughly 930 non-managed toolkits look
like.

## A few things the research turned up

- Google's unverified-app cap is **100 users for the lifetime of the project** and cannot be
  reset. Burning it on internal testing is unrecoverable.
- On **Xero the first limit you hit is not yours**: each Xero organisation can connect at most
  five uncertified apps, so you compete for a slot with every other uncertified tool your
  customer runs. Nothing in Xero's setup flow mentions it.
- The common belief that an unlisted app skips review is **false on Shopify**, where the
  documentation says both listed and unlisted public apps are reviewed.
- **Slack's real constraint is not review.** Public distribution needs no approval, but unlisted
  apps are throttled to one history call a minute, and you cannot submit to the Marketplace until
  ten workspaces already use the app.
- Several of the most-cited documentation URLs for this topic are **dead**, and three providers
  (Intuit, Xero, Salesforce) return nothing to automated fetching. Intuit and Xero were read in a
  real browser. Salesforce has no guide rather than a guessed one.

## Limitations, stated plainly

- Fifteen guides, not one hundred. The schema, validator and renderer are built for a hundred;
  the constraint is research time per provider.
- **Nothing was tested against a live provider portal.** No OAuth app was registered, no plan was
  bought, no review was submitted. Every figure is the provider's published claim, read on the
  provider's own page, and each guide's evidence panel lists what could not be confirmed.
- No credentials are in the repository or the deployed page.
- Generated guides are saved in the viewer's browser and can be copied out as Markdown, so a
  generated guide's URL only resolves in the browser that made it.

Full setup, decisions and limitations are in the repository README.
