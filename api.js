// API クライアント: 本番(GAS) とデモ(ブラウザ内で本物の Code.gs を動かす)
(function () {
  'use strict';

  // ---------- 本番: Google Apps Script ----------
  function RealApi(url) {
    this.url = url;
    this.demo = false;
  }
  RealApi.prototype.call = function (action, payload, token) {
    if (!this.url) return Promise.reject(new Error('サーバーの URL が設定されていません(config.js の API_URL を確認してください)'));
    return fetch(this.url, {
      method: 'POST',
      // text/plain にするとプリフライトが発生せず GAS で受け取れる
      body: JSON.stringify({ action: action, payload: payload || {}, token: token || null }),
      redirect: 'follow'
    }).then(function (res) {
      if (!res.ok) throw new Error('通信エラー (' + res.status + ')');
      return res.json();
    }).then(function (j) {
      if (!j.ok) throw new Error(j.error || 'エラーが発生しました');
      return j.data;
    });
  };

  // ---------- デモ: 本物の Code.gs をブラウザ内の模擬環境で動かす ----------
  var DEMO_PASSWORD = 'demo123456';
  var DEMO_LEAGUE_ID = 'demo-league-sheet-0000000000000000';
  var OPP_NAMES = ['はなこ', 'ケンジ', 'みさき', 'りゅう', 'あやか', 'しょう', 'まこと', 'ゆうき', 'さくら', 'だいち', 'ひかり', 'つばさ'];

  function rng(seed) {
    return function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  }
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  function DemoApi() {
    this.demo = true;
    this.format = 'other';
    var self = this;
    this.league = this._makeLeague();
    var ext = {};
    ext[DEMO_LEAGUE_ID] = this.league;
    this.env = window.GasMock.createGasBackend(window.GAS_SOURCE, { external: ext, fetch: function (url, o) { return self._fakeGemini(o); } });
    this._seed();
  }

  DemoApi.prototype._post = function (action, payload, token) {
    var r = this.env.post(action, payload, token);
    if (!r.ok) throw new Error('デモデータの作成に失敗しました: ' + action + ' ' + r.error);
    return r.data;
  };

  DemoApi.prototype._seed = function () {
    var self = this, rand = rng(20261202);
    var pick = function (arr) { return arr[Math.floor(rand() * arr.length)]; };
    this.env.fns.initialSetup();
    var tmp = this.env.logs.join('\n').match(/仮パスワード: (\w+)/)[1];
    var T = this._post('login', { password: tmp }).token;
    this._post('changePassword', { oldPassword: tmp, newPassword: DEMO_PASSWORD }, T);
    this._post('saveSettings', { settings: { nicknames: ['たろう', '太郎', 'taro'] } }, T);
    var free = this._post('bootstrap', {}, T).events[0].id;
    var shop = this._post('saveEvent', { event: { name: '雀荘 まんがん', kind: 'free', rules: { startScore: 25000, returnScore: 30000, uma: '30,10,-10,-30', tieRule: 'seat' } } }, T).id;
    var cup = this._post('saveEvent', { event: { name: '年末麻雀カップ', kind: 'tournament', startDate: '2026-11-23', endDate: '2026-11-23', rules: { startScore: 30000, returnScore: 30000, uma: '30,10,-10,-30', tieRule: 'split' } } }, T).id;

    var genScores = function (start) {
      var s = [start, start, start, start];
      var amounts = [1000, 1300, 2000, 2600, 3900, 5200, 7700, 8000, 12000];
      var hands = 8 + Math.floor(rand() * 8);
      for (var h = 0; h < hands; h++) {
        var w = Math.floor(rand() * 4), l = Math.floor(rand() * 4);
        if (w === l) continue;
        var a = pick(amounts);
        s[w] += a; s[l] -= a;
      }
      return s;
    };
    var d0 = new Date(); d0.setDate(d0.getDate() - 120);
    var known = {};
    for (var i = 0; i < 46; i++) {
      var d = new Date(d0); d.setDate(d.getDate() + Math.floor(i * 2.6));
      var ev = i % 7 === 3 ? cup : (i % 11 === 5 ? free : shop);
      var start = ev === cup ? 30000 : 25000;
      var names = OPP_NAMES.slice().sort(function () { return rand() - 0.5; }).slice(0, 3);
      var meAt = Math.floor(rand() * 4);
      var sc = genScores(start);
      var seats = [], k = 0;
      for (var s = 0; s < 4; s++) {
        if (s === meAt) { seats.push({ who: 'ME', score: sc[s] }); continue; }
        var nm = names[k++];
        if (i % 9 === 4 && k === 3) { seats.push({ who: '', score: sc[s] }); continue; } // 名前が分からない相手
        seats.push(known[nm] ? { who: known[nm], score: sc[s] } : { newName: nm, score: sc[s] });
      }
      var g = this._post('saveGame', { game: { allowDuplicate: true, eventId: ev, date: ymd(d), table: '', round: '', seats: seats } }, T);
      var bo = this._post('bootstrap', {}, T);
      bo.opponents.forEach(function (o) { known[o.name] = o.id; });
    }
    // pt だけの記録(雀荘の成績表など)
    this._post('saveGame', { game: { allowDuplicate: true, eventId: shop, date: ymd(new Date()), mode: 'point', seats: [
      { who: 'ME', point: 42.5 }, { who: known['はなこ'], point: -8.1 }, { who: known['ケンジ'], point: 3.9 }, { who: '', point: -38.3 }] } }, T);
    this._post('saveOpponent', { opponent: { id: known['はなこ'], name: 'はなこ', memo: '対抗戦の同期' } }, T);
    this._post('saveOpponent', { opponent: { id: known['ケンジ'], name: 'ケンジ', aliases: '健二', memo: '雀荘の常連' } }, T);
    // ネット(じゃんたま)と局カウンターのデモ
    var online = this._post('saveEvent', { event: { name: 'じゃんたま 段位戦', kind: 'online', rules: { calc: 'jantama' } } }, T).id;
    for (var j = 0; j < 24; j++) {
      var dj = new Date(d0); dj.setDate(dj.getDate() + Math.floor(j * 4.8) + 1);
      var scj = genScores(25000), mej = Math.floor(rand() * 4);
      var seatsJ = scj.map(function (v, s) { return s === mej ? { who: 'ME', score: v } : { who: '', score: v }; });
      var kj = 8 + Math.floor(rand() * 6), aj = Math.floor(rand() * 3), hj = Math.floor(rand() * 3);
      var ctr = { kyoku: kj, agari: aj, tsumo: Math.floor(aj / 2), houju: hj, riichi: Math.floor(rand() * 3), furo: Math.floor(rand() * 4),
        agariSum: aj * (3000 + Math.floor(rand() * 5) * 1000), agariCnt: aj, maxRenchan: Math.floor(rand() * 2) };
      this._post('saveGame', { game: { allowDuplicate: true, eventId: online, date: ymd(dj), matchType: j % 7 === 3 ? '友人戦' : '段位戦', room: j < 10 ? '銀の間' : '金の間', gameLength: '半荘', dan: j < 10 ? '雀士★3' : '雀傑★1', counter: ctr, seats: seatsJ } }, T);
    }
    // PC の送信ツールから届いた結果(デモ)
    var lk = this._post('createLinkKey', {}, T).key;
    this.env.props.GEMINI_API_KEY = 'demo';
    this.env.post('queueImport', { linkKey: lk, image: 'QUFB', mimeType: 'image/png' });
    // 対抗戦アプリとの同期(デモ用の対抗戦シートを使う)
    this._post('saveSettings', { settings: { leagueSheetId: DEMO_LEAGUE_ID } }, T);
    this._post('syncLeague', {}, T);
    this._post('logout', {}, T);
    self.password = DEMO_PASSWORD;
  };

  /** デモ用の「対抗戦アプリのスプレッドシート」。自分(たろう)が出た対局が12件ある */
  DemoApi.prototype._makeLeague = function () {
    var book = window.GasMock.makeSpreadsheet(), rand = rng(77);
    var put = function (name, rows) { var sh = book.insertSheet(name); rows.forEach(function (r) { sh.appendRow(r); }); };
    var names = ['たろう'].concat(OPP_NAMES.slice(0, 9));
    put('settings', [['key', 'value'], ['leagueName', '麻雀チーム対抗戦']]);
    put('seasons', [['id', 'name', 'order', 'settings'], ['S1', '26-27', 1, JSON.stringify({ startScore: 25000, returnScore: 30000, uma: '50,10,-10,-30', tieRule: 'seat' })]]);
    put('users', [['id', 'nickname']].concat(names.map(function (n, i) { return ['u' + i, n]; })));
    var head = ['id', 'stage', 'date', 'round', 'note'];
    for (var s = 0; s < 4; s++) head.push('s' + s + 'User', 's' + s + 'Team', 's' + s + 'Score', 's' + s + 'Rank', 's' + s + 'Point');
    head.push('createdAt', 'updatedAt', 'updatedBy', 'table', 'season');
    var rows = [head];
    var d = new Date(); d.setDate(d.getDate() - 84);
    for (var i = 0; i < 12; i++) {
      d.setDate(d.getDate() + 7);
      var others = names.slice(1).sort(function () { return rand() - 0.5; }).slice(0, 3);
      var players = ['たろう'].concat(others).sort(function () { return rand() - 0.5; });
      var sc = [25000, 25000, 25000, 25000];
      for (var h = 0; h < 10; h++) { var w = Math.floor(rand() * 4), l = Math.floor(rand() * 4), a = [1000, 2000, 3900, 7700, 8000][Math.floor(rand() * 5)]; if (w !== l) { sc[w] += a; sc[l] -= a; } }
      var res = window.Core.calcGame(sc, { uma: '50,10,-10,-30', returnScore: 30000, tieRule: 'seat' });
      var row = ['lg' + i, 'regular', ymd(d), 1 + (i % 3), ''];
      for (var k = 0; k < 4; k++) row.push('u' + names.indexOf(players[k]), 't' + k, sc[k], res[k].rank, res[k].point);
      row.push('', '', '', i % 2 ? 'B' : 'A', 'S1');
      rows.push(row);
    }
    put('games', rows);
    return book;
  };

  /** 写真読み取りのデモ用: 写真の内容に関係なく、固定の読み取り結果を返す */
  DemoApi.prototype._fakeGemini = function (o) {
    if (/雀魂/.test(o && o.payload || '')) {
      var jt = { players: [{ rank: 1, name: 'ゆうき', score: 41200, scorePt: 31.2, rankPoint: 112 }, { rank: 2, name: 'たろう', isMe: true, score: 30100, scorePt: 10.1, rankPoint: 51 },
        { rank: 3, name: 'kaz', score: 18700, scorePt: -11.3, rankPoint: -11 }, { rank: 4, name: 'みく', score: 10000, scorePt: -30, rankPoint: -110 }], mode: '半荘戦', room: '金の間', matchType: '段位戦', note: 'デモの固定結果です' };
      return { code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(jt) }] } }] }) };
    }
    if (/AMOS/.test(o && o.payload || '')) {
      // 電動卓: 下家の右端が光で読めなかった例(合計から 0208 に決まる)
      var amos = { display: 'score', me: '0320', right: '020?', across: '0481', left: '-009', note: 'デモのため、画像に関係なく固定の結果です' };
      return { code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(amos) }] } }] }) };
    }
    var league = /チーム対抗戦/.test(o && o.payload || '');
    var out = league ? { games: [
      { round: 1, players: [{ name: 'はなこ', seat: '南', score: 318 }, { name: 'みさき', seat: '東', score: 452 }, { name: 'つばさ', seat: '西', score: 171 }, { name: 'ゆうき', seat: '北', score: 59 }] },
      { round: 2, players: [{ name: 'タロウ', seat: '西', score: 286 }, { name: 'ケンジ', seat: '北', score: 391 }, { name: 'もりもと', seat: '東', score: -12 }, { name: 'さくら', seat: '南', score: 335 }] }
    ], note: 'デモのため、写真の内容に関係なく固定の結果を表示しています。' } : { games: [
      { date: '', table: '3', round: 1, players: [{ name: 'taro', seat: '?', score: 412, point: 51.2 }, { name: '健二', seat: '?', score: 268, point: 6.8 },
        { name: 'もりもと', seat: '?', score: 195, point: -20.5 }, { name: 'はなこ', seat: '?', score: 125, point: -37.5 }] },
      { date: '', table: '3', round: 2, players: [{ name: 'taro', seat: '?', score: null, point: -12.4 }, { name: '健二', seat: '?', score: null, point: 33.1 },
        { name: 'もりもと', seat: '?', score: null, point: 9.8 }, { name: 'はなこ', seat: '?', score: null, point: -30.5 }] }
    ], note: 'デモのため、写真の内容に関係なく固定の結果を表示しています。' };
    return { code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }) };
  };

  DemoApi.prototype.call = function (action, payload, token) {
    var self = this;
    if (action === 'readScoreImage') this.env.props.GEMINI_API_KEY = 'demo';
    return new Promise(function (r) { setTimeout(r, action === 'readScoreImage' ? 1200 : 120); }).then(function () {
      var res = self.env.post(action, payload, token);
      if (!res.ok) throw new Error(res.error);
      return res.data;
    });
  };

  window.createApi = function (url) {
    if (!url && window.GasMock && window.GAS_SOURCE) return new DemoApi();
    return new RealApi(url);
  };
})();
