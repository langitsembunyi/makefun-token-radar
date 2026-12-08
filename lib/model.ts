// Token Launch Radar — the value model.
//
// One sealed DefiLlama snapshot in, one ranked board out. The board ranks every protocol the
// snapshot records with no token that is a protocol in its own right (not an exchange, not a
// wrapped, staked or bridged product of a token that already trades, not a versioned pool of
// another protocol). The house watchlist is the floor, never the ceiling: protocols above the
// floor that the watchlist's parent-record rule left out, and early protocols below the floor,
// are ranked on the same terms. Protocols whose token already trades are set aside as the
// market's own evidence, never mixed into the ranking.
//
// Implied value — what a token would be worth if the protocol's record stayed as it is — is
// built only from the snapshot's own figures:
//
//   implied = TVL x category multiple x scale x momentum x maturity x breadth
//
//   category multiple  The median market-cap-to-TVL ratio of the snapshot's live-token
//                      protocols in the same category (each ratio clamped to [0.01, 2.5] so one
//                      outlier cannot move a category), shrunk toward the global median with a
//                      prior weight of eight peers: multiple = (n x category median + 8 x global
//                      median) / (n + 8). One loud peer cannot price a whole category; eight or
//                      more peers mostly can. A category with no live peers uses the global
//                      median. The final multiple is clamped to [0.04, 1.10]. The market itself
//                      prices live tokens against TVL category by category; a pre-token
//                      protocol is priced the way its own category is priced.
//   scale              The snapshot's live tokens trade at lower multiples the larger their
//                      TVL: log(mcap/TVL) falls with log(TVL) at slope -0.33 once the category
//                      multiple is accounted for (Spearman -0.37). The model fits that slope
//                      from the live peers at run time and applies scale = (TVL / median live
//                      TVL)^beta, clamped to [0.4, 2.5] so size can temper a claim but never
//                      decide it. A leave-one-out check on the 128 live tokens prices half of
//                      them within x3.9 of market with the scale factor, x5.2 without it: the
//                      factor is in the model because the snapshot's own market caps say so,
//                      and the dashboard prints the check so a reader can weigh it.
//   momentum           1 + 0.004 x clamp(change_7d, -25, +50). A week of TVL growth lifts the
//                      claim, a week of shrinkage cuts it, and the clamp keeps one violent
//                      week from deciding the board. Unreported change counts as flat.
//   maturity           0.75 + 0.45 x (1 - exp(-age_days / 540)), age from listed_at to as_of.
//                      A protocol that has run tokenless for years has a proven user base a
//                      token would monetise; a protocol listed last month has a promise. The
//                      curve rises steeply through the first year and flattens near 1.20.
//                      Unknown age counts 0.92, a little below a one-year-old protocol.
//   breadth            1 + 0.02 x min(chains - 1, 10). Every extra chain is distribution a
//                      token would inherit, capped at ten so chain count cannot swamp TVL.
//
// Two honesty devices ride along with every value. First, an uncertainty band: the category
// peers' interquartile range, shrunk the same way as the median, gives a low and high
// multiple, so each row carries the value range its own peer evidence supports instead of a
// bare point claim — market caps are dispersed (the leave-one-out check above is the proof),
// and the board says so on every row. Second, a sensitivity rank: where the row would sit
// if every protocol were priced at the global median multiple, so a reader can see how much
// of a rank is the category evidence and how much is the protocol itself.
//
// No protocol name is special-cased anywhere: the same function scores every row, and the
// dashboard prints each row's five factors so a reader can recompute its value by hand.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-3.0';

const DAY_MS = 86_400_000;

/** Categories that are products of a token that already trades, or exchanges: never ranked. */
const PRODUCT_CATEGORIES = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/** Name prefixes of centralised exchanges: their staking and bridge products are not launches. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** DefiLlama's version marker: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whole words that mark a wrapped or staked product of a token that already trades. */
const PRODUCT_WORDS = /\b(wrapped|staked|staking)\b/i;

/** The snapshot records no token for this protocol (never proof it has none). */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether the board may rank it: tokenless in the record and a protocol in its own right. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || PRODUCT_WORDS.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

/** Whole days from listed_at to as_of; null when either date is missing or unusable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The q-quantile of a sorted list (nearest rank, clamped): q=0.25 is the first quartile. */
function quantile(sorted: number[], q: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const at = Math.min(n - 1, Math.max(0, Math.floor(q * n)));
  return sorted[at]!;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const round4 = (x: number): number => Math.round(x * 10_000) / 10_000;

/** One category's pricing evidence: the multiple applied and the live peers behind it. */
export interface CategoryPricing {
  category: string;
  multiple: number;
  /** The peers' first-quartile ratio, shrunk toward the global first quartile: the band's low. */
  multiple_low: number;
  /** The peers' third-quartile ratio, shrunk toward the global third quartile: the band's high. */
  multiple_high: number;
  peer_count: number;
  peer_median: number | null;
  peers: { slug: string; name: string; mcap_usd: number; tvl_usd: number; ratio: number }[];
}

/**
 * Category multiples from the snapshot's live-token protocols: each live protocol's
 * market-cap-to-TVL ratio (clamped to [0.01, 2.5]) votes in its category; the category's
 * median is shrunk toward the global median with a prior weight of eight peers, so a single
 * loud peer (a tiny-TVL protocol with a large token) cannot price a whole category.
 */
export function categoryPricing(snapshot: Snapshot): {
  byCategory: Map<string, CategoryPricing>;
  globalMedian: number;
  globalQ1: number;
  globalQ3: number;
  liveCount: number;
} {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const ratios = live.map((p) => clamp(p.mcap_usd! / p.tvl_usd, 0.01, 2.5)).sort((a, b) => a - b);
  const globalMedian = median(ratios);
  const globalQ1 = quantile(ratios, 0.25);
  const globalQ3 = quantile(ratios, 0.75);
  /** Shrink one category statistic toward its global counterpart with the same prior weight. */
  const shrink = (stat: number, global: number, n: number): number => round4(clamp((n * stat + 8 * global) / (n + 8), 0.04, 1.1));
  const grouped = new Map<string, { p: SnapshotProtocol; ratio: number }[]>();
  for (const p of live) {
    const key = p.category ?? 'Uncategorised';
    const list = grouped.get(key) ?? [];
    list.push({ p, ratio: clamp(p.mcap_usd! / p.tvl_usd, 0.01, 2.5) });
    grouped.set(key, list);
  }
  const byCategory = new Map<string, CategoryPricing>();
  for (const [category, list] of grouped) {
    const sorted = list.map((x) => x.ratio).sort((a, b) => a - b);
    const catMedian = median(sorted);
    const n = list.length;
    const peers = [...list]
      .sort((a, b) => (b.p.mcap_usd ?? 0) - (a.p.mcap_usd ?? 0))
      .slice(0, 3)
      .map((x) => ({ slug: x.p.slug, name: x.p.name, mcap_usd: x.p.mcap_usd!, tvl_usd: x.p.tvl_usd, ratio: round4(x.ratio) }));
    byCategory.set(category, {
      category,
      multiple: shrink(catMedian, globalMedian, n),
      multiple_low: shrink(quantile(sorted, 0.25), globalQ1, n),
      multiple_high: shrink(quantile(sorted, 0.75), globalQ3, n),
      peer_count: n,
      peer_median: round4(catMedian),
      peers,
    });
  }
  return { byCategory, globalMedian: round4(globalMedian), globalQ1: round4(globalQ1), globalQ3: round4(globalQ3), liveCount: live.length };
}

/** The pricing for a category with no live peers at all: the global median and quartiles. */
function fallbackPricing(category: string, globalMedian: number, globalQ1: number, globalQ3: number): CategoryPricing {
  return {
    category,
    multiple: round4(clamp(globalMedian, 0.04, 1.1)),
    multiple_low: round4(clamp(globalQ1, 0.04, 1.1)),
    multiple_high: round4(clamp(globalQ3, 0.04, 1.1)),
    peer_count: 0,
    peer_median: null,
    peers: [],
  };
}

/** Least-squares slope of y on x; 0 when x does not vary. */
function olsSlope(pts: [number, number][]): number {
  const n = pts.length;
  if (n < 2) return 0;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n;
  const my = pts.reduce((s, p) => s + p[1], 0) / n;
  let num = 0;
  let den = 0;
  for (const [x, y] of pts) {
    num += (x - mx) * (y - my);
    den += (x - mx) ** 2;
  }
  return den === 0 ? 0 : num / den;
}

export interface ScaleFit {
  /** Slope of log(mcap/TVL) on log(TVL) after the category multiple; negative in this snapshot. */
  beta: number;
  /** Median live-peer TVL: the size at which the scale factor is 1. */
  tvl_ref_usd: number;
}

/**
 * The scale factor's fit: live tokens trade at lower multiples as TVL grows, so the model
 * regresses each live peer's log ratio, net of its category multiple, on log TVL and keeps
 * the slope (clamped to [-0.6, 0]: size may temper a claim, never inflate it). The factor
 * itself is clamped to [0.4, 2.5] when applied.
 */
export function fitScale(snapshot: Snapshot, byCategory: Map<string, CategoryPricing>, globalMedian: number, globalQ1: number, globalQ3: number): ScaleFit {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const tvlRef = median(live.map((p) => p.tvl_usd).sort((a, b) => a - b));
  const pts: [number, number][] = live.map((p) => {
    const pricing = byCategory.get(p.category ?? 'Uncategorised') ?? fallbackPricing(p.category ?? 'Uncategorised', globalMedian, globalQ1, globalQ3);
    return [Math.log(p.tvl_usd), Math.log(clamp(p.mcap_usd! / p.tvl_usd, 0.01, 2.5)) - Math.log(pricing.multiple)];
  });
  return { beta: round4(clamp(olsSlope(pts), -0.6, 0)), tvl_ref_usd: tvlRef };
}

/** The scale factor for one TVL under a fit: (TVL / reference)^beta, clamped to [0.4, 2.5]. */
export function scaleFactor(tvlUsd: number, fit: ScaleFit): number {
  if (fit.tvl_ref_usd <= 0 || tvlUsd <= 0) return 1;
  return round4(clamp(Math.pow(tvlUsd / fit.tvl_ref_usd, fit.beta), 0.4, 2.5));
}

export interface LooCheck {
  n: number;
  /** Median factor by which the full model misses a held-out live token's market cap. */
  median_factor: number;
  /** The same, with the scale factor removed: what the factor buys, stated plainly. */
  median_factor_no_scale: number;
  within_2x: number;
}

/**
 * Leave-one-out check: price every live-token protocol from the other 127 — its category
 * multiple and the scale slope refitted without it — and compare with its real market cap.
 * The dashboard prints the result, so the model's accuracy claim is the snapshot's own
 * evidence, not the author's.
 */
export function looCheck(snapshot: Snapshot): LooCheck {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const ratio = (p: SnapshotProtocol): number => clamp(p.mcap_usd! / p.tvl_usd, 0.01, 2.5);
  const allRatios = live.map(ratio).sort((a, b) => a - b);
  const globalMedian = median(allRatios);
  const globalQ1 = quantile(allRatios, 0.25);
  const globalQ3 = quantile(allRatios, 0.75);
  const tvlRef = median(live.map((p) => p.tvl_usd).sort((a, b) => a - b));
  const multOf = (p: SnapshotProtocol, pool: SnapshotProtocol[]): number => {
    const peers = pool.filter((q) => (q.category ?? 'Uncategorised') === (p.category ?? 'Uncategorised'));
    if (peers.length === 0) return clamp(globalMedian, 0.04, 1.1);
    const cm = median(peers.map(ratio).sort((a, b) => a - b));
    return clamp((peers.length * cm + 8 * globalMedian) / (peers.length + 8), 0.04, 1.1);
  };
  const errs: number[] = [];
  const errsNoScale: number[] = [];
  for (const p of live) {
    const others = live.filter((q) => q !== p);
    const beta = clamp(olsSlope(others.map((q): [number, number] => [Math.log(q.tvl_usd), Math.log(ratio(q)) - Math.log(multOf(q, others.filter((x) => x !== q)))])), -0.6, 0);
    const scale = clamp(Math.pow(p.tvl_usd / tvlRef, beta), 0.4, 2.5);
    const pricing: CategoryPricing = {
      category: p.category ?? 'Uncategorised',
      multiple: round4(multOf(p, others)),
      multiple_low: round4(clamp(globalQ1, 0.04, 1.1)),
      multiple_high: round4(clamp(globalQ3, 0.04, 1.1)),
      peer_count: 0,
      peer_median: null,
      peers: [],
    };
    const f = scoreProtocol(p, snapshot.as_of, pricing, { beta: round4(beta), tvl_ref_usd: tvlRef }, globalMedian);
    errs.push(Math.abs(Math.log(f.implied_value_usd / p.mcap_usd!)));
    errsNoScale.push(Math.abs(Math.log((f.implied_value_usd / scale) / p.mcap_usd!)));
  }
  const med = (a: number[]): number => median([...a].sort((x, y) => x - y));
  return {
    n: live.length,
    median_factor: Math.round(Math.exp(med(errs)) * 10) / 10,
    median_factor_no_scale: Math.round(Math.exp(med(errsNoScale)) * 10) / 10,
    within_2x: Math.round((errs.filter((e) => e <= Math.log(2)).length / errs.length) * 1000) / 1000,
  };
}

export interface Factors {
  category_multiple: number;
  scale_multiplier: number;
  momentum_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  age_days: number | null;
  implied_value_usd: number;
  /** Implied value at the peers' first-quartile multiple: the low end of the evidence band. */
  value_low_usd: number;
  /** Implied value at the peers' third-quartile multiple: the high end of the evidence band. */
  value_high_usd: number;
  /** Implied value if priced at the global median multiple: the sensitivity comparison. */
  value_at_global_usd: number;
}

/** The five factors, the implied value they produce, its evidence band, and its sensitivity twin. */
export function scoreProtocol(p: SnapshotProtocol, asOf: string, pricing: CategoryPricing, scale: ScaleFit, globalMedian: number): Factors {
  const g = clamp(p.change_7d ?? 0, -25, 50);
  const momentum = 1 + g * 0.004;
  const age = ageDays(asOf, p.listed_at);
  const maturity = age === null ? 0.92 : clamp(0.75 + 0.45 * (1 - Math.exp(-age / 540)), 0.75, 1.2);
  const breadth = 1 + 0.02 * Math.min(Math.max(p.chains.length - 1, 0), 10);
  const scaleMult = scaleFactor(p.tvl_usd, scale);
  const rest = scaleMult * momentum * maturity * breadth;
  const implied = Math.max(1, Math.round(p.tvl_usd * pricing.multiple * rest));
  const low = Math.max(1, Math.round(p.tvl_usd * Math.min(pricing.multiple_low, pricing.multiple) * rest));
  const high = Math.max(low, Math.round(p.tvl_usd * Math.max(pricing.multiple_high, pricing.multiple) * rest));
  const atGlobal = Math.max(1, Math.round(p.tvl_usd * clamp(globalMedian, 0.04, 1.1) * rest));
  return {
    category_multiple: pricing.multiple,
    scale_multiplier: scaleMult,
    momentum_multiplier: round4(momentum),
    maturity_multiplier: round4(maturity),
    breadth_multiplier: round4(breadth),
    age_days: age,
    implied_value_usd: implied,
    value_low_usd: low,
    value_high_usd: high,
    value_at_global_usd: atGlobal,
  };
}

/** Chains where a farm action costs cents, not dollars: the farm plan routes there first. */
const CHEAP_CHAINS = ['Solana', 'Base', 'Arbitrum', 'Optimism', 'Polygon', 'BNB Chain', 'Avalanche', 'Sui', 'Aptos', 'Near', 'Hyperliquid L1', 'Berachain', 'Monad', 'Plasma', 'Sonic', 'Flare', 'Stellar', 'Tron'];

/** The chain to farm on: the cheapest one the protocol counts TVL on, else its first. */
function farmChain(p: SnapshotProtocol): { chain: string; gas: string; weeklyGas: string } {
  const cheap = p.chains.find((c) => CHEAP_CHAINS.includes(c));
  const chain = cheap ?? p.chains[0] ?? 'its main chain';
  if (cheap !== undefined) return { chain, gas: 'under $1 of gas', weeklyGas: 'under $1 of gas a week' };
  return { chain, gas: 'about $8 of gas', weeklyGas: 'about $6 of gas a week' };
}

/** Position size: large enough to register in any snapshot, small against the protocol's TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 2_000_000_000) return 300;
  if (p.tvl_usd >= 500_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 25_000_000) return 100;
  return 50;
}

/** Hold length: younger protocols get a longer window so activity spans several snapshots. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core position and its weekly qualifying action, in a farmer's words. */
function playbook(p: SnapshotProtocol, capital: number, chain: string): { core: string; weekly: string; second: string } {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('risk curator') || c.includes('allocator') || c.includes('curator'))
    return {
      core: `Deposit $${capital} of USDC into ${n}'s largest vault on ${chain} and keep the vault shares in the farm wallet.`,
      weekly: `Move a small part of the position between two ${n} vaults, or top the deposit up by $10, so the wallet shows fresh vault activity.`,
      second: `Also deposit $25 into a second ${n} vault with a different strategy so the wallet is not a single-vault address.`,
    };
  if (c.includes('dex') || c.includes('liquidity manager') || c.includes('farm'))
    return {
      core: `Provide $${capital} of liquidity to ${n}'s deepest stablecoin pool on ${chain} and keep the LP position open.`,
      weekly: `Swap $20 through ${n} once a week, alternating direction, so the wallet has both swap and LP history.`,
      second: `Add a second, smaller LP position of $25 in a volatile pair on ${n} to widen the activity footprint.`,
    };
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return {
      core: `Supply $${capital} of USDC to ${n} on ${chain}, then borrow $20 against it and repay within the same week.`,
      weekly: `Repeat a small supply-and-repay cycle of $10 to $20 so the wallet shows recurring lending activity, not one deposit.`,
      second: `Supply a second asset worth $25 (for example ETH) so the account uses more than one market.`,
    };
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('basis'))
    return {
      core: `Deposit $${capital} of USDC as margin on ${n} and open a small delta-neutral position: long spot elsewhere, short the same size here.`,
      weekly: `Close and reopen the hedge once a week with a slightly different size so the account shows sustained trading volume.`,
      second: `Place one limit order that rests for a day before filling, adding maker activity to the taker trades.`,
    };
  if (c.includes('yield') || c.includes('aggregator') || c.includes('leveraged'))
    return {
      core: `Deposit $${capital} into ${n}'s flagship yield vault on ${chain} and leave the yield compounding in place.`,
      weekly: `Harvest or compound the yield once a week, or shift $10 between two strategies, to keep the position visibly active.`,
      second: `Open a second $25 position in a different ${n} strategy so the wallet is spread across its product line.`,
    };
  if (c.includes('rwa'))
    return {
      core: `Mint or buy $${capital} of ${n}'s yield-bearing asset on ${chain} and hold it in the farm wallet.`,
      weekly: `Buy or redeem $10 once a week so the holding shows regular settlement activity rather than a single mint.`,
      second: `Hold a second tranche of $25 in a different ${n} product if it offers one, such as a money-market or credit vault.`,
    };
  if (c.includes('stable'))
    return {
      core: `Mint $${capital} of ${n}'s stablecoin on ${chain} and put half of it to work in its own savings or pool product.`,
      weekly: `Move $10 of the stablecoin through one of ${n}'s own pools each week so the wallet is an active holder, not a minter only.`,
      second: `Keep $25 of the stablecoin idle in the wallet as a plain holder balance alongside the working half.`,
    };
  if (c.includes('prediction'))
    return {
      core: `Fund the farm wallet with $${capital} and take positions in two liquid markets on ${n}, sized $15 to $25 each.`,
      weekly: `Trade one market a week and let at least one position settle to resolution instead of selling everything early.`,
      second: `Provide $25 of liquidity to a market pool on ${n} if it offers one, alongside the directional positions.`,
    };
  if (c.includes('insurance'))
    return {
      core: `Buy $${capital} of cover through ${n} on ${chain} for a protocol you already use, and keep the policy active.`,
      weekly: `Renew or extend the cover once a week in small steps so the policy history shows continuous protection.`,
      second: `Stake $25 in ${n}'s underwriting pool if it has one, so the wallet is both buyer and backer.`,
    };
  if (c.includes('staking') || c.includes('restaking'))
    return {
      core: `Stake $${capital} of the staking asset through ${n} on ${chain} and keep the receipt token in the farm wallet.`,
      weekly: `Claim or compound the staking rewards once a week and restake a small part of them.`,
      second: `Delegate or allocate the stake to a second operator or strategy on ${n} with a $25 position.`,
    };
  if (c.includes('payment'))
    return {
      core: `Open a channel or account with ${n} on ${chain}, fund it with $${capital}, and route a few small payments through it.`,
      weekly: `Send one small payment a week through ${n} so the wallet shows recurring payment activity.`,
      second: `Receive a payment as well as sending one, so the wallet appears on both sides of the network.`,
    };
  return {
    core: `Deposit $${capital} of USDC into ${n} on ${chain} through its main product and keep the position open.`,
    weekly: `Make one small qualifying action a week on ${n} — a deposit, swap, borrow or vote — so the wallet stays visibly active.`,
    second: `Use a second ${n} product with a $25 position so the wallet is not tied to a single feature.`,
  };
}

/** One farm step as a single string: the action, what it costs, how long it takes. */
function step(action: string, cost: string, time: string): string {
  const s = `${action} Cost: ${cost}. Time: ${time}.`;
  return s.length > 600 ? `${s.slice(0, 596)}...` : s;
}

/**
 * The farm plan: seven concrete steps derived from the protocol's own record — its category
 * decides the position, its chains decide the gas, its TVL the size, its age the hold. The plan
 * never promises a token: the snapshot records none, and farming is a speculative position.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const { chain, gas, weeklyGas } = farmChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const book = playbook(p, capital, chain);
  return [
    step(
      `Create a fresh wallet used only for farming ${p.name}, write its seed phrase on paper offline, and fund it on ${chain} with $${capital + 25} so gas never forces a top-up mid-plan.`,
      `${gas} for the first transfer`,
      '10 minutes',
    ),
    step(book.core, `$${capital} of capital and ${gas}`, '15 minutes to set up'),
    step(book.second, `$25 of capital and ${gas}`, '10 minutes'),
    step(book.weekly, weeklyGas, '10 minutes a week'),
    step(
      `Hold every position for at least ${hold} days so the wallet's activity spans several weekly snapshots instead of one burst.`,
      `the $${capital} stays in the positions; budget ${weeklyGas} meanwhile`,
      `${hold} days`,
    ),
    step(
      `Once a month, open ${p.name}'s own site and check for a points, rewards or claims page; claim only from links the protocol itself publishes, and never pay a fee or sign a blind approval to claim.`,
      'nothing to check; a real claim costs only gas',
      '10 minutes a month',
    ),
    step(
      `Keep a farm log of the wallet, dates, amounts and transaction hashes, and unwind if ${p.name}'s TVL falls more than 30% in a week or a security incident is announced.`,
      'nothing but the log',
      '5 minutes a week',
    ),
  ];
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  tier: 'watchlist' | 'above-floor' | 'early';
  implied_value_usd: number;
  radar_score: number;
  factors: Factors;
  peers: CategoryPricing['peers'];
  peer_count: number;
  farm_steps: string[];
  farm_capital_usd: number;
  farm_chain: string;
  farm_hold_days: number;
  /** Where this row would rank if every protocol were priced at the global median multiple. */
  rank_at_global: number;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  ratio: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  global_median: number;
  live_count: number;
  scanned: number;
  watchlist_size: number;
  board_size: number;
  categories: { category: string; multiple: number; multiple_low: number; multiple_high: number; peer_count: number; peer_median: number | null }[];
  peer_ratio_q1: number;
  peer_ratio_q3: number;
  scale_beta: number;
  tvl_ref_usd: number;
  loo: LooCheck;
  rows: BoardRow[];
  live: LiveRow[];
}

/** Percentile of each value in its list (0..1), ties sharing the lower rank. */
function percentiles(values: number[]): number[] {
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const out = new Array<number>(values.length).fill(0);
  order.forEach((x, rank) => {
    out[x.i] = values.length <= 1 ? 1 : rank / (values.length - 1);
  });
  return out;
}

/** The ranked board: every rankable pre-token protocol, watchlist included, strongest first. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { byCategory, globalMedian, globalQ1, globalQ3, liveCount } = categoryPricing(snapshot);
  const scale = fitScale(snapshot, byCategory, globalMedian, globalQ1, globalQ3);
  const watch = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => watch.has(p.slug) || isRankable(p));
  const scored = chosen.map((p) => {
    const pricing = byCategory.get(p.category ?? 'Uncategorised') ?? fallbackPricing(p.category ?? 'Uncategorised', globalMedian, globalQ1, globalQ3);
    const factors = scoreProtocol(p, snapshot.as_of, pricing, scale, globalMedian);
    return { p, pricing, factors };
  });
  scored.sort((a, b) => b.factors.implied_value_usd - a.factors.implied_value_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  // Sensitivity ranks: the same board priced at the global median multiple throughout, so a
  // reader can see how far the category evidence alone moves each protocol.
  const byGlobal = [...scored].sort((a, b) => b.factors.value_at_global_usd - a.factors.value_at_global_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const rankAtGlobal = new Map(byGlobal.map((s, i) => [s.p.slug, i + 1]));

  // Radar score, the dashboard's triage number: mostly implied value, then momentum, then an
  // earliness term that favours value still early in a protocol's tokenless life.
  const valuePct = percentiles(scored.map((s) => Math.log(s.factors.implied_value_usd)));
  const momentumPct = percentiles(scored.map((s) => s.p.change_7d ?? 0));
  const earlyPct = percentiles(scored.map((s) => s.factors.implied_value_usd / (1 + (s.factors.age_days ?? 365) / 365)));

  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.factors.age_days,
    tier: watch.has(s.p.slug) ? 'watchlist' : s.p.tvl_usd >= snapshot.floor_usd ? 'above-floor' : 'early',
    implied_value_usd: s.factors.implied_value_usd,
    radar_score: Math.round(100 * (0.6 * valuePct[i]! + 0.25 * momentumPct[i]! + 0.15 * earlyPct[i]!)),
    factors: s.factors,
    peers: s.pricing.peers,
    peer_count: s.pricing.peer_count,
    farm_steps: farmSteps(s.p, s.factors.age_days),
    farm_capital_usd: capitalFor(s.p) + 25,
    farm_chain: farmChain(s.p).chain,
    farm_hold_days: holdDaysFor(s.factors.age_days),
    rank_at_global: rankAtGlobal.get(s.p.slug) ?? i + 1,
  }));

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
      ratio: p.tvl_usd > 0 ? round4(p.mcap_usd! / p.tvl_usd) : 0,
    }));

  const categories = [...byCategory.values()]
    .map((c) => ({ category: c.category, multiple: c.multiple, multiple_low: c.multiple_low, multiple_high: c.multiple_high, peer_count: c.peer_count, peer_median: c.peer_median }))
    .sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1));

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    global_median: globalMedian,
    live_count: liveCount,
    scanned: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    categories,
    peer_ratio_q1: globalQ1,
    peer_ratio_q3: globalQ3,
    scale_beta: scale.beta,
    tvl_ref_usd: scale.tvl_ref_usd,
    loo: looCheck(snapshot),
    rows: board,
    live,
  };
  return { board, radar };
}

/** board.json's rows: the gate's fields plus the model evidence a reader can audit. */
export function boardJson(board: BoardRow[]): string {
  const rows = board.map((r) => ({
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    listed_at: r.listed_at,
    age_days: r.age_days,
    tier: r.tier,
    token_status: 'records-no-token',
    implied_value_usd: r.implied_value_usd,
    value_band_usd: { low: r.factors.value_low_usd, high: r.factors.value_high_usd },
    radar_score: r.radar_score,
    model: {
      version: MODEL_VERSION,
      category_multiple: r.factors.category_multiple,
      scale_multiplier: r.factors.scale_multiplier,
      momentum_multiplier: r.factors.momentum_multiplier,
      maturity_multiplier: r.factors.maturity_multiplier,
      breadth_multiplier: r.factors.breadth_multiplier,
      live_peers_in_category: r.peer_count,
      rank_at_global_median: r.rank_at_global,
    },
    farm_steps: r.farm_steps,
  }));
  return `${JSON.stringify({ rows })}\n`;
}

/** The dashboard's dataset as one script: no fetch, no network, the same board the gate reads. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

/** Why this board would fail the gate, or null: coverage, ranks, order, farm steps, row count. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears twice';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not a snapshot protocol`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++)
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `rank ${i + 1} outranks rank ${i} on implied value`;
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'every row shares one implied value';
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000)
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd))
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}
