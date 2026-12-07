# Token Launch Radar

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/langitsembunyi/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/langitsembunyi/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for the [make.fun "Build the best token launch radar" bounty](https://make.fun/bounty/token-radar-01).

## What it does

`main.ts` (Node 22, standard library only) reads the sealed DefiLlama snapshot
at `/input/snapshot.json`, ranks every protocol the snapshot records with no
token that is a protocol in its own right, and writes:

- `/output/board.json` — the ranked board (rank, implied value, farm plan per row)
- `/output/data.js` — the dashboard's dataset, from the same board
- `/output/dashboard/` — the offline static dashboard (board, filters, detail views)
- `/output/screenshots/` — board, detail, and filtered views
- `/output/dossier.json` — written with `buildDossier` from `vendor/makefun-board.ts`

## The model

Implied value — what a token would be worth if the protocol's record stayed as
it is — is built only from the snapshot's own figures:

```
implied = TVL × category multiple × momentum × maturity × breadth
```

- **Category multiple**: the median market-cap-to-TVL ratio of the snapshot's
  live-token protocols in the same category (each ratio clamped to
  [0.01, 2.5]), shrunk toward the global median with a prior weight of eight
  peers: `(n × category median + 8 × global median) / (n + 8)`. One loud
  peer cannot price a whole category; eight or more mostly can. Categories
  with no live peers use the global median. The multiple is clamped to
  [0.04, 1.10]. The market prices live tokens against TVL category by
  category; a pre-token protocol is priced the way its category is priced.
- **Momentum**: `1 + 0.004 × clamp(change_7d, −25, +50)`. One violent week
  cannot decide the board; unreported change counts as flat.
- **Maturity**: `0.75 + 0.45 × (1 − exp(−age_days / 540))`, age from
  `listed_at` to the snapshot date. Years run tokenless mean a proven user
  base; unknown age counts 0.92.
- **Breadth**: `1 + 0.02 × min(chains − 1, 10)`. Distribution a token would
  inherit, capped so chain count cannot swamp TVL.

No protocol name is special-cased: the same function scores every row, and
the dashboard prints each row's four factors so any value can be recomputed
by hand. Protocols whose token already trades are set aside as the pricing
evidence, never ranked. The house watchlist is covered in full and treated
as a floor: above-floor protocols it left out and early protocols below the
$50M floor rank on the same terms.

Each row carries a seven-step farm plan derived from the protocol's own
record — its category decides the position, its chains the gas, its TVL the
size, its age the hold — with a cost and a time on every step.

## Layout

- `main.ts` — entry program: snapshot in, board + dashboard + dossier out
- `lib/model.ts` — the value model, category pricing, farm plans, gate checks
- `dashboard/index.html`, `dashboard/app.css`, `dashboard/app.js` — the page
- `vendor/makefun-board.ts` — the kit's dossier library, unchanged
- `screenshots/` — the three hand-in screenshots

Run locally with the kit's snapshot:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

"Records no token" is DefiLlama's record, never proof a token does not
exist. Implied value is this radar's claim about a hypothetical token, not a
prediction that one will launch.
