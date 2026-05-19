# Settlement Readiness Review for Vs Deals

## Slice chosen

I focused on **pre-settlement readiness review for Vs deals with recoup ambiguity**.

The prototype adds a review layer to the settlement page that detects ambiguous Vs deal terms, recoup treatment, and deduction-order risk before Mariana treats the payout as ready. For the Coastal Spell dispute, it compares the two valid interpretations of the same deal language, explains the $720 difference, flags the disputed recoup, and generates a tour-manager-ready walkthrough with an audit trail.

I did not try to build a universal settlement calculator. The point of this slice is narrower: help Mariana know when a settlement is not self-explanatory, and give her a defensible way to explain the math before the 2am conversation becomes a Monday dispute.

## Why this slice

The core issue is not just that Greenroom cannot calculate every deal type. The spreadsheet is doing three jobs Greenroom does not currently do well:

1. interpreting ambiguous deal language,
2. showing every line of math to the tour manager,
3. creating a paper trail the agent can understand the next morning.

The repo data supports this focus. In the seeded dataset, Vs deals are the largest deal type: 188 out of 537 deals. The current in-app calculator reliably supports flat and percentage-of-gross deals, which together cover 201 out of 537 deals. That means roughly 63% of deals fall outside the current calculator's reliable scope.

The interviews also pointed to the same leverage point:

- Mariana said settlement is a conversation, not a calculation.
- Diego, the tour manager, wants to see the math before he signs.
- Marcus, the GM, cares less about one-night concessions than about agent relationship damage.
- Sarah, the agent, described good settlement as itemization, provenance, and tone.

The Coastal Spell dispute is the clearest example. The phrase "marketing recoup of $900 against gross" could be read two ways: as a separate deduction outside the expense cap, or as part of the capped expense bucket. That ambiguity created a $720 concession, several hours of cleanup, and avoidable friction with WME.

## What I built

I added a **Settlement readiness** panel to `/shows/[id]/settle`.

For the Coastal Spell settlement, the panel shows:

- readiness status: "Needs review before settlement";
- detected deal: `$5000 guarantee vs 80% of net`;
- marketing recoup detection;
- risk flags for unsupported Vs deal logic, disputed recoup, ambiguous deal language, post-dispute note amendment, and lifecycle/signoff mismatch;
- side-by-side calculation comparison:
  - venue original read: `$14456` net basis and `$11565` payout before concession;
  - resolved agent read: `$12285` payout;
  - dispute exposure: `$720`;
- a tour-manager walkthrough draft;
- an audit trail explaining which sources were used.

The prototype is intentionally transparent. It does not pretend an AI model has perfect authority. It treats free-text notes as high-signal, compares them against structured records, and asks for human confirmation when a term is ambiguous.

## Design choices

### 1. Readiness before automation

I chose a "readiness review" rather than an auto-settle button because the painful moment is not only arithmetic. The painful moment is when Mariana is tired, the tour manager is tired, and a vague deal term has to be interpreted live.

The product should say: "This settlement is risky. Here is why. Here is the conversation you need to have."

### 2. Show both interpretations

For ambiguous recoup treatment, there may not be one obviously correct answer. Showing both interpretations is more honest than hiding the ambiguity behind a single AI-generated payout.

In the Coastal Spell case, both readings were plausible. The product should make that visible.

### 3. Build trust through provenance

Sarah's agent-side feedback was especially important: good settlement needs itemization, provenance, and tone. That means the UI should explain where each number came from and avoid sounding like a fait accompli.

The walkthrough is written as something Mariana can use with a tour manager, not as a finance dashboard.

### 4. Deterministic prototype, AI-shaped product

In production, this would likely use an LLM or extraction model to parse deal notes, detect ambiguous clauses, and suggest structured terms. For the prototype, I used deterministic logic so the demo is reproducible and easy to inspect.

That is also a product choice: AI should amplify Mariana's judgment, not replace it.

## What I cut

I deliberately did not build:

- a universal settlement calculator;
- support for every deal type;
- full agent collaboration;
- payment/wire workflow;
- receipt ingestion;
- expense chasing;
- margin forecasting;
- full dispute management.

Those are real problems, but they are adjacent. The narrow leverage point here is preventing ambiguous deal terms from becoming a 2am trust problem.

Expense readiness is especially painful, but it is a separate operational data problem. I would address it next, not inside this first slice.

## How I would validate it

### Qualitative validation

I would test this with:

- 5 bookers at venues with high Vs deal volume;
- 3 tour managers;
- 2 agents;
- 2 GMs who approve settlements.

I would ask them to review real historical settlements and compare:

1. current Greenroom page,
2. their spreadsheet,
3. the Settlement readiness panel.

The key question: does this make the settlement easier to explain and easier to trust?

### Quantitative metrics

Primary metric:

- percentage of Vs settlements completed in Greenroom instead of spreadsheets.

Secondary metrics:

- time from show end to tour manager signoff;
- number of next-day agent clarification emails;
- dispute rate on recoup-related settlements;
- percentage of settlements sent with unresolved high-risk flags;
- GM approval time;
- manual override rate.

Guardrails:

- incorrect payout incidents;
- support tickets about settlement math;
- users blindly accepting AI interpretation without review.

## What I would ship next

Next, I would turn this from a post-show explanation layer into a pre-show prevention workflow.

The next version should run a Wednesday readiness check for upcoming shows and flag:

- ambiguous recoup language;
- missing expense-cap treatment;
- hospitality cap risk;
- structured fields that conflict with free-text notes;
- settlement statuses that conflict with signoff text.

The longer-term product direction is a shared canonical deal record: venue, agent, and tour manager should not be reconciling three different versions of the truth after the show. Settlement should become a structured collaboration, not an asymmetric PDF sent the next morning.

