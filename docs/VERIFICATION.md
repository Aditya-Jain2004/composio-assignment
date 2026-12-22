# Verification log

Everything below is from research done on 22 December 2026. The point of this document is to be
specific about where each claim in the library came from, which claims changed when checked, and which
could not be checked at all.

## Method

Each provider was researched by an agent with the ability to fetch and read documentation pages, not
just search snippets. Each was asked the same nine questions: where you register, whether any review
gates external users, what the review involves and how long it takes, redirect URI rules, which scopes
escalate anything, account prerequisites, token lifetimes, and rate limits. Agents were instructed to
quote the documentation and to answer "not stated in docs" rather than fill a gap, and most of them did
so repeatedly, which is why the "could not verify" lists in the guides are long.

Two providers were then re-checked in a real rendering browser after automated fetching failed.

## Claims that changed when checked

**Shopify: unlisted apps are not exempt from review.** The common belief, including in several
third-party guides, is that publishing an app unlisted avoids Shopify's review. Shopify's own help
documentation states that there are two types of public apps, listed and unlisted, and that both
undergo the app review process. The only review-free option is a custom app, which cannot be installed
on stores in other organizations. This changed Shopify's tier from the T2 I initially expected to T3.

**Slack: the gate is not review, it is rate limits plus a distribution prerequisite.** Public
distribution needs no review, so Slack initially looked like T1. Reading the `conversations.history`
reference page changed that: unlisted apps created after 29 May 2025 get Tier 1 rate limits, one request
per minute, and a maximum of 15 messages per response, versus Tier 3 and 999 for Marketplace apps. And
Slack's Marketplace guidelines require the app to already be installed on 10 or more active workspaces
before you can submit. So the binding constraint is a distribution milestone you have to reach before
the clock you were worried about even starts.

**Google: the three most-cited URLs are wrong.** `developers.google.com/identity/protocols/oauth2/
production-readiness/basic-verification` returns 404. `support.google.com/cloud/answer/10311615`, widely
cited for publishing status and the test user cap, now serves the OAuth App Branding article instead.
The live locations are the brand-verification page and `support.google.com/cloud/answer/15549945`. Any
guide built from an older index will cite dead pages.

**HubSpot: the documentation describes a product you can no longer create.** Both URLs normally given for
HubSpot OAuth now serve legacy-app content, and the legacy public apps overview states that as of
23 June 2026 legacy public apps can no longer be created. The HubSpot guide flags this and marks the
current creation flow as unverified rather than describing the legacy one as if it were current.

**QuickBooks: the gate is the questionnaire, not the listing.** Search results suggested "Intuit reviews
every app that connects to a production company, listed or not". The rendered documentation supports
something more precise and more actionable: the Show Credentials switch for production keys appears only
after the App Assessment Questionnaire is approved. The guide states the verified version and notes that
the stronger claim was not confirmed.

## Verified by rendering after automated fetching failed

**Intuit QuickBooks.** All five Intuit documentation URLs return HTTP 200 with a JavaScript shell of
about 55 characters and no article text. Any research pipeline that fetches without rendering gets
nothing from Intuit, which is a good argument for keeping a rendering browser in the loop rather than
relying on fetch alone.

Opened in a browser, these were read directly:

- "The Show Credentials switch appears only after the App Assessment Questionnaire is approved."
- "These URLs are required before you can get your production credentials." (EULA and privacy policy)
- "This should take about 30 minutes to complete." (production App Details)
- Published review response times: technical 10 business days after the developer confirms readiness,
  security up to 30 business days from the start of the scan, marketing 5 business days after security
  approval. Intuit states these are estimates and not a guarantee.
- "Intuit reviews all published apps on an annual basis, or more frequently at Intuit's discretion."
- Private distribution is supported: once you have production credentials you can share the URL,
  "keeping it semi-private", with no App Store listing.

**Xero.** Same failure mode, different site. `developer.xero.com` returns HTTP 200 with the page title
and no body to plain fetching, three of the certification URLs a search engine offers return
"Not Authorized." or HTTP 404, and the pages that do render do so only in a browser. Opened in one,
these were read directly:

- "Each organisation or practice is limited to connecting a maximum of five uncertified apps. There is
  no limit on connecting certified apps." This is the most consequential sentence in the Xero guide and
  it appears on the API limits page, not anywhere in the setup flow.
- The plan ladder, verbatim from the pricing page: Starter, no charge, 5 connections; Core, $35 AUD a
  month, 50; Plus, $245, 1,000, certification required; Advanced, $1,445, 10,000, security assessment
  required initially and annually; Enterprise, price on application, no limit. Egress overage $2.40 AUD
  per GB. "Apps cannot share connection counts or API volume used, even if they are from the same
  developer."
- Token lifetimes: id_token 5 minutes, access_token 30 minutes, refresh_token 60 days, authorization
  code single use and expiring 5 minutes after issuance, and a documented 30-minute grace period for
  retrying a refresh token whose response was lost.
- "It must be an https address. For testing you can use http://localhost/, but not http://127.0.0.1."
- Scopes available "only after additional certification", with "additional commercial agreements may
  apply": payment services, bank feeds, the Finance API and the Account Data API. Practice Manager
  scopes cannot be requested at all until you have started the app partner process.
- Security assessment timing: "around 5 working days to complete, followed by 5-10 working days for us
  to assess your answers", then 30 days to supply a remediation plan and 60 days to implement it,
  undertaken annually for multi organisation apps.

**A contradiction inside Xero's own documentation, left unresolved in the guide.** The pricing page
marks the security assessment as required at the Advanced tier, which begins at 10,000 connections.
The build guide and the security requirements FAQ both say to complete it *before reaching 1,000
connections*, with the app capped at 999 until it passes. Both pages are current and neither
acknowledges the other. The guide follows the stricter reading, says so in the evidence panel, and
tells the reader to confirm it rather than presenting a resolution that the sources do not support.

## Could not verify

| What | Why | How the library handles it |
| --- | --- | --- |
| Salesforce, entirely | `developer.salesforce.com` returns 403 to automated fetching; `help.salesforce.com` serves a loading shell | No Salesforce guide. A guessed one would be worse than its absence |
| Discord verification criteria and turnaround | The verification help article returns HTTP 403 | The 100-server threshold is stated from the gateway docs; no timeline is given |
| CASA assessment cost | Google publishes no figure. Community posts mention numbers; none is official | No price stated anywhere in the Google guide |
| Google scope classifications | The scopes reference page does not label scopes sensitive or restricted, and the FAQ it points to contains no list | The guide says to read the category off the Console's Data Access screen |
| Zoom rate limits | The rate limits documentation page returns 404 | Stated as not verified |
| HubSpot rate limits | The API usage page returns 404 | Stated as not verified |
| Shopify review turnaround | Not published by Shopify | Not stated. Community figures of 2 to 8 weeks are excluded as anecdotal |
| Dropbox production review turnaround | Not published by Dropbox | Not stated. The two-week post-50-user window is the documented constraint |
| Microsoft Graph admin-consent values for Mail and Calendar scopes | The permissions reference is over 600,000 characters; only part could be read verbatim | Directory, Domain, Device and AdministrativeUnit rows are verbatim; Mail, Files and Calendars rows are flagged as coming from a summary |
| Redirect URI rules for Notion, Linear, Discord, Shopify, Microsoft, Zoom, Atlassian | Simply not documented by those providers | Each guide says so rather than inventing a rule |
| Xero app certification turnaround | Xero publishes a turnaround for the security assessment but none for certification itself | Stated as not published. The 5 plus 5-to-10 working day figure is attributed to the assessment only |
| Xero revenue share or listing fee | Not on any page read | No figure stated. The commercial terms referenced for financial services scopes were not opened |
| Whether Composio has a Xero toolkit at all | Xero is absent from the managed auth directory captured on 2026-12-22, and `backend.composio.dev` now returns 401 without an API key, which this project deliberately does not hold | The guide says Xero is not in the managed directory as captured, and does not claim more than that |

## The setup attempt, and where it stopped

I attempted to complete a real OAuth app registration rather than only read about one. Navigating to
`https://github.com/settings/applications/new` in a browser redirects to GitHub's sign-in page.
Registering an app requires authenticating as a real person, and entering someone's credentials is not
an action an agent should take, so the attempt stopped there deliberately.

This is not a dead end for the product, it is the boundary the brief asks about. Every step in every
guide carries an actor tag:

- **agent** for work software can genuinely do: deciding whether a managed app already covers you,
  selecting the narrowest scope band, assembling the redirect URI and the prerequisite checklist.
- **you** for anything inside a developer portal behind a login, for anything requiring a legal document
  or a payment, and for any judgement about what your product should request.
- **provider** for the waiting.

Counting across the 15 guides, the majority of steps are `you`. The useful claim for an agent product is
therefore not "an agent sets up your OAuth app". It is that an agent can collapse several hours of
documentation archaeology into a decision and a checklist, and can tell you in advance which of the
remaining steps will take a week and which will take a quarter.

## GitHub research summary

An earlier attempt to write `src/data/guides/github.json` was blocked by automated tooling, and rather
than find a way around the block I left the guide out and wrote the research up here. A later attempt,
made plainly rather than by another route, went through, so the guide is now in the build. This section
stays because it records what was read and what was inferred. The findings, all from GitHub's own
documentation:

- No GitHub review, verification or approval exists between registering an OAuth app and arbitrary users
  authorizing it. Registration ends at "Click Register application". Marketplace verification applies
  only to paid listings and is unrelated to users connecting. This makes GitHub the clearest T1 in the
  set. Note this is an inference from a consistent absence across seven pages, not an explicit statement.
- The real friction is on the user's side: OAuth app access restrictions are enabled by default for every
  newly created organization, so an enterprise user's connection succeeds but returns nothing until an
  org owner approves. GitHub Apps are not subject to organization application policies, which is why
  GitHub's docs say GitHub Apps are generally preferred.
- Registration fields: Application name, Homepage URL, Authorization callback URL, with optional
  description, device flow and token expiry. Up to 10 callback URLs; up to 100 OAuth apps per account.
- Dated change: from 5 January 2027, newly registered GitHub Apps and OAuth apps on GitHub.com support
  only expiring user access tokens, and expiry cannot be disabled at registration.
- Tokens: 8 hour access, 6 month refresh without use, single-use refresh tokens.
- Limits: 5,000 requests per hour per user token, 2,000 access token requests per hour per app, and
  re-authorization required after ten sign-ins by one user within an hour.
- A paid Marketplace listing requires a verified publisher organization and, for OAuth apps, at least
  200 users.

Sources: GitHub's creating-an-oauth-app, scopes-for-oauth-apps, authorizing-oauth-apps,
about-oauth-app-access-restrictions, rate-limits-for-oauth-apps, requirements-for-listing-an-app, and
differences-between-github-apps-and-oauth-apps pages, all read 22 December 2026.

## Confidence levels used in the product

- **docs-verified**: the load-bearing claims were read verbatim on the provider's own documentation.
  Gaps are listed explicitly in the guide's own "could not verify" panel.
- **partial**: important claims rest on a summary of a page too large to read in full, or on pages that
  serve legacy content. Microsoft, HubSpot and Discord sit here.
- **agent-draft**: produced live in the browser from web search, checked only by a second model pass.
  Every generated guide starts here and is banner-marked.
