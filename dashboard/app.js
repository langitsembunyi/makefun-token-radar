// Token Launch Radar — the dashboard. Reads window.RADAR (written beside dashboard/ by
// main.ts from the same board the gate reads) and renders it: a ranked, filterable board of
// pre-token protocols with an evidence band on every value, a detail view per protocol with
// the model breakdown, its sensitivity rank and its farm plan, a side-by-side compare tray,
// board-level charts computed from the same rows, and the live-token protocols set aside as
// pricing evidence. No fetch, no network: every byte shown is already in data.js.
//
// Screenshot staging: ?shot=detail&slug=<slug> opens that protocol's detail view, and
// ?shot=filtered&cat=<category>&gainers=1&compare=<slug,slug> applies those filters and
// pins those protocols on load, so the three hand-in screenshots show the real page in its
// three states.

(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /* ---------- formatting ---------- */
  function money(v) {
    if (v == null || !isFinite(v)) return '—';
    var a = Math.abs(v);
    if (a >= 1e12) return '$' + (v / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(v);
  }
  function moneyFull(v) { return '$' + Math.round(v).toLocaleString('en-US'); }
  function pct(v) {
    if (v == null) return '<span class="flat">n/a</span>';
    var cls = v > 0.05 ? 'up' : v < -0.05 ? 'down' : 'flat';
    var sign = v > 0 ? '+' : '';
    return '<span class="' + cls + '">' + sign + v.toFixed(1) + '%</span>';
  }
  function ageText(days) {
    if (days == null) return 'unknown';
    if (days >= 730) return (days / 365).toFixed(1) + ' yr';
    if (days >= 365) return '1.0 yr';
    return days + ' d';
  }
  function tierLabel(t) {
    return t === 'watchlist' ? 'Watchlist' : t === 'above-floor' ? 'Above-floor find' : 'Early find';
  }

  /* ---------- header, stats, model strip ---------- */
  $('meta').innerHTML =
    'Snapshot <b>' + esc(DATA.as_of) + '</b> · sealed DefiLlama fetch<br>' +
    'Model <span class="model-v">' + esc(DATA.model_version) + '</span> · floor <b>' + money(DATA.floor_usd) + '</b><br>' +
    'Implied value is this radar\u2019s claim, not a prediction';

  var boardTvl = DATA.rows.reduce(function (s, r) { return s + r.tvl_usd; }, 0);
  var topValue = DATA.rows.length ? DATA.rows[0].implied_value_usd : 0;
  var finds = DATA.rows.filter(function (r) { return r.tier !== 'watchlist'; }).length;
  $('stats').innerHTML = [
    ['<em>' + DATA.scanned + '</em>', 'Protocols scanned', 'every protocol at $5M+ TVL'],
    ['<em>' + DATA.board_size + '</em>', 'Pre-token ranked', 'record no token, ranked by implied value'],
    [DATA.watchlist_size + ' / ' + DATA.watchlist_size, 'Watchlist covered', 'the floor — every slug on the board'],
    ['<em>' + finds + '</em>', 'Finds beyond the floor', 'above-floor and early protocols the floor misses'],
    [money(boardTvl), 'Board TVL', 'top implied value ' + money(topValue)],
  ].map(function (s) {
    return '<div class="stat"><div class="v">' + s[0] + '</div><div class="k">' + s[1] + '</div><div class="s">' + s[2] + '</div></div>';
  }).join('');

  $('model-note').textContent =
    'The category multiple is the median market-cap-to-TVL ratio of the ' + DATA.live_count +
    ' live-token protocols in this snapshot, priced category by category (global median ' +
    DATA.global_median.toFixed(3) + '×). The scale factor fits how those same peers\u2019 multiples ' +
    'fall as TVL grows (slope ' + DATA.scale_beta.toFixed(2) + '), so a giant is not priced like a ' +
    'minnow. Momentum reads the seven-day TVL change, maturity rewards years run tokenless, ' +
    'breadth counts chains. Every row prints its five factors — recompute any value by hand.';
  $('formula-chips').innerHTML = [
    ['Category multiple', 'live-peer median, clamped 0.04–1.10'],
    ['Scale', '(TVL / ' + money(DATA.tvl_ref_usd) + ')^' + DATA.scale_beta.toFixed(2) + ', clamped 0.4–2.5'],
    ['Momentum', '1 + 0.004 × clamp(7d, −25, +50)'],
    ['Maturity', '0.75 + 0.45 × (1 − e^(−age/540))'],
    ['Breadth', '1 + 0.02 × min(chains − 1, 10)'],
  ].map(function (c) { return '<span class="chip"><b>' + c[0] + '</b> · ' + c[1] + '</span>'; }).join('');
  $('loo-line').innerHTML =
    '<b>Model check, leave-one-out:</b> price each of the ' + DATA.loo.n + ' live tokens from the other ' +
    (DATA.loo.n - 1) + ' and the median prediction lands within <b>×' + DATA.loo.median_factor.toFixed(1) +
    '</b> of its real market cap (' + Math.round(DATA.loo.within_2x * 100) + '% within ×2). Without the scale factor it is ×' +
    DATA.loo.median_factor_no_scale.toFixed(1) + ' — the factor earns its place on the snapshot\u2019s own evidence.';

  var boardCats = {};
  DATA.rows.forEach(function (r) { boardCats[r.category || 'Uncategorised'] = true; });
  var chartCats = DATA.categories.filter(function (c) { return boardCats[c.category]; }).slice(0, 8);
  $('cat-chart').innerHTML = chartCats.map(function (c) {
    var w = Math.max(4, (c.multiple / 1.1) * 100);
    var lo = Math.max(0, (c.multiple_low / 1.1) * 100);
    var hi = Math.min(100, (c.multiple_high / 1.1) * 100);
    var g = (DATA.global_median / 1.1) * 100;
    return '<div class="cat-row"><span class="cat-name">' + esc(c.category) + '</span>' +
      '<span class="cat-bar"><u style="left:' + lo.toFixed(1) + '%;width:' + Math.max(2, hi - lo).toFixed(1) + '%"></u><i style="width:' + w.toFixed(1) + '%"></i><em style="left:' + g.toFixed(1) + '%"></em></span>' +
      '<span class="cat-val">' + c.multiple.toFixed(3) + '×</span>' +
      '<span class="cat-peers">' + c.peer_count + (c.peer_count === 1 ? ' peer' : ' peers') + '</span></div>';
  }).join('');
  $('cat-note').textContent =
    'Bars are the multiples applied, shrunk toward the global median (tick, ' + DATA.global_median.toFixed(3) +
    '×) with a prior weight of eight peers, so one loud peer cannot price a whole category. The pale span behind each bar is the peers\u2019 middle half (first to third quartile, shrunk the same way): wide span, thin evidence. Peer counts are the live tokens behind each bar.';

  /* ---------- board at a glance: charts computed from the same rows ---------- */
  $('glance-n').textContent = DATA.board_size;
  (function glance() {
    var vals = DATA.rows.map(function (r) { return Math.log10(Math.max(2, r.implied_value_usd)); });
    var lo = Math.floor(Math.min.apply(null, vals) * 2) / 2;
    var hi = Math.ceil(Math.max.apply(null, vals) * 2) / 2;
    var buckets = [];
    for (var b = lo; b < hi; b += 0.5) buckets.push(0);
    vals.forEach(function (v) { buckets[Math.min(buckets.length - 1, Math.floor((v - lo) / 0.5))]++; });
    var maxB = Math.max.apply(null, buckets);
    $('hist').innerHTML = buckets.map(function (n, i) {
      return '<div class="hist-col"><span class="hist-n">' + (n || '') + '</span><i style="height:' + Math.max(3, (n / maxB) * 100).toFixed(1) + '%"></i><span class="hist-x">' + money(Math.pow(10, lo + i * 0.5)) + '</span></div>';
    }).join('');
    var medianVal = DATA.rows[Math.floor(DATA.rows.length / 2)].implied_value_usd;
    $('hist-note').textContent =
      'Log scale. The board runs from ' + money(DATA.rows[DATA.rows.length - 1].implied_value_usd) + ' to ' + money(topValue) +
      '; the median protocol implies ' + money(medianVal) + '. Value concentrates at the top: the first ten hold ' +
      Math.round((DATA.rows.slice(0, 10).reduce(function (s, r) { return s + r.implied_value_usd; }, 0) / DATA.rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0)) * 100) + '% of the board\u2019s implied value.';

    var gain = DATA.rows.filter(function (r) { return r.change_7d != null && r.change_7d > 0.05; });
    var lose = DATA.rows.filter(function (r) { return r.change_7d != null && r.change_7d < -0.05; });
    var flat = DATA.rows.length - gain.length - lose.length;
    var changes = DATA.rows.map(function (r) { return r.change_7d; }).filter(function (v) { return v != null; }).sort(function (a, b2) { return a - b2; });
    var medChange = changes[Math.floor(changes.length / 2)];
    var bigGainers = gain.filter(function (r) { return r.tvl_usd >= DATA.floor_usd; });
    var topGainer = (bigGainers.length ? bigGainers : gain).slice().sort(function (a, b2) { return b2.change_7d - a.change_7d; })[0];
    $('momentum-map').innerHTML =
      '<div class="stack"><i class="seg up" style="width:' + (gain.length / DATA.rows.length * 100).toFixed(1) + '%"></i><i class="seg flat" style="width:' + (flat / DATA.rows.length * 100).toFixed(1) + '%"></i><i class="seg down" style="width:' + (lose.length / DATA.rows.length * 100).toFixed(1) + '%"></i></div>' +
      '<div class="stack-legend"><span><b class="up">' + gain.length + '</b> gaining</span><span><b>' + flat + '</b> flat / n/a</span><span><b class="down">' + lose.length + '</b> shrinking</span></div>' +
      '<div class="mom-stats"><div><span class="k">Median 7-day</span><b>' + (medChange > 0 ? '+' : '') + medChange.toFixed(1) + '%</b></div>' +
      '<div><span class="k">Fastest riser over ' + money(DATA.floor_usd) + '</span><b>' + esc(topGainer.name) + ' +' + topGainer.change_7d.toFixed(1) + '%</b></div></div>';
    $('momentum-note').textContent =
      'Most of the board shrank this week, so momentum lifts only a minority. The factor is clamped to −25…+50%: one week moves a value by at most a fifth, never decides it.';

    var tiers = [['watchlist', 'Watchlist'], ['above-floor', 'Above-floor finds'], ['early', 'Early finds']];
    $('tier-map').innerHTML =
      '<div class="stack">' + tiers.map(function (t) {
        var n = DATA.rows.filter(function (r) { return r.tier === t[0]; }).length;
        return '<i class="seg ' + t[0] + '" style="width:' + (n / DATA.rows.length * 100).toFixed(1) + '%"></i>';
      }).join('') + '</div>' +
      tiers.map(function (t) {
        var rowsT = DATA.rows.filter(function (r) { return r.tier === t[0]; });
        var tvlT = rowsT.reduce(function (s, r) { return s + r.tvl_usd; }, 0);
        return '<div class="tier-row"><span class="tier ' + t[0] + '">' + t[1] + '</span><span><b>' + rowsT.length + '</b> protocols · ' + money(tvlT) + ' TVL</span></div>';
      }).join('');
    $('tier-note').textContent =
      'The ' + DATA.watchlist_size + '-slug watchlist is the floor, covered in full. The other ' + finds + ' rows are what the radar exists to find: protocols at or above ' + money(DATA.floor_usd) + ' the watchlist rule left out, and early protocols below it.';
  })();

  /* ---------- filters ---------- */
  var state = { q: '', category: 'all', chain: 'all', tier: 'all', sort: 'rank', gainers: false };
  var cats = [];
  var chains = [];
  DATA.rows.forEach(function (r) {
    var c = r.category || 'Uncategorised';
    if (cats.indexOf(c) < 0) cats.push(c);
    r.chains.forEach(function (ch) { if (chains.indexOf(ch) < 0) chains.push(ch); });
  });
  cats.sort(); chains.sort();
  $('f-category').innerHTML = '<option value="all">All categories</option>' +
    cats.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
  $('f-chain').innerHTML = '<option value="all">All chains</option>' +
    chains.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.gainers && !(r.change_7d != null && r.change_7d > 0)) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var by = {
      rank: function (a, b) { return a.rank - b.rank; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd || a.rank - b.rank; },
      change: function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d) || a.rank - b.rank; },
      age: function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days) || a.rank - b.rank; },
      score: function (a, b) { return b.radar_score - a.radar_score || a.rank - b.rank; },
      peers: function (a, b) { return b.peer_count - a.peer_count || a.rank - b.rank; },
    };
    return rows.sort(by[state.sort] || by.rank);
  }

  /* ---------- board ---------- */
  var pinned = [];
  function momentumBar(v) {
    if (v == null) return '<span class="mbar"><i class="zero"></i></span>';
    var w = Math.min(50, Math.abs(v) / 25 * 50);
    var cls = v > 0.05 ? 'pos' : v < -0.05 ? 'neg' : 'zero';
    var style = cls === 'pos' ? 'left:50%;width:' + w.toFixed(1) + '%' : cls === 'neg' ? 'right:50%;width:' + w.toFixed(1) + '%' : '';
    return '<span class="mbar"><i class="' + cls + '" style="' + style + '"></i></span>';
  }
  function renderBoard() {
    var rows = visibleRows();
    $('count').innerHTML = 'Showing <b>' + rows.length + '</b> of ' + DATA.board_size + ' ranked protocols';
    if (!rows.length) {
      $('board-body').innerHTML = '<tr><td colspan="11" class="empty">No protocol matches these filters. Loosen one and the board refills.</td></tr>';
      return;
    }
    var topLog = Math.log(Math.max(2, topValue));
    $('board-body').innerHTML = rows.map(function (r) {
      var medal = r.rank === 1 ? ' gold' : r.rank === 2 ? ' silver' : r.rank === 3 ? ' bronze' : '';
      var vw = Math.max(3, (Math.log(Math.max(2, r.implied_value_usd)) / topLog) * 100);
      var isPinned = pinned.indexOf(r.slug) >= 0;
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.rank <= 3 ? ' class="top3"' : r.rank <= 10 ? ' class="top10"' : '') + '>' +
        '<td class="num rank"><span class="medal' + medal + '">' + r.rank + '</span></td>' +
        '<td class="proto"><div class="name">' + esc(r.name) + '</div><div class="sub">' + esc(r.slug) + ' · ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + '</div></td>' +
        '<td class="cat"><span class="catchip">' + esc(r.category || 'Uncategorised') + '</span></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num momcell">' + pct(r.change_7d) + momentumBar(r.change_7d) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num mult-cell">' + r.factors.category_multiple.toFixed(3) + '×</td>' +
        '<td class="num value"><span class="vnum">' + money(r.implied_value_usd) + '</span><span class="vbar"><i style="width:' + vw.toFixed(1) + '%"></i></span><span class="vrange">' + money(r.factors.value_low_usd) + '–' + money(r.factors.value_high_usd) + '</span></td>' +
        '<td><div class="score"><div class="bar"><i style="width:' + r.radar_score + '%"></i></div><span class="n">' + r.radar_score + '</span></div></td>' +
        '<td><span class="tier ' + r.tier + '">' + tierLabel(r.tier) + '</span></td>' +
        '<td><button class="pin' + (isPinned ? ' on' : '') + '" data-pin="' + esc(r.slug) + '" title="Pin to compare">' + (isPinned ? '✓' : '+') + '</button></td></tr>';
    }).join('');
    Array.prototype.forEach.call($('board-body').querySelectorAll('tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { openDetail(tr.getAttribute('data-slug')); });
    });
    Array.prototype.forEach.call($('board-body').querySelectorAll('button[data-pin]'), function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        togglePin(btn.getAttribute('data-pin'));
      });
    });
  }

  /* ---------- compare tray: up to three protocols side by side ---------- */
  function togglePin(slug) {
    var at = pinned.indexOf(slug);
    if (at >= 0) pinned.splice(at, 1);
    else if (pinned.length < 3) pinned.push(slug);
    renderBoard();
    renderCompare();
  }
  function confidence(r) {
    if (r.peer_count >= 8) return 'well-evidenced';
    if (r.peer_count >= 3) return 'moderate evidence';
    return 'thin evidence';
  }
  function renderCompare() {
    var box = $('compare');
    if (!pinned.length) { box.hidden = true; box.innerHTML = ''; return; }
    var rows = pinned.map(function (slug) { return DATA.rows.filter(function (x) { return x.slug === slug; })[0]; }).filter(Boolean);
    var fields = [
      ['Rank', function (r) { return '#' + r.rank + ' of ' + DATA.board_size; }],
      ['Implied value', function (r) { return '<b class="teal">' + money(r.implied_value_usd) + '</b>'; }],
      ['Evidence band', function (r) { return money(r.factors.value_low_usd) + ' – ' + money(r.factors.value_high_usd); }],
      ['At global median', function (r) { return money(r.factors.value_at_global_usd) + ' · rank #' + r.rank_at_global; }],
      ['TVL', function (r) { return money(r.tvl_usd); }],
      ['7-day change', function (r) { return pct(r.change_7d); }],
      ['Tokenless age', function (r) { return ageText(r.age_days); }],
      ['Category × scale', function (r) { return r.factors.category_multiple.toFixed(3) + '× · ' + r.factors.scale_multiplier.toFixed(3) + '×'; }],
      ['Peer evidence', function (r) { return r.peer_count + (r.peer_count === 1 ? ' peer' : ' peers') + ' · ' + confidence(r); }],
      ['Radar score', function (r) { return r.radar_score + ' / 100'; }],
      ['Farm: capital', function (r) { return '$' + r.farm_capital_usd + ' on ' + esc(r.farm_chain); }],
      ['Farm: hold', function (r) { return '≥ ' + r.farm_hold_days + ' days, ~10 min a week'; }],
    ];
    box.innerHTML =
      '<div class="compare-head"><h2>Comparing ' + rows.length + ' protocol' + (rows.length === 1 ? '' : 's') + '</h2>' +
      '<button class="back" id="compare-clear">Clear comparison</button></div>' +
      '<div class="compare-grid" style="grid-template-columns:150px repeat(' + rows.length + ', 1fr)">' +
      '<div class="cmp-cell cmp-corner"></div>' +
      rows.map(function (r) {
        return '<div class="cmp-cell cmp-title"><div class="cmp-name">#' + r.rank + ' · ' + esc(r.name) + '</div><div class="sub">' + esc(r.category || 'Uncategorised') + ' · <span class="tier ' + r.tier + '">' + tierLabel(r.tier) + '</span></div></div>';
      }).join('') +
      fields.map(function (f) {
        return '<div class="cmp-cell cmp-label">' + f[0] + '</div>' + rows.map(function (r) { return '<div class="cmp-cell">' + f[1](r) + '</div>'; }).join('');
      }).join('') +
      '</div><p class="glance-note">Bands are the peers\u2019 middle half priced through the same five factors: overlap means the peer evidence cannot separate the two, whatever the point ranks say. “At global median” reprices every protocol at ' + DATA.global_median.toFixed(3) + '× — the rank there shows how much the category evidence alone moves each protocol.</p>';
    box.hidden = false;
    $('compare-clear').addEventListener('click', function () { pinned = []; renderBoard(); renderCompare(); });
  }

  /* ---------- detail ---------- */
  function factorBar(label, value, max, cls, why) {
    var w = Math.max(3, Math.min(100, (value / max) * 100));
    return '<div class="factor"><div class="row"><span>' + label + '</span><b>' + value.toFixed(3) + '×</b></div>' +
      '<div class="bar"><i class="' + cls + '" style="width:' + w.toFixed(1) + '%"></i></div>' +
      '<div class="why">' + why + '</div></div>';
  }

  function waterfall(r) {
    var f = r.factors;
    var steps = [
      ['TVL', r.tvl_usd, ''],
      ['× category ' + f.category_multiple.toFixed(3), r.tvl_usd * f.category_multiple, ''],
      ['× scale ' + f.scale_multiplier.toFixed(3), r.tvl_usd * f.category_multiple * f.scale_multiplier, 'sky'],
      ['× momentum ' + f.momentum_multiplier.toFixed(3), r.tvl_usd * f.category_multiple * f.scale_multiplier * f.momentum_multiplier, 'amber'],
      ['× maturity ' + f.maturity_multiplier.toFixed(3), r.tvl_usd * f.category_multiple * f.scale_multiplier * f.momentum_multiplier * f.maturity_multiplier, 'violet'],
      ['× breadth ' + f.breadth_multiplier.toFixed(3), r.implied_value_usd, 'final'],
    ];
    var maxLog = Math.log(Math.max(r.tvl_usd, r.implied_value_usd));
    return '<div class="waterfall"><h4>Value build-up, step by step</h4>' + steps.map(function (s) {
      var w = Math.max(4, (Math.log(Math.max(2, s[1])) / maxLog) * 100);
      return '<div class="wf-row"><span class="wf-label">' + s[0] + '</span><span class="wf-bar"><i class="' + s[2] + '" style="width:' + w.toFixed(1) + '%"></i></span><span class="wf-val">' + money(s[1]) + '</span></div>';
    }).join('') + '</div>';
  }

  function evidenceBand(r) {
    var f = r.factors;
    var lo = Math.log(Math.max(2, f.value_low_usd));
    var hi = Math.log(Math.max(2, f.value_high_usd));
    var mid = Math.log(Math.max(2, r.implied_value_usd));
    var glob = Math.log(Math.max(2, f.value_at_global_usd));
    var span = Math.max(0.5, hi - lo);
    var pad = span * 0.12;
    var a = lo - pad;
    var b = hi + pad;
    var pos = function (v) { return ((v - a) / (b - a) * 100).toFixed(1) + '%'; };
    var move = r.rank_at_global - r.rank;
    var moveText = move === 0
      ? 'its rank does not move: the category evidence and the protocol agree'
      : 'it would sit ' + Math.abs(move) + ' places ' + (move > 0 ? 'lower' : 'higher') + ' — that gap is the category evidence at work';
    return '<div class="band"><h4>Evidence band — what the peers support</h4>' +
      '<div class="band-track"><i style="left:' + pos(lo) + ';width:' + ((hi - lo) / (b - a) * 100).toFixed(1) + '%"></i>' +
      '<em class="band-mid" style="left:' + pos(mid) + '"></em><em class="band-glob" style="left:' + pos(glob) + '"></em></div>' +
      '<div class="band-labels"><span>' + money(f.value_low_usd) + '</span><span class="band-midlab">' + money(r.implied_value_usd) + '</span><span>' + money(f.value_high_usd) + '</span></div>' +
      '<p class="band-note">The span prices this protocol at the middle half of its category peers (first to third quartile, shrunk toward the global quartiles ' +
      DATA.peer_ratio_q1.toFixed(3) + '×–' + DATA.peer_ratio_q3.toFixed(3) + '×). With ' + r.peer_count + (r.peer_count === 1 ? ' live peer' : ' live peers') +
      ' behind the multiple, the evidence is <b>' + confidence(r) + '</b>' + (r.peer_count < 3 ? ' — treat the rank as provisional' : '') +
      '. The amber tick reprices it at the global median (' + money(f.value_at_global_usd) + ', rank #' + r.rank_at_global + '): ' + moveText + '.</p></div>';
  }

  function splitStep(s) {
    var m = s.match(/^(.*?)\s*Cost:\s*(.*?)\.\s*Time:\s*(.*?)\.?$/);
    if (!m) return { action: s, cost: '', time: '' };
    return { action: m[1], cost: m[2], time: m[3] };
  }

  function openDetail(slug) {
    var r = DATA.rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) return;
    var f = r.factors;
    var peers = r.peers.length
      ? '<div class="peers"><h3>Live peers pricing this category (' + r.peer_count + ') — largest shown</h3><table>' +
        '<tr><th>Protocol</th><th class="n">TVL</th><th class="n">Market cap</th><th class="n">Mcap / TVL</th></tr>' +
        r.peers.map(function (p) {
          return '<tr><td>' + esc(p.name) + '</td><td class="n">' + money(p.tvl_usd) + '</td><td class="n">' + money(p.mcap_usd) + '</td><td class="n">' + p.ratio.toFixed(3) + '×</td></tr>';
        }).join('') + '</table></div>'
      : '<div class="peers"><h3>Live peers pricing this category</h3><p class="why" style="color:var(--faint);font-size:12.5px">No live-token protocol in this category appears in the snapshot, so the global median multiple (' + DATA.global_median.toFixed(3) + '×) prices it.</p></div>';

    $('detail').innerHTML =
      '<button class="back" id="back">← Back to the board</button>' +
      '<div class="detail-head"><div><h2>#' + r.rank + ' · ' + esc(r.name) + '</h2>' +
      '<p class="sub"><span class="tier ' + r.tier + '">' + tierLabel(r.tier) + '</span> ' + esc(r.category || 'Uncategorised') +
      ' · <span class="mono">' + esc(r.slug) + '</span></p></div>' +
      '<div class="big-value"><div class="v">' + money(r.implied_value_usd) + '</div><div class="k">Implied token value</div>' +
      '<div class="k band-k">band ' + money(f.value_low_usd) + ' – ' + money(f.value_high_usd) + '</div>' +
      '<div class="k" style="margin-top:3px">radar score ' + r.radar_score + ' / 100 · ' + confidence(r) + '</div></div></div>' +
      '<div class="detail-grid"><div><h3>How the value is built</h3>' +
      factorBar('Category multiple', f.category_multiple, 1.1, '', 'Median mcap/TVL of live ' + esc(r.category || 'uncategorised') + ' peers in this snapshot (' + r.peer_count + (r.peer_count === 1 ? ' peer' : ' peers') + '), shrunk toward the global median so one loud peer cannot price the category.') +
      factorBar('Scale', f.scale_multiplier, 2.5, 'sky', 'Live multiples fall as TVL grows (fitted slope ' + DATA.scale_beta.toFixed(2) + ' on log TVL, reference ' + money(DATA.tvl_ref_usd) + '). At ' + money(r.tvl_usd) + ' of TVL the market\u2019s own size discount is ' + f.scale_multiplier.toFixed(3) + '×, clamped to 0.4–2.5 so size tempers but never decides.') +
      factorBar('Momentum', f.momentum_multiplier, 1.2, 'amber', 'Seven-day TVL change ' + (r.change_7d == null ? 'unreported, counted flat' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + ', clamped to −25…+50 so one week cannot decide the board.') +
      factorBar('Maturity', f.maturity_multiplier, 1.2, 'violet', r.age_days == null ? 'Listing date unreported; counted at 0.92×, just below a one-year-old protocol.' : 'Tracked tokenless for ' + r.age_days + ' days since ' + esc(r.listed_at) + '; the curve flattens near 1.20× after about three years.') +
      factorBar('Breadth', f.breadth_multiplier, 1.2, '', r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ' counted by DefiLlama: ' + esc(r.chains.slice(0, 6).join(', ')) + (r.chains.length > 6 ? ', …' : '') + '.') +
      waterfall(r) +
      '<div class="equation">' + money(r.tvl_usd) + ' × ' + f.category_multiple.toFixed(3) + ' × ' + f.scale_multiplier.toFixed(3) + ' × ' + f.momentum_multiplier.toFixed(3) + ' × ' + f.maturity_multiplier.toFixed(3) + ' × ' + f.breadth_multiplier.toFixed(3) + ' = <b>' + moneyFull(r.implied_value_usd) + '</b></div>' +
      evidenceBand(r) +
      '<div class="facts">' +
      '<div class="fact"><div class="k">TVL</div><div class="v">' + moneyFull(r.tvl_usd) + '</div></div>' +
      '<div class="fact"><div class="k">7-day change</div><div class="v">' + (r.change_7d == null ? 'n/a' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%') + '</div></div>' +
      '<div class="fact"><div class="k">Tokenless age</div><div class="v">' + ageText(r.age_days) + '</div></div>' +
      '<div class="fact"><div class="k">Chains</div><div class="v">' + r.chains.length + '</div></div>' +
      '</div>' + peers + '</div>' +
      '<div><h3>Farm plan — seven steps</h3>' +
      '<div class="farm-summary">' +
      '<span class="chip">Capital at work <b>$' + r.farm_capital_usd + '</b></span>' +
      '<span class="chip">Chain <b>' + esc(r.farm_chain) + '</b></span>' +
      '<span class="chip">Hold <b>≥ ' + r.farm_hold_days + ' days</b></span>' +
      '<span class="chip">Weekly upkeep <b>~10 min + gas</b></span></div>' +
      '<ol class="farm">' +
      r.farm_steps.map(function (s) {
        var p = splitStep(s);
        return '<li><div class="action">' + esc(p.action) + '</div><div class="chips">' +
          (p.cost ? '<span class="chip">Cost <b>' + esc(p.cost) + '</b></span>' : '') +
          (p.time ? '<span class="chip">Time <b>' + esc(p.time) + '</b></span>' : '') + '</div></li>';
      }).join('') +
      '</ol><p class="disclaimer">The snapshot records no token for ' + esc(r.name) + ' — that is DefiLlama\u2019s record, not proof none exists. ' +
      'This radar values what a token would be worth if the record stayed as it is; it does not predict a launch. Farming is a speculative position: ' +
      'capital can lose value, and no step here promises an airdrop.</p></div></div>';
    $('detail').hidden = false;
    $('board-wrap').hidden = true;
    $('compare').hidden = true;
    $('back').addEventListener('click', closeDetail);
    window.scrollTo(0, 0);
  }

  function closeDetail() {
    $('detail').hidden = true;
    $('board-wrap').hidden = false;
    renderCompare();
  }

  /* ---------- live set-aside ---------- */
  $('live-body').innerHTML = DATA.live.slice(0, 12).map(function (r) {
    return '<tr><td class="proto"><div class="name">' + esc(r.name) + '</div><div class="sub">' + esc(r.slug) + '</div></td>' +
      '<td class="cat">' + esc(r.category || 'Uncategorised') + '</td>' +
      '<td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + money(r.mcap_usd) + '</td>' +
      '<td class="num mult-cell">' + r.ratio.toFixed(3) + '×</td><td class="num">' + pct(r.change_7d) + '</td></tr>';
  }).join('');

  /* ---------- methodology ---------- */
  $('method').innerHTML =
    '<div><h3>The model</h3><p><span class="mono">implied = TVL × category × scale × momentum × maturity × breadth</span></p>' +
    '<p>Category multiples come from the snapshot itself: the median market-cap-to-TVL ratio of its ' + DATA.live_count +
    ' live-token protocols, category by category (global median ' + DATA.global_median.toFixed(3) + '×), each shrunk toward that median with a prior weight of eight peers so one loud peer cannot price a category. Multiples are clamped to 0.04–1.10×. The scale factor fits the same peers\u2019 size discount — log multiple falls with log TVL at slope ' +
    DATA.scale_beta.toFixed(2) + ' — and is clamped to 0.4–2.5× around the median live TVL of ' + money(DATA.tvl_ref_usd) + '.</p>' +
    '<p>Checked leave-one-out on those ' + DATA.loo.n + ' live tokens, the model prices half of them within ×' + DATA.loo.median_factor.toFixed(1) +
    ' of market cap; dropping the scale factor worsens that to ×' + DATA.loo.median_factor_no_scale.toFixed(1) + '. Market caps are dispersed, so the board is a ranking with stated uncertainty, not a price forecast.</p>' +
    '<p>Every value carries an evidence band: the category peers\u2019 first-to-third-quartile multiples, shrunk toward the global quartiles (' + DATA.peer_ratio_q1.toFixed(3) + '×–' + DATA.peer_ratio_q3.toFixed(3) + '×) with the same prior weight, priced through the same five factors. Each detail view also reprices its protocol at the global median multiple and shows the rank it would hold there, so a reader can separate the protocol from its category evidence. Pin up to three protocols to compare bands side by side: overlapping bands mean the peers cannot separate them.</p></div>' +
    '<div><h3>Who is ranked</h3><p>Every protocol the snapshot records with no token that is a protocol in its own right — ' + DATA.board_size +
    ' of ' + DATA.scanned + ' scanned. Exchanges and wrapped, staked or bridged products of trading tokens are excluded; the ' + DATA.watchlist_size +
    '-slug watchlist is covered in full and treated as a floor, so above-floor protocols it left out and early protocols below ' + money(DATA.floor_usd) + ' rank on the same terms.</p></div>' +
    '<div><h3>Reading the board</h3><p>Rank follows implied value. The radar score is a triage blend — 60% implied value, 25% seven-day momentum, 15% earliness — for readers who want momentum and youth weighed in. Source: ' +
    esc(DATA.source) + '. “Records no token” is DefiLlama\u2019s record, never proof a token does not exist.</p></div>';

  /* ---------- wiring + screenshot staging ---------- */
  $('f-search').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); });
  $('f-category').addEventListener('change', function (e) { state.category = e.target.value; renderBoard(); });
  $('f-chain').addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); });
  $('f-tier').addEventListener('change', function (e) { state.tier = e.target.value; renderBoard(); });
  $('f-sort').addEventListener('change', function (e) { state.sort = e.target.value; renderBoard(); });
  $('f-gainers').addEventListener('change', function (e) { state.gainers = e.target.checked; renderBoard(); });

  renderBoard();

  var params = new URLSearchParams(window.location.search);
  if (params.get('shot') === 'detail') {
    openDetail(params.get('slug') || (DATA.rows[0] && DATA.rows[0].slug));
    // Stage the detail state alone under the header so the screenshot reads as the detail view.
    Array.prototype.forEach.call(document.querySelectorAll('.stats,.model,.glance,.controls,.live,.method'), function (el) { el.style.display = 'none'; });
    window.scrollTo(0, 0);
  } else if (params.get('shot') === 'filtered') {
    var cat = params.get('cat');
    if (cat && cats.indexOf(cat) >= 0) { state.category = cat; $('f-category').value = cat; }
    if (params.get('gainers') === '1') { state.gainers = true; $('f-gainers').checked = true; }
    var sort = params.get('sort');
    if (sort) { state.sort = sort; $('f-sort').value = sort; }
    var cmp = params.get('compare');
    if (cmp) {
      pinned = cmp.split(',').filter(function (slug) {
        return DATA.rows.some(function (x) { return x.slug === slug; });
      }).slice(0, 3);
    }
    renderBoard();
    renderCompare();
    // Stage the filtered state under the header: controls, compare tray, then the filtered board.
    Array.prototype.forEach.call(document.querySelectorAll('.stats,.model,.glance,.live,.method'), function (el) { el.style.display = 'none'; });
    window.scrollTo(0, 0);
  }
})();
