// 麻雀ログ — 計算ロジック(点数計算・成績集計・名前の照合)
(function (root) {
  'use strict';

  var SEAT_LABEL = ['東', '南', '西', '北'];
  var ME = 'ME';
  var EVENT_KINDS = [
    ['team', 'チーム戦'], ['tournament', '大会'], ['free', 'フリー'], ['set', 'セット'], ['other', 'その他']
  ];
  var DEFAULT_RULES = { startScore: 25000, returnScore: 30000, uma: '50,10,-10,-30', tieRule: 'seat' };

  function kindLabel(k) {
    for (var i = 0; i < EVENT_KINDS.length; i++) if (EVENT_KINDS[i][0] === k) return EVENT_KINDS[i][1];
    return 'その他';
  }

  function parseUma(str) {
    return String(str).split(',').map(function (x) { return Number(x.trim()); })
      .filter(function (x) { return !isNaN(x); });
  }

  /** scores: 起家(東)から順の持ち点。返り値 [{rank, point}] */
  function calcGame(scores, rules) {
    var uma = parseUma(rules.uma);
    var ret = Number(rules.returnScore);
    var order = [0, 1, 2, 3].sort(function (a, b) {
      if (scores[b] !== scores[a]) return scores[b] - scores[a];
      return a - b; // 同点は起家に近い方が上位
    });
    var rank = [];
    order.forEach(function (seat, i) { rank[seat] = i + 1; });
    var umaOf = [];
    if (rules.tieRule === 'split') {
      var i = 0;
      while (i < 4) {
        var j = i;
        while (j + 1 < 4 && scores[order[j + 1]] === scores[order[i]]) j++;
        var sum = 0, k;
        for (k = i; k <= j; k++) sum += uma[k] * 10;
        for (k = i; k <= j; k++) { umaOf[order[k]] = sum / (j - i + 1); rank[order[k]] = i + 1; }
        i = j + 1;
      }
    } else {
      order.forEach(function (seat, idx) { umaOf[seat] = uma[idx] * 10; });
    }
    return scores.map(function (s, seat) {
      var tenths = (s - ret) / 100 + umaOf[seat];
      return { rank: rank[seat], point: Math.round(tenths) / 10 };
    });
  }

  /** pt だけ分かっている対局の順位(pt の高い順。同じなら起家に近い方が上位) */
  function rankByPoints(points) {
    var order = [0, 1, 2, 3].sort(function (a, b) { return (points[b] - points[a]) || (a - b); });
    var rank = [];
    order.forEach(function (seat, i) { rank[seat] = i + 1; });
    return rank;
  }

  function r1(x) { return Math.round(x * 10) / 10; }
  function r2(x) { return Math.round(x * 100) / 100; }

  function cmpGame(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if ((a.table || '') !== (b.table || '')) return (a.table || '') < (b.table || '') ? -1 : 1;
    var ra = a.round === '' || a.round == null ? 0 : Number(a.round), rb = b.round === '' || b.round == null ? 0 : Number(b.round);
    if (ra !== rb) return ra - rb;
    return String(a.createdAt || a.id) < String(b.createdAt || b.id) ? -1 : 1;
  }

  function mySeat(g) { return g.seats.filter(function (s) { return s.who === ME; })[0] || null; }

  /** f: { eventId, from, to } のどれでも(空なら条件なし) */
  function filterGames(games, f) {
    f = f || {};
    return games.filter(function (g) {
      if (f.eventId && g.eventId !== f.eventId) return false;
      if (f.from && g.date < f.from) return false;
      if (f.to && g.date > f.to) return false;
      return true;
    });
  }

  /** 本人の成績 */
  function myStats(games) {
    var st = { games: 0, pt: 0, ranks: [0, 0, 0, 0], scoreGames: 0, scoreSum: 0, maxScore: null, minScore: null, history: [] };
    games.forEach(function (g) {
      var me = mySeat(g);
      if (!me) return;
      st.games++;
      st.pt = r1(st.pt + me.point);
      st.ranks[me.rank - 1]++;
      if (g.mode !== 'point' && me.score !== '' && me.score != null && !isNaN(me.score)) {
        st.scoreGames++;
        st.scoreSum += Number(me.score);
        if (st.maxScore === null || me.score > st.maxScore) st.maxScore = Number(me.score);
        if (st.minScore === null || me.score < st.minScore) st.minScore = Number(me.score);
      }
      st.history.push({ game: g, seat: me });
    });
    var n = st.games;
    st.avgPt = n ? r2(st.pt / n) : 0;
    st.avgRank = n ? r2((st.ranks[0] + st.ranks[1] * 2 + st.ranks[2] * 3 + st.ranks[3] * 4) / n) : 0;
    st.topRate = n ? st.ranks[0] / n : 0;
    st.rentaiRate = n ? (st.ranks[0] + st.ranks[1]) / n : 0;
    st.lastAvoidRate = n ? 1 - st.ranks[3] / n : 0;
    st.rankRates = st.ranks.map(function (x) { return n ? x / n : 0; });
    st.avgScore = st.scoreGames ? Math.round(st.scoreSum / st.scoreGames) : null;
    st.history.sort(function (a, b) { return cmpGame(b.game, a.game); });
    return st;
  }

  /**
   * 対戦相手ごとの成績(同卓したときの本人の成績と、相手との上下)。
   * 返り値: [{ id, games, myPt, myAvgRank, oppAvgRank, wins, losses }]
   */
  function opponentStats(games) {
    var m = {};
    games.forEach(function (g) {
      var me = mySeat(g);
      if (!me) return;
      g.seats.forEach(function (s) {
        if (s.who === ME || !s.who) return;
        var o = m[s.who] || (m[s.who] = { id: s.who, games: 0, myPt: 0, myRankSum: 0, oppRankSum: 0, oppPt: 0, wins: 0, losses: 0 });
        o.games++;
        o.myPt = r1(o.myPt + me.point);
        o.oppPt = r1(o.oppPt + s.point);
        o.myRankSum += me.rank;
        o.oppRankSum += s.rank;
        if (me.rank < s.rank) o.wins++;
        else if (me.rank > s.rank) o.losses++;
      });
    });
    return Object.keys(m).map(function (k) {
      var o = m[k];
      o.myAvgRank = r2(o.myRankSum / o.games);
      o.oppAvgRank = r2(o.oppRankSum / o.games);
      return o;
    });
  }

  /** 月ごとの集計 [{ month: '2026-12', games, pt }] (新しい順) */
  function monthlyStats(games) {
    var m = {};
    games.forEach(function (g) {
      var me = mySeat(g);
      if (!me) return;
      var k = String(g.date).slice(0, 7);
      var o = m[k] || (m[k] = { month: k, games: 0, pt: 0, rankSum: 0 });
      o.games++;
      o.pt = r1(o.pt + me.point);
      o.rankSum += me.rank;
    });
    return Object.keys(m).sort().reverse().map(function (k) {
      m[k].avgRank = r2(m[k].rankSum / m[k].games);
      return m[k];
    });
  }

  function fmtPt(x) {
    if (x === null || x === undefined || x === '' || isNaN(x)) return '-';
    var v = Math.abs(x);
    var s = (Math.round(v * 10) === v * 10) ? v.toFixed(1) : v.toFixed(2);
    if (Number(s) === 0) return '0.0';
    return (x < 0 ? '▲' : '+') + s;
  }

  /** 名前の表記ゆれを吸収する(全角半角・カタカナ/ひらがな・空白・記号) */
  function normName(s) {
    s = String(s || '');
    if (s.normalize) s = s.normalize('NFKC');
    s = s.toLowerCase().replace(/[\s・.。、,'"`ー\-_]/g, '');
    return s.replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); });
  }
  function editDistance(a, b) {
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (j = 0; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return d[a.length][b.length];
  }

  /**
   * 読み取った名前に最も近い候補を返す。
   * candidates: [{ id, names: [名前, 別名…] }]
   * 返り値: { item, exact } または null
   */
  function matchName(name, candidates) {
    var n = normName(name);
    if (!n) return null;
    var best = null, bestD = Infinity, bestLen = 0;
    candidates.forEach(function (c) {
      (c.names || []).forEach(function (nm) {
        var m = normName(nm);
        if (!m) return;
        var d = m === n ? 0 : editDistance(n, m);
        if (d > 0 && (m.indexOf(n) >= 0 || n.indexOf(m) >= 0)) d = Math.min(d, 0.5);
        if (d < bestD) { bestD = d; best = c; bestLen = m.length; }
      });
    });
    if (!best) return null;
    // 短い名前の取り違えを防ぐため、3文字以下は完全一致か部分一致のみ
    var limit = Math.floor(Math.max(n.length, bestLen) / 4);
    if (bestD === 0.5) limit = Math.max(limit, 0.5);
    if (bestD > limit) return null;
    return { item: best, exact: bestD === 0 };
  }

  /** 本人のニックネームのどれかと一致するか。'exact' | 'near' | '' */
  function isMyName(name, nicknames) {
    var m = matchName(name, [{ id: ME, names: nicknames || [] }]);
    if (!m) return '';
    return m.exact ? 'exact' : 'near';
  }

  /**
   * 成績表の得点を持ち点に直す。
   * 合計が持ち点×4÷100 なら100倍、持ち点×4 ならそのまま、それ以外は数字の大きさで判断。
   */
  function sheetScores(raw, startScore) {
    var nums = raw.map(function (x) { return (x === '' || x === null || x === undefined || isNaN(x)) ? null : Number(x); });
    var valid = nums.filter(function (x) { return x !== null; });
    var sum = valid.reduce(function (a, b) { return a + b; }, 0);
    var full = startScore * 4;
    var x100;
    if (valid.length === 4 && sum === full / 100) x100 = true;
    else if (valid.length === 4 && sum === full) x100 = false;
    else x100 = valid.every(function (x) { return Math.abs(x) < 2000; });
    return nums.map(function (x) { return x === null ? '' : (x100 ? x * 100 : x); });
  }

  /** 「A卓 ・ 第1試合」のような表示名 */
  function gameLabel(g) {
    var parts = [];
    if (g.table) parts.push(/^[A-Za-z0-9]{1,3}$/.test(g.table) ? g.table + '卓' : g.table);
    if (g.round !== '' && g.round != null) parts.push('第' + g.round + '試合');
    return parts.join(' ・ ');
  }

  function fmtScore(x) { return (x === '' || x == null || isNaN(x)) ? '-' : Number(x).toLocaleString('ja-JP'); }
  function pct(x) { return (x * 100).toFixed(1) + '%'; }

  var api = {
    SEAT_LABEL: SEAT_LABEL, ME: ME, EVENT_KINDS: EVENT_KINDS, DEFAULT_RULES: DEFAULT_RULES, kindLabel: kindLabel,
    parseUma: parseUma, calcGame: calcGame, rankByPoints: rankByPoints, cmpGame: cmpGame, mySeat: mySeat,
    filterGames: filterGames, myStats: myStats, opponentStats: opponentStats, monthlyStats: monthlyStats,
    gameLabel: gameLabel, matchName: matchName, isMyName: isMyName, sheetScores: sheetScores, normName: normName,
    fmtPt: fmtPt, fmtScore: fmtScore, pct: pct
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
