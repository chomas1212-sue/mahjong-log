// 麻雀ログ — 計算ロジック(点数計算・成績集計・名前の照合)
(function (root) {
  'use strict';

  var SEAT_LABEL = ['東', '南', '西', '北'];
  var ME = 'ME';
  var EVENT_KINDS = [
    ['team', 'チーム戦'], ['tournament', '大会'], ['free', 'フリー'], ['set', 'セット'], ['online', 'ネット'], ['other', 'その他']
  ];
  var DEFAULT_RULES = { startScore: 25000, returnScore: 30000, uma: '50,10,-10,-30', tieRule: 'seat' };

  // ===== 雀魂(じゃんたま)の段位pt(backend/Code.gs の JT_ と同じ表) =====
  var JT_ROOMS = ['銅の間', '銀の間', '金の間', '玉の間', '王座の間'];
  var JT_LENGTHS = ['東風', '半荘'];
  var JT_MATCHES = ['段位戦', '友人戦', 'CPU戦', '大会戦'];
  var JT_DANS = ['初心★1', '初心★2', '初心★3', '雀士★1', '雀士★2', '雀士★3', '雀傑★1', '雀傑★2', '雀傑★3',
    '雀豪★1', '雀豪★2', '雀豪★3', '雀聖★1', '雀聖★2', '雀聖★3'];
  var JT_UMA = [15, 5, -5, -15];
  var JT_BONUS = {
    '東風': [[10, 5], [20, 10], [40, 20], [55, 30], [60, 30]],
    '半荘': [[20, 10], [40, 20], [80, 40], [110, 55], [120, 60]]
  };
  var JT_LAST = {
    '東風': [0, 0, 0, 10, 20, 30, 40, 50, 60, 80, 90, 100, 110, 120, 130],
    '半荘': [0, 0, 0, 20, 40, 60, 80, 100, 120, 165, 180, 195, 210, 225, 240]
  };
  var JT_RULES = { startScore: 25000, returnScore: 25000, uma: '15,5,-5,-15', tieRule: 'seat', calc: 'jantama' };

  /** 雀魂の順位点(自分の段位で。4位は段位の減点込み)。段位戦以外は基本の 15/5/-5/-15 だけ */
  function isRanked(info) { return !info || !info.matchType || info.matchType === '段位戦'; }
  function jantamaUma(info) {
    info = info || {};
    var len = isRanked(info) && JT_LENGTHS.indexOf(info.gameLength) >= 0 ? info.gameLength : '';
    var ri = JT_ROOMS.indexOf(info.room), di = JT_DANS.indexOf(info.dan);
    var b = len && ri >= 0 ? JT_BONUS[len][ri] : [0, 0];
    var last = len && di >= 0 ? JT_LAST[len][di] : 0;
    return [JT_UMA[0] + b[0], JT_UMA[1] + b[1], JT_UMA[2], JT_UMA[3] - last];
  }

  /**
   * 雀魂の段位pt。scores は起家から順の持ち点、meSeat は自分の席。
   * 4位の段位減点は、自分なら info.dan で計算する。相手が4位のときは段位が分からないので、
   * 画像(終局画面)の段位pt(info.oppLastPt)があればそれをそのまま使い、なければ −15 まで(減点なし)。
   */
  function jantamaCalc(scores, meSeat, info) {
    info = info || {};
    var u = jantamaUma(info), base = jantamaUma({ matchType: info.matchType, room: info.room, gameLength: info.gameLength });
    var oppLast = isRanked(info) && info.oppLastPt !== '' && info.oppLastPt != null && !isNaN(info.oppLastPt) ? Number(info.oppLastPt) : null;
    var order = [0, 1, 2, 3].sort(function (a, b) { return (scores[b] - scores[a]) || (a - b); });
    var rank = [];
    order.forEach(function (seat, i) { rank[seat] = i + 1; });
    return scores.map(function (s, seat) {
      var k = rank[seat] - 1;
      if (k === 3 && seat !== meSeat && oppLast !== null) return { rank: rank[seat], point: oppLast };
      var um = k === 3 ? (seat === meSeat ? u[3] : base[3]) : u[k];
      var pt = Math.ceil((s - 25000) / 1000) + um;
      return { rank: rank[seat], point: pt === 0 ? 0 : pt };
    });
  }
  function isJantama(rules) { return !!(rules && rules.calc === 'jantama'); }


  /** 二重登録の判定に使う指紋(backend の dupKey_ と同じ)。日付・入力方法・4つの値を小さい順に */
  function dupKey(mode, date, values) {
    return mode + '|' + date + '|' + values.map(Number).sort(function (x, y) { return x - y; }).join(',');
  }
  function gameDupKey(g) {
    var k = g.mode === 'point' ? 'point' : 'score';
    return dupKey(k, g.date, g.seats.map(function (s) { return s[k]; }));
  }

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
        if (s.who === ME || !s.who || isX(s.who)) return; // 不明な相手(X)は人ごとの成績に入れない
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

  function isX(w) { return /^X00[1-3]$/.test(String(w || '')); }

  var REL = ['me', 'right', 'across', 'left']; // 自分・下家・対面・上家(打つ順)

  /**
   * 電動卓の表示(100点単位の4桁。読めない桁は「?」)から4人の点数を決める。
   * raw: { me, right, across, left }
   * 4人の合計 + 供託(1000点単位) = 持ち点×4 になることを使って、
   * 読めない桁が1つだけなら、答えが1つに決まるときに限り補う。
   * 返り値: { ok, values: {me,right,across,left}(点), kyotaku(本), filled: [位置名], error }
   */
  function solveTableScores(raw, startScore, maxSticks) {
    var full = startScore * 4;
    maxSticks = maxSticks == null ? 20 : maxSticks;
    var parts = [], unknown = [];
    for (var i = 0; i < 4; i++) {
      var str = String((raw && raw[REL[i]]) || '').replace(/\s/g, '');
      var m = str.match(/^(-?)([0-9?]{1,5})$/);
      if (!m) return { ok: false, error: 'unreadable', where: REL[i] };
      var digits = m[2];
      for (var k = 0; k < digits.length; k++) if (digits[k] === '?') unknown.push({ i: i, pos: digits.length - 1 - k });
      parts.push({ neg: m[1] === '-', digits: digits });
    }
    if (unknown.length > 1) return { ok: false, error: 'unreadable', where: REL[unknown[0].i] };
    var valueOf = function (p, fillDigit) {
      var v = Number(p.digits.replace('?', String(fillDigit))) * 100;
      return p.neg ? -v : v;
    };
    var check = function (vals) {
      var sum = vals.reduce(function (a, b) { return a + b; }, 0);
      var diff = full - sum;
      return (diff >= 0 && diff % 1000 === 0 && diff / 1000 <= maxSticks) ? diff / 1000 : -1;
    };
    var build = function (d) { return parts.map(function (p) { return valueOf(p, d); }); };
    var res;
    if (!unknown.length) {
      var vals = build(0), k0 = check(vals);
      if (k0 < 0) return { ok: false, error: 'sum', sum: vals.reduce(function (a, b) { return a + b; }, 0) };
      res = { vals: vals, kyotaku: k0, filled: [] };
    } else {
      var hits = [];
      for (var d = 0; d <= 9; d++) { var v2 = build(d), k2 = check(v2); if (k2 >= 0) hits.push({ vals: v2, kyotaku: k2 }); }
      if (hits.length !== 1) return { ok: false, error: hits.length ? 'ambiguous' : 'sum', where: REL[unknown[0].i] };
      res = { vals: hits[0].vals, kyotaku: hits[0].kyotaku, filled: [REL[unknown[0].i]] };
    }
    var out = {};
    REL.forEach(function (r, i) { out[r] = res.vals[i]; });
    return { ok: true, values: out, kyotaku: res.kyotaku, filled: res.filled };
  }

  /** 漢数字・算用数字まじりの数(「3万2000」「三万二千」「マイナス900」)を数にする。読めなければ null */
  function jpNumber(tok) {
    var t = String(tok || '').replace(/[点てん]$/g, '');
    var neg = false;
    if (/^(-|マイナス|まいなす|▲|△)/.test(t)) { neg = true; t = t.replace(/^(-|マイナス|まいなす|▲|△)/, ''); }
    if (!t) return null;
    var kd = { '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
    var unit = { '十': 10, '百': 100, '千': 1000 };
    var total = 0, section = 0, num = null, any = false;
    for (var i = 0; i < t.length; i++) {
      var c = t[i];
      if (/[0-9]/.test(c)) { num = (num || 0) * 10 + Number(c); any = true; }
      else if (c in kd) { num = (num || 0) * 10 + kd[c]; any = true; }
      else if (c in unit) { section += (num == null ? 1 : num) * unit[c]; num = null; any = true; }
      else if (c === '万') { total += (section + (num || 0)) * 10000; section = 0; num = null; any = true; }
      else return null;
    }
    if (!any) return null;
    var v = total + section + (num || 0);
    return neg ? -v : v;
  }

  /**
   * 音声入力の文字から4人分の点数を取り出す(自分 → 下家 → 対面 → 上家 の順に話す)。
   * 「32000 20800 48100 マイナス900」「320、208、481、マイナス9」(100点単位)のどちらでもよい。
   * 返り値: solveTableScores に渡せる { me, right, across, left }(100点単位の文字列) または null
   */
  function parseSpokenScores(text) {
    var s = String(text || '');
    if (s.normalize) s = s.normalize('NFKC');
    s = s.replace(/[−－]/g, '-').replace(/(マイナス|まいなす)\s*/g, '-')
      .replace(/(自分|じぶん|下家|しもちゃ|対面|といめん|上家|かみちゃ)\s*/g, ' ')
      .replace(/([0-9])\s*,\s*([0-9]{3})(?![0-9])/g, '$1$2');
    var toks = s.split(/[\s、。,，と]+/).filter(Boolean);
    var nums = [];
    toks.forEach(function (t) { var v = jpNumber(t); if (v !== null) nums.push(v); });
    if (nums.length !== 4) return null;
    var small = nums.every(function (v) { return Math.abs(v) < 2000; });
    var out = {};
    for (var i = 0; i < 4; i++) {
      var v = nums[i];
      if (!small) { if (v % 100 !== 0) return null; v = v / 100; }
      out[REL[i]] = String(v);
    }
    return out;
  }

  /** 自分の席(0=東…3=北)と卓の位置から、席ごとの並びを作る: 下家は自分の次の席 */
  function seatOfRel(mySeat) {
    return { me: mySeat, right: (mySeat + 1) % 4, across: (mySeat + 2) % 4, left: (mySeat + 3) % 4 };
  }

  /**
   * 雀魂の成績画面と同じ15項目を計算する。
   * 順位系・飛び率・対戦数・平均順位は全対局から、和了率など局の項目は局カウンターのある対局だけから計算する。
   * 局の項目がない(局カウンターなし)ときは null。
   */
  function analyze(games) {
    var s = myStats(games);
    var tobi = 0, scored = 0, c = { games: 0, kyoku: 0, agari: 0, tsumo: 0, houju: 0, riichi: 0, furo: 0, agariSum: 0, agariCnt: 0, maxRenchan: 0 };
    games.forEach(function (g) {
      var me = mySeat(g);
      if (!me) return;
      if (g.mode !== 'point' && me.score !== '' && me.score != null) { scored++; if (Number(me.score) < 0) tobi++; }
      var k = g.counter;
      if (k && k.kyoku) {
        c.games++;
        ['kyoku', 'agari', 'tsumo', 'houju', 'riichi', 'furo', 'agariSum', 'agariCnt'].forEach(function (f) { c[f] += Number(k[f]) || 0; });
        c.maxRenchan = Math.max(c.maxRenchan, Number(k.maxRenchan) || 0);
      }
    });
    var per = function (x, base) { return base ? x / base : null; };
    return {
      games: s.games, rankRates: s.rankRates, avgRank: s.games ? s.avgRank : null, tobiRate: scored ? tobi / scored : null,
      pt: s.pt, avgPt: s.avgPt, avgScore: s.avgScore,
      counterGames: c.games, kyoku: c.kyoku,
      agariRate: per(c.agari, c.kyoku), tsumoRate: per(c.tsumo, c.agari), houjuRate: per(c.houju, c.kyoku),
      furoRate: per(c.furo, c.kyoku), riichiRate: per(c.riichi, c.kyoku),
      avgAgari: c.agariCnt ? Math.round(c.agariSum / c.agariCnt) : null, maxRenchan: c.games ? c.maxRenchan : null
    };
  }

  /** 推移グラフ用: 古い順の累計 pt と、直近 n 戦の平均順位 */
  function trend(games, n) {
    n = n || 20;
    var list = games.filter(function (g) { return mySeat(g); }).slice().sort(cmpGame);
    var cum = 0, ranks = [], out = [];
    list.forEach(function (g) {
      var me = mySeat(g);
      cum = r1(cum + me.point);
      ranks.push(me.rank);
      if (ranks.length > n) ranks.shift();
      out.push({ date: g.date, pt: cum, avgRank: ranks.length >= Math.min(n, 5) ? r2(ranks.reduce(function (a, b) { return a + b; }, 0) / ranks.length) : null });
    });
    return out;
  }

  /**
   * 局カウンターの1局を進める(state は書き換えずに新しい state を返す)。
   * state: { mySeat(0〜3、起家から), length('tonpu'|'hanchan'), idx(0=東1局), honba, cur(連荘中の回数), counts, riichi, furo }
   * r: { type: 'tsumo'|'ron'|'houju'|'other'|'ryukyoku', dealerWon: bool, dealerTenpai: bool, points: 数 }
   */
  function counterStep(st, r) {
    var s = JSON.parse(JSON.stringify(st));
    var c = s.counts;
    var dealer = s.idx % 4;           // 親の席(起家 = 0)
    var iAmDealer = dealer === s.mySeat;
    c.kyoku++;
    if (s.riichi) c.riichi++;
    if (s.furo) c.furo++;
    var renchan = false;
    if (r.type === 'tsumo' || r.type === 'ron') {
      c.agari++;
      if (r.type === 'tsumo') c.tsumo++;
      if (r.points > 0) { c.agariSum += Math.round(r.points); c.agariCnt++; }
      renchan = iAmDealer;
    } else if (r.type === 'houju' || r.type === 'other') {
      if (r.type === 'houju') c.houju++;
      renchan = !iAmDealer && !!r.dealerWon;
    } else if (r.type === 'ryukyoku') {
      renchan = !!r.dealerTenpai;
    }
    if (iAmDealer) {
      if (renchan) { s.cur++; c.maxRenchan = Math.max(c.maxRenchan, s.cur); } else s.cur = 0;
    }
    s.honba = (renchan || r.type === 'ryukyoku') ? s.honba + 1 : 0;
    if (!renchan) { s.idx++; s.cur = 0; }
    s.riichi = false; s.furo = false;
    return s;
  }
  function counterNew(mySeat, length) {
    return { mySeat: mySeat, length: length === 'tonpu' ? 'tonpu' : 'hanchan', idx: 0, honba: 0, cur: 0, riichi: false, furo: false,
      counts: { kyoku: 0, agari: 0, tsumo: 0, houju: 0, riichi: 0, furo: 0, agariSum: 0, agariCnt: 0, maxRenchan: 0 } };
  }
  /** 「東2局 1本場」のような表示 */
  function kyokuLabel(st) {
    var winds = ['東', '南', '西', '北'];
    return winds[Math.floor(st.idx / 4) % 4] + (st.idx % 4 + 1) + '局' + (st.honba ? ' ' + st.honba + '本場' : '');
  }
  function counterDone(st) { return st.idx >= (st.length === 'tonpu' ? 4 : 8); }

  function fmtScore(x) { return (x === '' || x == null || isNaN(x)) ? '-' : Number(x).toLocaleString('ja-JP'); }
  function pct(x) { return (x * 100).toFixed(1) + '%'; }

  var api = {
    SEAT_LABEL: SEAT_LABEL, ME: ME, EVENT_KINDS: EVENT_KINDS, DEFAULT_RULES: DEFAULT_RULES, kindLabel: kindLabel,
    parseUma: parseUma, calcGame: calcGame, JT_ROOMS: JT_ROOMS, JT_LENGTHS: JT_LENGTHS, JT_MATCHES: JT_MATCHES, isRanked: isRanked, JT_DANS: JT_DANS, JT_RULES: JT_RULES,
    jantamaUma: jantamaUma, jantamaCalc: jantamaCalc, isJantama: isJantama, dupKey: dupKey, gameDupKey: gameDupKey, rankByPoints: rankByPoints, cmpGame: cmpGame, mySeat: mySeat,
    filterGames: filterGames, myStats: myStats, opponentStats: opponentStats, monthlyStats: monthlyStats,
    gameLabel: gameLabel, isX: isX, REL: REL, solveTableScores: solveTableScores, jpNumber: jpNumber,
    parseSpokenScores: parseSpokenScores, seatOfRel: seatOfRel, analyze: analyze, trend: trend,
    counterStep: counterStep, counterNew: counterNew, kyokuLabel: kyokuLabel, counterDone: counterDone, matchName: matchName, isMyName: isMyName, sheetScores: sheetScores, normName: normName,
    fmtPt: fmtPt, fmtScore: fmtScore, pct: pct
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
