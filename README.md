# Blind Taste Test

Let your blind votes pick your AI model. Send a real prompt to four models from four makers at once. You rank the answers without knowing who wrote them. Then the labels come off: who wrote what, how fast it was, and what it cost. Every vote moves your own leaderboard, per kind of task. No sign-up: each browser gets its own space.

Then just ask. Each new prompt goes to your current winner for that kind of task, so the votes choose the model you actually use. Not sure about an answer? Blind-test the same prompt again, and the votes keep the pick honest.

Built for Netlify Unwrapped, week 2 (work tools).

## Ways to play

- **Today's blind taste:** one prompt a day for everyone. The four answers are poured once and shared, so a new visitor sees answers instantly and costs almost nothing.
- **Guess the model:** before the reveal, guess who wrote each answer: Claude, GPT, Gemini or Qwen. Your running score shows on the home page.
- **Challenge a friend:** after any reveal, share a link. Your friend tastes the same four answers blind, then sees how your rankings compare.
- **The blind leaderboard:** every visitor's votes combined, per kind of task, beside your own.
- **Sample prompts:** one tap fills the prompt box, so a first visit needs no typing.

## How it uses Netlify

- **AI Gateway** sends each prompt to Claude Sonnet 5.5, GPT-6.1 Sol, Gemini 3.8 Flash and Qwen4 35B (through OpenRouter). There are no API keys in this repo: AI Gateway injects each provider's key and base URL into the functions.
- **Netlify Database** keeps teams, tastings, the answers, votes, each team's Elo ratings and its asks. Migrations live in `netlify/database/migrations` and run on deploy.
- **Netlify Functions** serve the API. Each model runs in its own function call, so answers appear as each model finishes and no call hits a timeout waiting for the slowest.

## How a tasting works

1. Someone on the team writes a prompt and picks a task type (email, code, summary, analysis, brainstorm).
2. The server shuffles the four models into slots A to D. The browser only ever sees slot letters until it votes.
3. The browser asks each slot to run. Each call claims its slot in the database first, so a model never runs twice.
4. Each teammate ranks the answers. A ranking of n answers counts as every pairwise game between them, and updates Elo for that team and task type inside one transaction.
5. After voting, the reveal shows each model, its speed, its tokens, its estimated cost and the team's average place.

## How an ask works

1. Someone writes a prompt, picks a task type and presses **Ask your team's pick**.
2. The server picks the team's top-rated model for that task type. With no votes on that type yet, it takes the team's best model across all types, and with no votes at all, the first model in the lineup.
3. That one model answers. The answer shows who wrote it and why it was picked, plus its speed and cost.

## Run it

```bash
npm install
npx netlify login            # once
npx netlify init             # create or link the site
npx netlify deploy --prod    # AI Gateway activates after the first production deploy;
                             # deploy once more so the functions get its keys
npx netlify dev              # local dev, with the database and AI Gateway
```

Check that every model in the lineup answers:

```bash
npx netlify dev:exec npx tsx scripts/check-gateway.ts
```

Tests:

```bash
npm test                                         # unit tests
NETLIFY_DB_URL=postgres://... npm test           # plus the API tests against a real Postgres
```

## Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `ROUNDS_PER_TEAM_PER_DAY` | 12 | Tastings a team can start in 24 hours |
| `ROUNDS_PER_DAY_TOTAL` | 150 | Tastings across the whole site in 24 hours |
| `MODEL_CALL_TIMEOUT_MS` | 25000 | How long one model gets to answer |

The lineup and the price table are in `lib/models.ts`. Costs show only once prices are filled in there, from each maker's published price list.

## Privacy

AI Gateway does not store prompts or answers. This app does: they are kept in the team's database so the team can vote. The form asks people not to paste anything confidential.
