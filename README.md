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
implied = TVL × category multiple × scale × momentum × maturity × breadth
```

- **Category multiple**: the median market-cap-to-TVL ratio of the snapshot's
  live-token protocols in the same category (each ratio clamped to
  [0.01, 2.5]), shrunk toward the global median with a prior weight of eight
  peers: `(n × category median + 8 × global median) / (n + 8)`. One loud
  peer cannot price a whole category; eight or more mostly can. Categories
  with no live peers use the global median. The multiple is clamped to
  [0.04, 1.10]. The market prices live tokens against TVL category by
  category; a pre-token protocol is priced the way its category is priced.
- **Scale**: live tokens trade at lower multiples as TVL grows. The model
  fits that slope from the live peers at run time (log multiple on log TVL,
  net of the category multiple; about −0.32 in this snapshot) and applies
  `(TVL / median live TVL)^beta`, clamped to [0.4, 2.5], so a giant is not
  priced like a minnow.
- **Momentum**: `1 + 0.004 × clamp(change_7d, −25, +50)`. One violent week
  cannot decide the board; unreported change counts as flat.
- **Maturity**: `0.75 + 0.45 × (1 − exp(−age_days / 540))`, age from
  `listed_at` to the snapshot date. Years run tokenless mean a proven user
  base; unknown age counts 0.92.
- **Breadth**: `1 + 0.02 × min(chains − 1, 10)`. Distribution a token would
  inherit, capped so chain count cannot swamp TVL.

The model checks itself leave-one-out on the snapshot's 128 live tokens:
price each one from the other 127 and the median prediction lands within
×3.9 of its real market cap (×5.2 without the scale factor). The dashboard
prints that check. Every value also carries an **evidence band** — the
category peers' first-to-third-quartile multiples, shrunk toward the global
quartiles with the same prior weight, priced through the same five
factors — and a **sensitivity rank**: where the protocol would sit if
everyone were priced at the global median multiple. Bands that overlap
mean the peer evidence cannot separate two protocols, whatever the point
ranks say; the dashboard's compare tray pins up to three protocols side by
side to make that visible.

No protocol name is special-cased: the same function scores every row, and
the dashboard prints each row's five factors so any value can be recomputed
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
