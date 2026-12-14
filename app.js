// 麻雀ログ — 画面
(function () {
  'use strict';

  var C = window.Core;
  var ME = C.ME;
  var cfg = window.APP_CONFIG || {};
  var api = window.createApi(cfg.API_URL);
  var $root = document.getElementById('app');
  var $modal = document.getElementById('modal');
  var $toast = document.getElementById('toast');
  var $loading = document.getElementById('loading');

  var state = { token: null, data: null, ui: {} };

  // ---------- 保存領域 (使えない環境でも動くように) ----------
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 無視 */ } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* 無視 */ } }
  };
  var KEY = api.demo ? 'mlog_demo_' : 'mlog_';

  // ---------- ユーティリティ ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ptClass(x) { return x > 0 ? 'plus' : (x < 0 ? 'minus' : ''); }
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function today() { return ymd(new Date()); }
  function eventById(id) { return (state.data.events || []).filter(function (e) { return e.id === id; })[0]; }
  function eventName(id) { var e = eventById(id); return e ? e.name : '(削除済み)'; }
  function oppById(id) { return (state.data.opponents || []).filter(function (o) { return o.id === id; })[0]; }
  function nicknames() { return state.data.settings.nicknames || []; }
  function isLeague(x) { return String((x && x.source) || '').indexOf('league:') === 0; }
  var LEAGUE_TAG = '<span class="tag league">対抗戦</span>';
  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  /** 対戦相手は ID とメモで表示する(名前は相手の編集画面でだけ表示) */
  function whoHtml(who) {
    if (who === ME) return '<span class="who-me">自分</span>';
    if (!who) return '<span class="muted">(不明)</span>';
    if (C.isX(who)) return '<span class="oid xid">' + esc(who) + '</span><span class="memo">不明</span>';
    var o = oppById(who);
    return '<span class="oid">' + esc(who) + '</span>' + (o && o.memo ? '<span class="memo">' + esc(o.memo) + '</span>' : '');
  }
  function whoText(who) {
    if (who === ME) return '自分';
    if (!who) return '(不明)';
    if (C.isX(who)) return who + ' 不明';
    var o = oppById(who);
    return who + (o && o.memo ? ' ' + o.memo : '');
  }

  function toast(msg, isErr) {
    $toast.textContent = msg;
    $toast.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { $toast.className = 'toast'; }, isErr ? 5000 : 2500);
  }
  function busy(on) { $loading.hidden = !on; }

  function call(action, payload, opts) {
    opts = opts || {};
    if (!opts.silent) busy(true);
    return api.call(action, payload, state.token).then(function (d) {
      busy(false); return d;
    }, function (e) {
      busy(false);
      if (/ログイン/.test(e.message) && action !== 'login') logoutLocal();
      if (!opts.quiet) toast(e.message, true);
      throw e;
    });
  }

  // ---------- 起動 ----------
  function start() {
    state.token = store.get(KEY + 'token');
    state.ui.f = { eventId: '', period: 'all', from: '', to: '' };
    var cached = store.get(KEY + 'cache');
    if (cached && !cached.namesHidden && cached.opponents) { cached = cacheCopy(cached); store.set(KEY + 'cache', cached); }
    if (state.token && cached) { state.data = normData(cached); render(); }
    if (state.token) refresh(!cached).catch(function () { if (!state.data) renderLogin(); });
    else renderLogin();
    window.addEventListener('hashchange', function () { closeModal(); if (state.data) render(); window.scrollTo(0, 0); });
  }

  /**
   * スマホに保存する用のコピー。対戦相手の名前・別名は保存しない(端末をなくしても名前が残らないように)。
   * 名前はサーバーから読み込んだあと、メモリの中だけに持つ。
   */
  function cacheCopy(d) {
    var c = JSON.parse(JSON.stringify(d));
    c.opponents = (c.opponents || []).map(function (o) { return { id: o.id, memo: o.memo }; });
    c.imports = []; // じゃんたまの相手の名前を含むので保存しない
    c.namesHidden = true;
    return c;
  }
  /** 名前を読み込み済みか(保存データから起動した直後は、まだ名前がない) */
  function namesReady() {
    if (state.data && !state.data.namesHidden) return true;
    toast('最新のデータを読み込んでいます。少し待ってからもう一度お試しください', true);
    refresh(false).catch(function () {});
    return false;
  }

  /** 成績画面の初期表示(設定 → 基本)。起動して最初にデータが届いたときに一度だけ当てる */
  function statsView() {
    var v = (state.data && state.data.settings && state.data.settings.statsView) || {};
    return { period: v.period || 'all', scope: v.scope || 'all', eventId: v.eventId || '', termStart: v.termStart || '', termEnd: v.termEnd || '',
      sections: v.sections || {} };
  }
  function applyStatsView() {
    if (state.ui.fInit || !state.data || state.data.mustChange) return;
    var v = statsView();
    state.ui.f = { eventId: v.eventId, period: v.period, from: '', to: '' };
    state.ui.scope = v.scope;
    state.ui.fInit = true;
  }
  function showSection(k) { var s = statsView().sections; return s[k] !== false; }

  /** 前の版で保存したデータには写真・日のメモがないので、空の一覧を足す */
  function normData(d) {
    if (d && !d.mustChange) { d.photos = d.photos || []; d.dayMemos = d.dayMemos || []; d.imports = d.imports || []; }
    if (d && !d.mustChange) { var keep = state.data; state.data = d; applyStatsView(); state.data = keep; }
    return d;
  }

  function refresh(showBusy) {
    var tok = state.token;
    return call('bootstrap', {}, { silent: !showBusy }).then(function (d) {
      if (!tok || state.token !== tok) return;
      state.data = normData(d);
      if (!d.mustChange) store.set(KEY + 'cache', cacheCopy(d));
      render();
    });
  }

  function logoutLocal() {
    state.token = null; state.data = null;
    state.ui = { f: state.ui.f };
    store.del(KEY + 'token'); store.del(KEY + 'cache');
    closeModal();
    busy(false);
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* 無視 */ }
    renderLogin();
  }
  function logout() {
    var tok = state.token;
    logoutLocal();
    if (tok) api.call('logout', {}, tok).catch(function () {});
  }

  // ---------- ログイン ----------
  function renderLogin() {
    document.title = '麻雀ログ';
    $root.innerHTML =
      '<div class="login"><div class="login-logo">🀄</div><h1>麻雀ログ</h1>' +
      (api.demo ? '<div class="demo-note">デモモードです(データはブラウザ内だけ、再読み込みで元に戻ります)<br>パスワード: <b>demo123456</b></div>' : '') +
      '<form id="loginForm" class="card">' +
      '<input type="text" name="username" value="owner" autocomplete="username" hidden>' +
      '<label>パスワード<input name="password" type="password" autocomplete="current-password" required></label>' +
      '<button class="btn primary block" type="submit">ログイン</button></form>' +
      '<p class="muted small center">パスワードを忘れたときは、Apps Script のエディタで resetPassword を実行してください</p></div>';
    document.getElementById('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var typed = e.target.password.value;
      call('login', { password: typed }).then(function (r) {
        state.token = r.token;
        store.set(KEY + 'token', r.token);
        state.ui.loginPassword = r.mustChange ? typed : null;
        location.hash = '#/stats';
        return refresh(true);
      }).catch(function () {});
    });
  }

  function renderForceChange() {
    var known = state.ui.loginPassword;
    document.title = 'パスワードの変更';
    $root.innerHTML =
      '<div class="login"><div class="login-logo">🔑</div><h1>パスワードの変更</h1>' +
      '<p class="small center">仮パスワードでログインしました。自分のパスワードを決めてください。</p>' +
      '<form id="forceForm" class="card">' +
      (known ? '' : '<label>今のパスワード(仮パスワード)<input type="password" name="old" autocomplete="current-password" required></label>') +
      '<label>新しいパスワード(10文字以上)<input type="password" name="nw" autocomplete="new-password" required minlength="10"></label>' +
      '<label>新しいパスワード(確認)<input type="password" name="nw2" autocomplete="new-password" required minlength="10"></label>' +
      '<button class="btn primary block" type="submit">変更してはじめる</button></form>' +
      '<p class="center"><button class="linkish" data-act="logout">ログアウト</button></p></div>';
    document.getElementById('forceForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      if (f.nw.value !== f.nw2.value) return toast('新しいパスワードが一致しません', true);
      call('changePassword', { oldPassword: known || f.old.value, newPassword: f.nw.value }).then(function () {
        state.ui.loginPassword = null;
        toast('パスワードを変更しました');
        return refresh(true);
      }).catch(function () {});
    });
  }

  // ---------- レイアウト ----------
  function route() {
    var parts = location.hash.replace(/^#\/?/, '').split('/');
    return { name: parts[0] || 'stats', a: parts[1] ? decodeURIComponent(parts[1]) : '', b: parts[2] };
  }

  function render() {
    if (state.data && state.data.mustChange) return renderForceChange();
    var r = route();
    var s = state.data.settings;
    document.title = s.appName;
    var body;
    switch (r.name) {
      case 'games': body = viewGames(); break;
      case 'input': body = viewInput(r.a); break;
      case 'opponents': body = r.a ? viewOpponent(r.a) : viewOpponents(); break;
      case 'unknown': body = viewUnknown(); break;
      case 'photos': body = viewPhotos(); break;
      case 'settings': body = viewSettings(r.a || 'basic'); break;
      default: r.name = 'stats'; body = viewStats();
    }
    var nav = [['stats', '📊', '成績'], ['games', '🀄', '対局'], ['input', '✏️', '入力'], ['opponents', '👥', '相手'], ['settings', '⚙️', '設定']];
    $root.innerHTML =
      '<header class="topbar"><div class="title"><div class="league">' + esc(s.appName) + '</div>' +
      '<div class="sub">' + esc(nicknames()[0] || 'ニックネーム未設定') + (api.demo ? ' ・ <span class="demo-badge">デモ</span>' : '') + '</div></div>' +
      '<button class="icon-btn" data-act="refresh" aria-label="更新">⟳</button></header>' +
      '<main class="content">' + serverWarning() + (nicknames().length ? '' :
        '<div class="notice">まず <a href="#/settings/basic"><b>設定</b></a> で、麻雀で使っているニックネームを登録してください。写真を読み取るときに、この名前の人を自分として扱います。</div>') +
      body + '</main>' +
      '<nav class="bottomnav">' + nav.map(function (n) {
        return '<a href="#/' + n[0] + '" class="' + (r.name === n[0] || (r.name === 'unknown' && n[0] === 'opponents') || (r.name === 'photos' && n[0] === 'games') ? 'on' : '') + '"><span>' + n[1] + '</span>' + n[2] + '</a>';
      }).join('') + '</nav>';
    afterRender(r);
  }

  // この画面が必要とするサーバーの版。古いと新しい機能が「不明な操作です」になる
  var NEED_SERVER = 15;
  function serverWarning() {
    var m = /log-v(\d+)/.exec(state.data.serverVersion || '');
    if (api.demo || !m || Number(m[1]) >= NEED_SERVER) return '';
    return '<div class="notice warn-notice">サーバー(Apps Script)が古い版です(' + esc(state.data.serverVersion) + ')。最新の Code.gs を貼り付けて、' +
      '「デプロイを管理 → 編集 → バージョン: 新バージョン → デプロイ」をしてください。そのままだと新しい機能が使えません。</div>';
  }

  // ---------- 絞り込み(イベント・期間) ----------
  var PERIODS = [['all', '全期間'], ['term', '今期'], ['year', '今年'], ['3m', '直近3か月'], ['month', '今月'],
    ['last10', '最近10戦'], ['last20', '最近20戦'], ['last50', '最近50戦'], ['last100', '最近100戦'], ['custom', '期間指定']];
  function periodRange(f) {
    var d = new Date(), y = d.getFullYear();
    if (f.period === 'year') return { from: y + '-01-01', to: '' };
    if (f.period === 'month') return { from: today().slice(0, 8) + '01', to: '' };
    if (f.period === '3m') { var x = new Date(d); x.setMonth(x.getMonth() - 3); return { from: ymd(x), to: '' }; }
    if (f.period === 'custom') return { from: f.from || '', to: f.to || '' };
    if (f.period === 'term') { var v = statsView(); return { from: v.termStart, to: v.termEnd }; }
    return { from: '', to: '' };
  }
  function filteredGames(ignoreEvent, scope) {
    var f = state.ui.f, p = periodRange(f);
    var list = C.filterGames(state.data.games, { eventId: ignoreEvent ? '' : f.eventId, from: p.from, to: p.to });
    if (scope) list = scopeGames(list, scope);   // 「最近 N 戦」はリアル／ネットで絞ってから数える
    var m = /^last(\d+)$/.exec(f.period || '');
    if (m) list = list.slice().sort(C.cmpGame).slice(-Number(m[1]));   // 最近 N 戦
    return list;
  }
  function filterBar() {
    var f = state.ui.f;
    if (f.eventId && !eventById(f.eventId)) f.eventId = '';
    return '<div class="filters">' +
      '<select data-change="filter" data-key="eventId" aria-label="イベント"><option value="">すべてのイベント</option>' +
      state.data.events.map(function (e) { return '<option value="' + esc(e.id) + '"' + (f.eventId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('') +
      '</select><select data-change="filter" data-key="period" aria-label="期間">' +
      PERIODS.filter(function (p) { return p[0] !== 'term' || statsView().termStart || f.period === 'term'; }).map(function (p) { return '<option value="' + p[0] + '"' + (f.period === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') +
      '</select></div>' +
      (f.period === 'custom' ? '<div class="filters"><input type="date" data-change="filter" data-key="from" value="' + esc(f.from) + '" aria-label="開始日">' +
        '<input type="date" data-change="filter" data-key="to" value="' + esc(f.to) + '" aria-label="終了日"></div>' : '');
  }

  function stat(label, val, cls) { return '<div class="stat"><div class="label">' + label + '</div><div class="val ' + (cls || '') + '">' + val + '</div></div>'; }
  function rankBar(s) {
    if (!s.games) return '';
    return '<div class="card"><div class="rankbar">' + s.ranks.map(function (n, i) {
      return n ? '<div class="seg-r r' + (i + 1) + '" style="flex:' + n + '">' + (i + 1) + '着</div>' : '';
    }).join('') + '</div><div class="rank-legend">' + s.ranks.map(function (n, i) {
      return '<span>' + (i + 1) + '着 <b>' + n + '</b>回 (' + C.pct(s.rankRates[i]) + ')</span>';
    }).join('') + '</div></div>';
  }
  function statsGrid(s) {
    return '<div class="stats-grid">' +
      stat('対局数', s.games) + stat('合計pt', C.fmtPt(s.pt), ptClass(s.pt)) + stat('平均pt', C.fmtPt(s.avgPt), ptClass(s.avgPt)) +
      stat('平均順位', s.games ? s.avgRank.toFixed(2) : '-') + stat('トップ率', s.games ? C.pct(s.topRate) : '-') + stat('ラス回避率', s.games ? C.pct(s.lastAvoidRate) : '-') +
      stat('連対率', s.games ? C.pct(s.rentaiRate) : '-') + stat('平均点', s.avgScore == null ? '-' : C.fmtScore(s.avgScore)) + stat('最高点', s.maxScore == null ? '-' : C.fmtScore(s.maxScore)) +
      '</div>';
  }

  // ---------- 成績 ----------
  function isOnlineGame(g) { var e = eventById(g.eventId); return !!(e && e.kind === 'online'); }
  var SCOPES = [['all', '全部'], ['real', 'リアル'], ['online', 'ネット'], ['ranked', '段位戦']];
  /** 段位戦の対局(ネットのイベントで、対戦モードが段位戦。モードが空の古い対局も段位戦とみなす) */
  function isRankedGame(g) { return isOnlineGame(g) && C.isRanked(g); }
  function scopeGames(games, scope) {
    if (scope === 'real') return games.filter(function (g) { return !isOnlineGame(g); });
    if (scope === 'online') return games.filter(isOnlineGame);
    if (scope === 'ranked') return games.filter(isRankedGame);
    return games;
  }
  function pctOr(x) { return x == null ? '<span class="muted">-</span>' : C.pct(x); }

  /** 雀魂の成績画面と同じ15項目を、同じ3列で表示する */
  function analysisGrid(a) {
    var cell = function (label, val) { return '<div class="an-cell"><span class="an-label">' + label + '</span><span class="an-val">' + val + '</span></div>'; };
    var col1 = ['一位率', '二位率', '三位率', '四位率'].map(function (l, i) { return cell(l, a.games ? C.pct(a.rankRates[i]) : '-'); }).join('') + cell('飛び率', pctOr(a.tobiRate));
    var col2 = cell('対戦数', a.games) + cell('平均和了', a.avgAgari == null ? '<span class="muted">-</span>' : a.avgAgari) +
      cell('平均順位', a.avgRank == null ? '-' : a.avgRank.toFixed(2)) + cell('最大連荘', a.maxRenchan == null ? '<span class="muted">-</span>' : a.maxRenchan) +
      cell('和了巡数', '<span class="muted">-</span>');
    var col3 = cell('和了率', pctOr(a.agariRate)) + cell('ツモ率', pctOr(a.tsumoRate)) + cell('放銃率', pctOr(a.houjuRate)) +
      cell('副露率', pctOr(a.furoRate)) + cell('立直率', pctOr(a.riichiRate));
    return '<div class="card an-grid"><div>' + col1 + '</div><div>' + col2 + '</div><div>' + col3 + '</div></div>' +
      '<div class="small muted an-note">' + (a.counterGames ? '和了率などの局の項目は、局カウンターを使った ' + a.counterGames + ' 戦(' + a.kyoku + ' 局)から計算しています。'
        : '和了率などの局の項目は、入力画面の「局カウンター」を使った対局から計算します。') + '和了巡数は記録していません。</div>';
  }

  /** リアルとネットを並べて比較する */
  function compareTable(games) {
    var r = C.analyze(scopeGames(games, 'real')), o = C.analyze(scopeGames(games, 'online'));
    if (!r.games || !o.games) return '';
    var row = function (l, a, b) { return '<tr><th>' + l + '</th><td>' + a + '</td><td>' + b + '</td></tr>'; };
    var num = function (x, d) { return x == null ? '-' : (d ? x.toFixed(d) : x); };
    return '<div class="section-title">リアルとネットの比較</div><div class="card"><table class="cmp"><tr><th></th><th>リアル</th><th>ネット</th></tr>' +
      row('対戦数', r.games, o.games) + row('平均順位', num(r.avgRank, 2), num(o.avgRank, 2)) +
      row('一位率', C.pct(r.rankRates[0]), C.pct(o.rankRates[0])) + row('四位率', C.pct(r.rankRates[3]), C.pct(o.rankRates[3])) +
      row('飛び率', pctOr(r.tobiRate), pctOr(o.tobiRate)) + row('和了率', pctOr(r.agariRate), pctOr(o.agariRate)) +
      row('放銃率', pctOr(r.houjuRate), pctOr(o.houjuRate)) + row('立直率', pctOr(r.riichiRate), pctOr(o.riichiRate)) +
      row('平均pt', C.fmtPt(r.avgPt), C.fmtPt(o.avgPt)) + '</table></div>';
  }

  /** 段位戦の部屋・東風/半荘ごとの成績 */
  function roomTable(games) {
    var keys = [], by = {};
    games.forEach(function (g) {
      var k = [g.room || '部屋なし', g.gameLength].filter(Boolean).join(' ');
      if (!by[k]) { by[k] = []; keys.push(k); }
      by[k].push(g);
    });
    if (keys.length < 2 && keys[0] === '部屋なし') return '';
    var order = function (k) { var i = C.JT_ROOMS.indexOf(k.split(' ')[0]); return (i < 0 ? 9 : i) * 10 + (/東風/.test(k) ? 0 : 1); };
    keys.sort(function (a, b) { return order(b) - order(a); });
    return '<div class="section-title">部屋別</div><div class="card list">' + keys.map(function (k) {
      var st = C.myStats(by[k]);
      return '<div class="row"><div class="grow"><div class="name">' + esc(k) + '</div>' +
        '<div class="small muted">' + st.games + '戦 ・ 平均順位 ' + st.avgRank.toFixed(2) + ' ・ 四位率 ' + C.pct(st.rankRates[3]) +
        ' ・ 平均 ' + C.fmtPt(st.avgPt) + '</div></div><div class="pt ' + ptClass(st.pt) + '">' + C.fmtPt(st.pt) + '</div></div>';
    }).join('') + '</div>';
  }

  /** 折れ線グラフ(SVG)。values は古い順。null は飛ばす */
  function lineChart(values, opt) {
    opt = opt || {};
    var pts = values.map(function (v, i) { return { i: i, v: v }; }).filter(function (p) { return p.v != null; });
    if (pts.length < 2) return '<div class="small muted">データが少ないため、グラフはまだ表示できません</div>';
    var W = 320, H = 120, P = 26;
    var min = opt.min != null ? opt.min : Math.min.apply(null, pts.map(function (p) { return p.v; }));
    var max = opt.max != null ? opt.max : Math.max.apply(null, pts.map(function (p) { return p.v; }));
    if (min === max) { min -= 1; max += 1; }
    var x = function (i) { return P + (W - P - 6) * i / (values.length - 1); };
    var y = function (v) { var t = (v - min) / (max - min); return 8 + (H - 22) * (opt.invert ? t : 1 - t); };
    var line = pts.map(function (p) { return x(p.i).toFixed(1) + ',' + y(p.v).toFixed(1); }).join(' ');
    var zero = (opt.zero && min < 0 && max > 0) ? '<line x1="' + P + '" x2="' + (W - 6) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" class="ch-zero"/>' : '';
    var fmt = opt.fmt || function (v) { return String(v); };
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opt.label || 'グラフ') + '">' + zero +
      '<text x="2" y="' + (y(max) + 4).toFixed(1) + '" class="ch-ax">' + esc(fmt(opt.invert ? min : max)) + '</text>' +
      '<text x="2" y="' + (y(min) + 4).toFixed(1) + '" class="ch-ax">' + esc(fmt(opt.invert ? max : min)) + '</text>' +
      '<polyline points="' + line + '" class="ch-line"/></svg>';
  }

  function viewStats() {
    var scope = state.ui.scope || 'all';
    var games = filteredGames(false, scope);
    var s = C.myStats(games);
    var a = C.analyze(games);
    var tr = C.trend(games, 20);
    var html = filterBar() + '<div class="seg">' + SCOPES.map(function (x) {
      return '<button type="button" data-act="scope" data-val="' + x[0] + '" class="' + (scope === x[0] ? 'on' : '') + '">' + x[1] + '</button>';
    }).join('') + '</div>' + (showSection('analysis') ? analysisGrid(a) : '') +
      (showSection('totals') ? '<div class="stats-grid">' + stat('合計pt', C.fmtPt(s.pt), ptClass(s.pt)) + stat('平均pt', C.fmtPt(s.avgPt), ptClass(s.avgPt)) +
        stat('平均点', s.avgScore == null ? '-' : C.fmtScore(s.avgScore)) + '</div>' : '') + (showSection('rankbar') ? rankBar(s) : '');
    if (s.games >= 2 && showSection('charts')) {
      html += '<div class="section-title">合計 pt の推移</div><div class="card">' + lineChart(tr.map(function (t) { return t.pt; }), { zero: true, label: '合計ptの推移', fmt: C.fmtPt }) + '</div>' +
        '<div class="section-title">平均順位の推移(直近20戦)</div><div class="card">' + lineChart(tr.map(function (t) { return t.avgRank; }), { min: 1, max: 4, invert: true, label: '平均順位の推移', fmt: function (v) { return v.toFixed(1); } }) +
        '<div class="small muted">上にいくほど順位がよい(1.0 が最高)</div></div>';
    }
    if (scope === 'all' && showSection('compare')) html += compareTable(filteredGames(false));
    if (scope === 'ranked' && s.games) html += roomTable(games);
    if (!s.games) return html + '<div class="card empty">この条件の対局はまだありません<br><a class="btn primary" href="#/input" style="margin-top:12px">対局を入力する</a></div>';
    if (!state.ui.f.eventId && showSection('events')) {
      var all = filteredGames(true, scope);
      var rows = state.data.events.map(function (e) {
        return { e: e, s: C.myStats(all.filter(function (g) { return g.eventId === e.id; })) };
      }).filter(function (x) { return x.s.games; });
      rows = rows.filter(function (x) { return scope === 'all' || (scope !== 'real') === (x.e.kind === 'online'); });
      if (rows.length > 1) {
        html += '<div class="section-title">イベント別</div><div class="card list">' + rows.map(function (x) {
          return '<div class="row clickable" data-act="pick-event" data-id="' + esc(x.e.id) + '"><div class="grow"><div class="name">' + esc(x.e.name) + '</div>' +
            '<div class="small muted">' + esc(C.kindLabel(x.e.kind)) + ' ・ ' + x.s.games + '戦 ・ 平均順位 ' + x.s.avgRank.toFixed(2) + ' ・ トップ率 ' + C.pct(x.s.topRate) + '</div></div>' +
            '<div class="pt ' + ptClass(x.s.pt) + '">' + C.fmtPt(x.s.pt) + '</div></div>';
        }).join('') + '</div>';
      }
    }
    var months = C.monthlyStats(games);
    if (months.length > 1 && showSection('months')) {
      html += '<div class="section-title">月別</div><div class="card list">' + months.slice(0, 12).map(function (m) {
        return '<div class="row"><div class="grow"><div class="name">' + esc(m.month.replace('-', '年') + '月') + '</div>' +
          '<div class="small muted">' + m.games + '戦 ・ 平均順位 ' + m.avgRank.toFixed(2) + '</div></div><div class="pt ' + ptClass(m.pt) + '">' + C.fmtPt(m.pt) + '</div></div>';
      }).join('') + '</div>';
    }
    if (showSection('recent')) html += '<div class="section-title">最近の対局</div><div class="card list">' +
      s.history.slice(0, 5).map(function (h) { return gameRow(h.game); }).join('') +
      '</div><a class="btn block" href="#/games">すべての対局を見る</a>';
    return html;
  }

  /** イベントのルールの説明(1行) */
  function ruleText(r) {
    if (C.isJantama(r)) return '雀魂の段位pt(対戦モード・部屋・東風/半荘・段位で計算)';
    return '持ち点 ' + C.fmtScore(r.startScore) + ' / 返し ' + C.fmtScore(r.returnScore) + ' / 順位点 ' + esc(r.uma) +
      ' / 同点 ' + (r.tieRule === 'split' ? '順位点を等分' : '起家に近い方が上');
  }
  /** 雀魂の対局の「金の間 半荘 雀傑★1」 */
  function jtLabel(g) {
    if (g.matchType && g.matchType !== '段位戦') return [g.matchType, g.gameLength].filter(Boolean).join(' ');
    return [g.room, g.gameLength, g.dan].filter(Boolean).join(' ');
  }
  /** 前回の雀魂の対局の部屋・長さ・段位(次の入力の初期値) */
  function lastJt() {
    var v = store.get(KEY + 'lastJt');
    if (v && (v.room || v.matchType)) return v;
    var g = state.data.games.filter(function (x) { return x.dan; }).sort(function (a, b) { return C.cmpGame(b, a); })[0];
    return g ? { room: g.room, gameLength: g.gameLength, dan: g.dan, matchType: '段位戦' } : { room: '', gameLength: '半荘', dan: '', matchType: '段位戦' };
  }

  // ---------- 対局一覧 ----------
  function gameRow(g) {
    var me = C.mySeat(g);
    var open = state.ui.openGame === g.id;
    var head = '<div class="row clickable" data-act="toggle-game" data-id="' + esc(g.id) + '">' +
      '<div class="rank-badge r' + me.rank + '">' + me.rank + '</div>' +
      '<div class="grow"><div class="name">' + esc(g.date) + (C.gameLabel(g) ? ' ' + esc(C.gameLabel(g)) : '') + '</div>' +
      '<div class="small muted">' + (isLeague(g) ? LEAGUE_TAG + ' ' : '') + esc(eventName(g.eventId)) + (jtLabel(g) ? ' ・ ' + esc(jtLabel(g)) : '') + ' ・ ' + C.SEAT_LABEL[me.seat] + '家' + (g.mode === 'point' ? '' : ' ・ ' + C.fmtScore(me.score) + '点') + '</div></div>' +
      (g.memo || photosOf(g.id).length ? '<span class="marks">' + (g.memo ? '📝' : '') + (photosOf(g.id).length ? '📷' : '') + '</span>' : '') +
      '<div class="pt ' + ptClass(me.point) + '">' + C.fmtPt(me.point) + '</div></div>';
    if (!open) return head;
    var photos = photosOf(g.id);
    return head + '<div class="game-detail">' + gameTable(g) +
      (g.note ? '<div class="small muted">ひとこと: ' + esc(g.note) + '</div>' : '') +
      '<div class="memo-box">' + (g.memo ? '<div class="memo-text">' + esc(g.memo) + '</div>' : '') +
      '<div class="memo-actions"><button type="button" class="btn small-btn" data-act="memo-game" data-id="' + esc(g.id) + '">✏️ ' + (g.memo ? 'メモを直す' : 'メモを書く') + '</button>' +
      '<label class="btn small-btn">📷 写真を追加<input type="file" accept="image/*" multiple data-change="photo-add" data-game="' + esc(g.id) + '" data-date="' + esc(g.date) + '"></label></div>' +
      (photos.length ? thumbsHtml(photos) : '') + '</div>' +
      (g.mode === 'point' ? '<div class="small muted">pt で記録した対局です</div>' : '') +
      (isLeague(g) ? '<div class="small muted">対抗戦アプリと同期している対局です。点数や相手は対抗戦アプリで直してください(次の同期で反映されます)。メモと写真はここで付けられます。</div></div>' :
        '<div class="actions"><button class="btn danger" data-act="del-game" data-id="' + esc(g.id) + '">削除</button>' +
        '<a class="btn" href="#/input/' + esc(g.id) + '">編集</a></div></div>');
  }
  function gameTable(g, highlight) {
    var seats = g.seats.slice().sort(function (a, b) { return a.rank - b.rank || a.seat - b.seat; });
    return '<table class="gt">' + seats.map(function (s) {
      var link = C.isX(s.who) ? ' data-act="assign-x" data-id="' + esc(g.id) + '" data-seat="' + s.seat + '"'
        : (s.who && s.who !== ME ? ' data-act="go-opp" data-id="' + esc(s.who) + '"' : '');
      return '<tr class="' + (s.who === ME ? 'mine' : (highlight && s.who === highlight ? 'hl' : '')) + '"><td class="rk r' + s.rank + '">' + s.rank + '</td>' +
        '<td' + link + (link ? ' class="clickable"' : '') + '>' + whoHtml(s.who) + '<div class="small muted">' + C.SEAT_LABEL[s.seat] + '家</div></td>' +
        '<td class="num">' + (g.mode === 'point' ? '' : C.fmtScore(s.score)) + '</td><td class="num pt ' + ptClass(s.point) + '">' + C.fmtPt(s.point) + '</td></tr>';
    }).join('') + '</table>';
  }

  function viewGames() {
    var q = C.normName(state.ui.q || '');
    var memos = dayMemosByDate();
    var games = filteredGames(false).slice().sort(C.cmpGame).reverse().filter(function (g) {
      if (state.ui.photoOnly && !photosOf(g.id).length) return false;
      if (!q) return true;
      var text = [g.memo, g.note, eventName(g.eventId)].concat((memos[g.date] || []).map(function (m) { return m.text; }))
        .concat(photosOf(g.id).map(function (p) { return p.memo; })).concat(g.seats.map(function (s) { var o = oppById(s.who); return s.who + ' ' + (o ? o.memo : ''); })).join(' ');
      return C.normName(text).indexOf(q) >= 0;
    });
    var limit = state.ui.gameLimit || 50;
    var inbox = state.data.photos.filter(function (p) { return !p.gameId; });
    var html = filterBar() +
      '<div class="filters"><input type="search" data-input="q" value="' + esc(state.ui.q || '') + '" placeholder="メモや相手で探す" aria-label="検索">' +
      '<label class="check inline-check"><input type="checkbox" data-change="photo-only"' + (state.ui.photoOnly ? ' checked' : '') + '> 写真あり</label></div>' +
      (inbox.length ? '<a class="card row unknown-link" href="#/photos"><div class="grow"><div class="name">📷 未整理の写真 ' + inbox.length + '枚</div><div class="small muted">対局に付けると、対局の詳細から見られます</div></div><span class="chev">›</span></a>' : '') +
      '<div class="meta">' + games.length + '件の対局 <button type="button" class="linkish" data-act="day-memo-new">＋ 日のメモ</button></div><div class="card list">';
    var lastDate = null;
    html += games.length ? games.slice(0, limit).map(function (g) {
      var head = '';
      if (g.date !== lastDate) {
        lastDate = g.date;
        head = '<div class="date-head"><span>' + esc(g.date) + '</span><button type="button" class="linkish" data-act="day-memo-new" data-date="' + esc(g.date) + '">＋ 日のメモ</button></div>' +
          (memos[g.date] || []).map(dayMemoHtml).join('');
      }
      return head + gameRow(g);
    }).join('') : '<div class="empty">この条件の対局はありません</div>';
    html += '</div>';
    // 対局のない日のメモ
    var gameDates = {};
    state.data.games.forEach(function (g) { gameDates[g.date] = true; });
    var lone = state.data.dayMemos.filter(function (m) { return !gameDates[m.date] && (!q || C.normName(m.text).indexOf(q) >= 0); })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    if (lone.length) html += '<div class="section-title">対局のない日のメモ</div><div class="card list">' + lone.map(function (m) {
      return '<div class="date-head"><span>' + esc(m.date) + '</span></div>' + dayMemoHtml(m);
    }).join('') + '</div>';
    if (games.length > limit) html += '<button class="btn block" data-act="more-games">さらに表示</button>';
    return html;
  }

  // ---------- 入力 ----------
  function newForm(keep) {
    keep = keep || {};
    var evId = keep.eventId || store.get(KEY + 'lastEvent') || '';
    if (!eventById(evId)) evId = state.data.events[0] ? state.data.events[0].id : '';
    var jt = lastJt();
    return { id: '', eventId: evId, date: keep.date || today(), table: keep.table || '', round: '', note: '', memo: '', mode: 'score',
      room: jt.room || '', gameLength: jt.gameLength || '半荘', dan: jt.dan || '', matchType: jt.matchType || '段位戦', oppLastPt: '', touched: {},
      seats: [0, 1, 2, 3].map(function () { return { who: '', newName: '', readName: '', score: '', point: '' }; }) };
  }
  function formFromGame(g) {
    return { id: g.id, eventId: g.eventId, date: g.date, table: g.table, round: g.round === '' ? '' : String(g.round), note: g.note, memo: g.memo || '', mode: g.mode,
      room: g.room || '', gameLength: g.gameLength || '', dan: g.dan || '', matchType: g.matchType || '段位戦', oppLastPt: g.oppLastPt === undefined ? '' : g.oppLastPt, touched: {},
      seats: g.seats.map(function (s) { return { who: s.who, newName: '', readName: '', score: g.mode === 'point' ? '' : String(s.score), point: g.mode === 'point' ? String(s.point) : '' }; }) };
  }

  function viewInput(editId) {
    var f = state.ui.form;
    if (editId) {
      if (!f || f.id !== editId) {
        var g = state.data.games.filter(function (x) { return x.id === editId; })[0];
        if (!g) return '<div class="card empty">対局が見つかりません</div>';
        if (isLeague(g)) return '<div class="card empty">対抗戦アプリと同期している対局は、ここでは直せません。<br>対抗戦アプリで直すと、次の同期で反映されます。</div>';
        f = state.ui.form = formFromGame(g);
      }
    } else if (!f || f.id) {
      f = state.ui.form = newForm();
    }
    var ev = eventById(f.eventId);
    var html = '<form id="gameForm" class="card form" autocomplete="off">' +
      '<div class="card-title">' + (f.id ? '対局の編集' : '対局の入力') + '</div>';
    if (!f.id) {
      var fmt = state.ui.ocrFormat || 'other';
      html += importsHtml() + counterHtml() + '<div class="scan-row"><button type="button" class="btn primary" data-act="scan-open">📷 電動卓をスキャン</button>' +
        '<button type="button" class="btn" data-act="voice-score">🎤 音声で点数</button></div>' +
        '<label class="btn block keep-photo">📷 配牌などの写真をとりあえず保存<input type="file" accept="image/*" multiple data-change="photo-add" data-game="" data-date="' + esc(f.date) + '"></label>' +
        '<div id="scanPanel">' + scanPanelHtml() + '</div>' +
        '<div class="photo-row"><label class="btn photo-btn">🖼 写真から読み取る<input type="file" accept="image/*" data-change="photo"></label>' +
        '<select data-change="ocr-format" aria-label="写真の種類">' +
        [['other', '成績表(雀荘・大会など)'], ['league', 'チーム対抗戦の用紙'], ['amos', '電動卓の表示']].map(function (o) {
          return '<option value="' + o[0] + '"' + (fmt === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></div>' +
        '<div id="ocrResult">' + ocrHtml() + '</div>';
    }
    html += '<label>イベント<select name="eventId" data-change="form">' + state.data.events.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (f.eventId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
    }).join('') + '</select></label>' +
      (ev ? '<div class="small muted rule-line">ルール: ' + ruleText(ev.rules) + '</div>' : '') +
      (ev && C.isJantama(ev.rules) ? jtFieldsHtml(f) : '') +
      '<div class="row3"><label>日付<input type="date" name="date" value="' + esc(f.date) + '" data-input="form" required></label>' +
      '<label>卓<input name="table" value="' + esc(f.table) + '" maxlength="10" data-input="form" placeholder="A"></label>' +
      '<label>試合<input name="round" value="' + esc(f.round) + '" inputmode="numeric" maxlength="3" data-input="form" placeholder="1"></label></div>' +
      '<div class="seg mode-seg"><button type="button" data-act="mode" data-val="score" class="' + (f.mode === 'score' ? 'on' : '') + '">点数で入力</button>' +
      '<button type="button" data-act="mode" data-val="point" class="' + (f.mode === 'point' ? 'on' : '') + '">pt で入力</button></div>' +
      '<p class="small muted">左の「東南西北」を押すと席を変えられます(起家が東)。' + (f.mode === 'point' ? 'pt は順位点込みの成績を入力します(点数が分からない雀荘の成績表など)。' : '') + '</p>' +
      seatRowsHtml(f) +
      '<div id="preview" class="preview">' + previewHtml() + '</div>' +
      '<label>ひとこと(一覧に表示)<input name="note" value="' + esc(f.note) + '" maxlength="100" data-input="form"></label>' +
      '<label>メモ<span class="label-actions"><button type="button" class="linkish" data-act="mic" data-target="formMemo">🎤 話して入力</button></span>' +
      '<textarea id="formMemo" name="memo" rows="3" maxlength="2000" data-input="form" placeholder="気になった局、反省点など">' + esc(f.memo || '') + '</textarea></label>' +
      '<div class="actions">' + (f.id ? '<a class="btn" href="#/games">やめる</a>' : '<button type="button" class="btn" data-act="clear-form">クリア</button>') +
      '<button class="btn primary" type="submit">保存</button></div></form>';
    return html;
  }

  function jtSelect(name, list, cur, label) {
    return '<label>' + label + '<select name="' + name + '" data-change="form"><option value="">選んでください</option>' + list.map(function (v) {
      return '<option value="' + esc(v) + '"' + (cur === v ? ' selected' : '') + '>' + esc(v) + '</option>';
    }).join('') + '</select></label>';
  }
  function jtFieldsHtml(f) {
    var ranked = C.isRanked(f);
    return '<div class="jt-row">' + jtSelect('matchType', C.JT_MATCHES, f.matchType || '段位戦', '対戦モード') + jtSelect('gameLength', C.JT_LENGTHS, f.gameLength, '東風/半荘') +
      (ranked ? jtSelect('room', C.JT_ROOMS, f.room, '部屋') + jtSelect('dan', C.JT_DANS, f.dan, '自分の段位(対局前)') : '') + '</div>' +

      (ranked ? '' : '<p class="small muted">' + esc(f.matchType) + 'は段位pt が付かないので、素点 + 基本の順位点(+15 / +5 / −5 / −15)で記録します。</p>');
  }

  function whoOptions(cur, seat) {
    var opps = state.data.opponents.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    return '<option value=""' + (!cur && !seat.newName ? ' selected' : '') + '>(不明 → X を自動で付けます)</option>' +
      '<option value="' + ME + '"' + (cur === ME ? ' selected' : '') + '>自分</option>' +
      (seat.newName ? '<option value="__keepnew" selected>新しい相手(保存時に ID を付けます)</option>' : '') +
      '<option value="__new">＋ 新しい相手を追加…</option>' +
      '<optgroup label="対戦相手">' + opps.map(function (o) {
        return '<option value="' + esc(o.id) + '"' + (cur === o.id ? ' selected' : '') + '>' + esc(o.id + (o.memo ? ' ' + o.memo : '')) + '</option>';
      }).join('') + '</optgroup>' +
      '<optgroup label="不明な相手">' + ['X001', 'X002', 'X003'].map(function (x) {
        return '<option value="' + x + '"' + (cur === x ? ' selected' : '') + '>' + x + ' 不明</option>';
      }).join('') + '</optgroup>';
  }

  /** 行の席(0=東〜3=北)。選び直していなければ行の順 */
  function windOf(f, i) { var w = f.seats[i].wind; return w == null || w === '' ? i : Number(w); }
  /** 席の順(東→北)に並べた行の番号。同じ席が2つあれば dup にその席を入れる */
  function seatOrder(f) {
    var order = [], dup = [];
    f.seats.forEach(function (s, i) { var w = windOf(f, i); if (order[w] != null) { if (dup.indexOf(w) < 0) dup.push(w); } else order[w] = i; });
    return { order: order, dup: dup, ok: !dup.length && [0, 1, 2, 3].every(function (w) { return order[w] != null; }) };
  }

  function seatRowsHtml(f) {
    var so = seatOrder(f);
    return f.seats.map(function (s, i) {
      var val = f.mode === 'point' ? s.point : s.score, w = windOf(f, i);
      return '<div class="seat-row"><select class="seat seat-sel' + (so.dup.indexOf(w) >= 0 ? ' dup' : '') + '" data-change="seat-wind" data-i="' + i + '" aria-label="席">' +
        C.SEAT_LABEL.map(function (l, k) { return '<option value="' + k + '"' + (k === w ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select>' +
        '<select data-change="seat-who" data-i="' + i + '" aria-label="' + C.SEAT_LABEL[w] + '家">' + whoOptions(s.who, s) + '</select>' +
        '<button type="button" class="pm" data-act="neg" data-i="' + i + '" aria-label="符号を反転">±</button>' +
        '<input class="score" data-input="seat-val" data-i="' + i + '" value="' + esc(val) + '" inputmode="decimal" placeholder="' + (f.mode === 'point' ? 'pt' : '点数') + '"></div>' +
        (s.newName ? '<div class="seat-sub small muted">新しい相手として登録します(名前: ' + esc(s.newName) + ')</div>' :
          (s.readName && s.who && s.who !== ME ? '<div class="seat-sub small muted">読み取った名前を ' + esc(s.who) + ' の別名として覚えます</div>' : ''));
    }).join('');
  }

  function toHalf(v) {
    return String(v == null ? '' : v).replace(/[０-９．－]/g, function (c) { return c === '．' ? '.' : c === '－' ? '-' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/^[▲△−ー]/, '-').replace(/[,，\s]/g, '');
  }

  function previewHtml() {
    var f = state.ui.form, ev = eventById(f.eventId);
    if (!ev) return '<div class="warn">イベントを作成してください(設定 → イベント)</div>';
    var key = f.mode === 'point' ? 'point' : 'score';
    var so = seatOrder(f);
    if (!so.ok) {
      return '<div class="warn">⚠ 席が重複しています(' + so.dup.map(function (w) { return C.SEAT_LABEL[w]; }).join('・') + ' が2つ)。東・南・西・北を1つずつにしてください</div>';
    }
    // ここから先は席の順(東→北)で扱う。row は画面の行の番号
    var rows = so.order;
    var vals = rows.map(function (r) { var v = toHalf(f.seats[r][key]); return v === '' || isNaN(v) ? null : Number(v); });
    var warn = [];
    var meN = f.seats.filter(function (s) { return s.who === ME; }).length;
    if (meN !== 1) warn.push('4人のうち1人を「自分」にしてください');
    var ids = f.seats.map(function (s) { return s.who; }).filter(function (w) { return w && w !== ME; });
    if (ids.some(function (w, i) { return ids.indexOf(w) !== i; })) warn.push('同じ相手が2回入っています');
    var html = '';
    if (key === 'score') {
      var total = vals.reduce(function (a, b) { return a + (b || 0); }, 0), want = ev.rules.startScore * 4;
      html += '<div class="sum' + (total === want ? ' ok' : '') + '">合計 ' + C.fmtScore(total) + ' / ' + C.fmtScore(want) + ' 点' +
        (total === want ? ' ✓' : '(差 ' + C.fmtScore(total - want) + ')') + '</div>';
      if (vals.some(function (x) { return x !== null && x % 100 !== 0; })) warn.push('点数は100点単位で入力してください');
      var jt = C.isJantama(ev.rules);
      var ranked = jt && C.isRanked(f);
      if (ranked && (!f.room || !f.gameLength || !f.dan)) warn.push('部屋・東風/半荘・段位を選んでください(段位pt の計算に使います)');
      if (vals.every(function (x) { return x !== null; }) && total === want) {
        var meSeat = rows.map(function (r) { return f.seats[r].who; }).indexOf(ME);
        var res = jt ? C.jantamaCalc(vals, meSeat, f) : C.calcGame(vals, ev.rules);
        html += resultTable(res.map(function (r, i) { return { seat: i, row: rows[i], rank: r.rank, point: r.point, score: vals[i] }; }));
        if (ranked && meSeat >= 0) {
          html += '<div class="small muted">自分の段位pt: <b class="pt ' + ptClass(res[meSeat].point) + '">' + C.fmtPt(res[meSeat].point) + '</b>' +
            (meSeat !== res.map(function (r) { return r.rank; }).indexOf(4) ?
              (f.oppLastPt !== '' && f.oppLastPt != null ? '(4位の相手は画像の段位pt ' + C.fmtPt(Number(f.oppLastPt)) + ' を使っています)' : '(4位の相手は段位が分からないので −15 までで計算)') : '') + '</div>';
          if (f.readDanPt != null && f.readDanPt !== '' && Number(f.readDanPt) !== res[meSeat].point) {
            warn.push('画面の段位pt(' + C.fmtPt(Number(f.readDanPt)) + ')と計算(' + C.fmtPt(res[meSeat].point) + ')が違います。部屋・東風/半荘・段位を確認してください');
          }
        }
      }
    } else if (vals.every(function (x) { return x !== null; })) {
      var rk = C.rankByPoints(vals);
      var sum = Math.round(vals.reduce(function (a, b) { return a + b; }, 0) * 10) / 10;
      html += '<div class="sum' + (sum === 0 ? ' ok' : '') + '">pt の合計 ' + C.fmtPt(sum) + (sum === 0 ? ' ✓' : '(0 にならない場合はチップ・場代などを確認)') + '</div>';
      html += resultTable(vals.map(function (v, i) { return { seat: i, row: rows[i], rank: rk[i], point: Math.round(v * 10) / 10, score: '' }; }));
    }
    if (f.importNotes) f.importNotes.forEach(function (n) { warn.push(n); });
    if (f.importCheck) warn.push('画像の読み取りで合わなかったところがあります: ' + f.importCheck.join(' / ') + '。画像と見比べてください');
    if (vals.every(function (x) { return x !== null; })) {
      var d = findDup(f, vals);
      if (d) warn.push(dupMessage(d));
    }
    return html + warn.map(function (w) { return '<div class="warn">⚠ ' + esc(w) + '</div>'; }).join('');
  }

  /**
   * 同じ対局がもう登録されていないか(画面が持っている対局の中から探す。通信もシートの読み込みもしない)。
   * 同じ日付・同じ入力方法で、4つの点数(pt)が並びを問わず同じなら重複とみなす。直している対局そのものは除く。
   */
  function findDup(f, vals) {
    var key = C.dupKey(f.mode === 'point' ? 'point' : 'score', f.date, vals);
    return state.data.games.filter(function (g) { return g.id !== f.id && C.gameDupKey(g) === key; })[0] || null;
  }
  function dupMessage(g) {
    return '同じ日付・同じ点数の対局がすでにあります(' + eventName(g.eventId) + (g.table ? ' ' + g.table + '卓' : '') + (g.round ? ' 第' + g.round + '試合' : '') + ')';
  }

  function resultTable(rows) {
    var f = state.ui.form;
    return '<table class="gt">' + rows.sort(function (a, b) { return a.rank - b.rank || a.seat - b.seat; }).map(function (r) {
      var s = f.seats[r.row == null ? r.seat : r.row];
      return '<tr class="' + (s.who === ME ? 'mine' : '') + '"><td class="rk r' + r.rank + '">' + r.rank + '</td><td>' +
        (s.newName ? '<span class="muted">新しい相手</span>' : whoHtml(s.who)) + ' <span class="small muted">' + C.SEAT_LABEL[r.seat] + '</span></td>' +
        '<td class="num">' + (r.score === '' ? '' : C.fmtScore(r.score)) + '</td><td class="num pt ' + ptClass(r.point) + '">' + C.fmtPt(r.point) + '</td></tr>';
    }).join('') + '</table>';
  }
  function updatePreview() { var el = document.getElementById('preview'); if (el) el.innerHTML = previewHtml(); }

  function saveForm(allowDup) {
    var f = state.ui.form;
    var key = f.mode === 'point' ? 'point' : 'score';
    var so = seatOrder(f);
    if (!so.ok) return toast('席が重複しています。東・南・西・北を1つずつにしてください', true);
    var rows = so.order;
    if (!allowDup) {
      var vals0 = rows.map(function (r) { return Number(toHalf(f.seats[r][key])); });
      var d0 = vals0.every(function (v) { return !isNaN(v); }) ? findDup(f, vals0) : null;
      if (d0) return ask(dupMessage(d0) + '。二重登録ではありませんか？それでも保存しますか？', function () { saveForm(true); }, 'それでも保存する');
    }
    var game = { id: f.id || undefined, eventId: f.eventId, date: f.date, table: f.table, round: toHalf(f.round), note: f.note, memo: f.memo || '', mode: f.mode,
      source: f.source || '', room: f.room || '', gameLength: f.gameLength || '', dan: f.dan || '', matchType: f.matchType || '', oppLastPt: f.oppLastPt == null ? '' : f.oppLastPt,
      readDanPt: f.readDanPt == null ? '' : f.readDanPt,
      counter: (!f.id && counterState() && counterState().counts.kyoku) ? counterState().counts : undefined,
      allowDuplicate: !!allowDup,
      seats: rows.map(function (r) {   // 席の順(東→北)で送る
        var s = f.seats[r];
        var o = s.newName ? { newName: s.newName } : { who: s.who };
        if (s.readName && s.who && s.who !== ME) o.readName = s.readName;
        o[key] = toHalf(s[key]);
        return o;
      }) };
    call('saveGame', { game: game }, { quiet: true }).catch(function (e) {
      // ほかの端末で登録した分など、画面にまだない対局と重なったときはサーバーが知らせる
      var m = /^DUPLICATE:(.*)$/.exec(e.message || '');
      if (m) ask(m[1] + '。二重登録ではありませんか？それでも保存しますか？', function () { saveForm(true); }, 'それでも保存する');
      else toast(e.message, true);
      throw e;
    }).then(function (g) {
      store.set(KEY + 'lastEvent', f.eventId);
      if (f.importId) store.set(KEY + 'jantamaEvent', f.eventId);
      if (g.matchType) {
        var prev = lastJt();
        // 段位戦以外のときは、前回の部屋・段位を残しておく(次の段位戦で使う)
        store.set(KEY + 'lastJt', { matchType: g.matchType, gameLength: g.gameLength, room: g.room || prev.room || '', dan: g.dan || prev.dan || '' });
      }
      if (f.relSeats) {
        // 卓での並び(下家・対面・上家)を覚えておき、次の半荘で「前回と同じ並び」に使う
        var rel = { date: f.date, table: f.table };
        ['right', 'across', 'left'].forEach(function (k) { rel[k] = g.seats[windOf(f, f.relSeats[k])].who; });
        store.set(KEY + 'lastRel', rel);
      }
      if (state.ui.scan && !f.id) state.ui.scan = null;
      if (game.counter) { store.del(KEY + 'counter'); state.ui.counterUndo = []; }
      if (f.importId) api.call('closeImport', { id: f.importId }, state.token).catch(function () {});
      var msg = '保存しました' + (g.createdOpponents && g.createdOpponents.length ? '(新しい相手: ' + g.createdOpponents.join('、') + ')' : '') +
        (g.danPtCheck ? '。画面の段位pt ' + C.fmtPt(g.danPtCheck.read) + ' と計算 ' + C.fmtPt(g.danPtCheck.calc) + ' が違います。部屋・段位を確認してください' : '');
      var wasEdit = !!f.id;
      state.ui.form = wasEdit ? null : newForm({ eventId: f.eventId, date: f.date, table: f.table });
      if (state.ui.ocr && state.ui.ocr.used && !wasEdit) { state.ui.ocr.used[state.ui.ocr.current] = true; state.ui.ocr.current = -1; }
      state.ui.openGame = g.id;
      toast(msg, !!g.danPtCheck);
      if (wasEdit) location.hash = '#/games';
      return refresh(false).then(function () { if (!wasEdit) offerInbox(g); });
    }).catch(function () {});
  }

  // ---------- 写真・メモ ----------
  var thumbCache = {};
  function photosOf(gameId) { return (state.data.photos || []).filter(function (p) { return p.gameId === gameId; }); }
  function dayMemosByDate() {
    var m = {};
    (state.data.dayMemos || []).forEach(function (d) { (m[d.date] = m[d.date] || []).push(d); });
    return m;
  }
  function dayMemoHtml(m) {
    return '<div class="day-memo clickable" data-act="day-memo-edit" data-id="' + esc(m.id) + '">📝 ' + (m.eventId ? '<span class="small muted">' + esc(eventName(m.eventId)) + '</span> ' : '') +
      '<span class="memo-text">' + esc(m.text) + '</span></div>';
  }
  function thumbsHtml(photos) {
    return '<div class="thumbs">' + photos.map(function (p) {
      var src = thumbCache[p.id];
      return '<button type="button" class="thumb" data-act="photo-view" data-id="' + esc(p.id) + '" aria-label="写真を開く">' +
        (src ? '<img src="' + src + '" alt="">' : '<img data-thumb="' + esc(p.id) + '" alt="">') + (p.memo ? '<span class="thumb-memo">' + esc(p.memo) + '</span>' : '') + '</button>';
    }).join('') + '</div>';
  }
  /** 画面にある小さい画像のうち、まだ読み込んでいないものをまとめて取る */
  function loadThumbs() {
    var els = document.querySelectorAll('img[data-thumb]');
    if (!els.length) return;
    var ids = [];
    els.forEach(function (el) { var id = el.getAttribute('data-thumb'); if (ids.indexOf(id) < 0) ids.push(id); });
    api.call('getThumbs', { ids: ids }, state.token).then(function (res) {
      ids.forEach(function (id) { thumbCache[id] = res[id] || 'data:image/gif;base64,R0lGODlhAQABAAAAACw='; });
      document.querySelectorAll('img[data-thumb]').forEach(function (el) {
        var id = el.getAttribute('data-thumb');
        if (thumbCache[id]) { el.src = thumbCache[id]; el.removeAttribute('data-thumb'); }
      });
    }).catch(function () {});
  }

  /** 写真を縮小する(本体は長い辺 1600px、一覧用は 200px) */
  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var make = function (max, q) {
          var sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
          var cv = document.createElement('canvas');
          cv.width = Math.round(img.naturalWidth * sc); cv.height = Math.round(img.naturalHeight * sc);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          return cv.toDataURL('image/jpeg', q);
        };
        var big = make(1600, 0.85), thumb = make(200, 0.7);
        URL.revokeObjectURL(url);
        resolve({ image: big.split(',')[1], thumb: thumb, takenAt: new Date(file.lastModified || Date.now()).toISOString().slice(0, 16) });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('画像を開けませんでした')); };
      img.src = url;
    });
  }

  function addPhotos(files, gameId, date) {
    var list = Array.prototype.slice.call(files || [], 0, 10);
    if (!list.length) return;
    busy(true);
    var n = 0;
    var next = function () {
      if (!list.length) {
        busy(false);
        toast(n + '枚の写真を保存しました' + (gameId ? '' : '(未整理)'));
        return refresh(false);
      }
      var file = list.shift();
      return shrinkPhoto(file).then(function (ph) {
        thumbCache.__last = ph.thumb;
        return api.call('uploadPhoto', { image: ph.image, thumb: ph.thumb, gameId: gameId || '', date: date || today(), takenAt: ph.takenAt }, state.token)
          .then(function (rec) { thumbCache[rec.id] = ph.thumb; n++; });
      }).then(next);
    };
    next().catch(function (e) { busy(false); toast(e.message, true); refresh(false).catch(function () {}); });
  }

  function viewPhotos() {
    var inbox = state.data.photos.filter(function (p) { return !p.gameId; }).sort(function (a, b) { return (a.takenAt || a.createdAt) < (b.takenAt || b.createdAt) ? 1 : -1; });
    var html = '<a class="back" href="#/games">‹ 対局一覧</a><div class="card"><div class="card-title">未整理の写真</div>' +
      '<p class="small muted">とりあえず保存した写真です。写真を開いて、どの対局の写真かを選んでください。</p>' +
      '<label class="btn block keep-photo">📷 写真を追加<input type="file" accept="image/*" multiple data-change="photo-add" data-game="" data-date="' + today() + '"></label></div>';
    if (!inbox.length) return html + '<div class="card empty">未整理の写真はありません</div>';
    var byDate = {};
    inbox.forEach(function (p) { (byDate[p.date] = byDate[p.date] || []).push(p); });
    Object.keys(byDate).sort().reverse().forEach(function (d) {
      html += '<div class="section-title">' + esc(d) + '</div><div class="card">' + thumbsHtml(byDate[d]) + '</div>';
    });
    return html;
  }

  function photoViewer(id) {
    var p = state.data.photos.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var games = state.data.games.filter(function (g) { return g.date === p.date || g.id === p.gameId; }).sort(C.cmpGame);
    openModal('<div class="form"><div class="card-title">写真 <span class="small muted">' + esc(p.date) + '</span></div>' +
      '<div class="photo-big" id="photoBig">' + (thumbCache[id] ? '<img src="' + thumbCache[id] + '" alt="写真">' : '') + '<div class="small muted">読み込み中…</div></div>' +
      '<label>写真のメモ<input id="photoMemo" value="' + esc(p.memo) + '" maxlength="200" placeholder="例: ダブリーが狙えた配牌"></label>' +
      '<label>どの対局の写真か<select id="photoGame"><option value="">(未整理)</option>' + games.map(function (g) {
        var me = C.mySeat(g);
        return '<option value="' + esc(g.id) + '"' + (g.id === p.gameId ? ' selected' : '') + '>' + esc(g.date + ' ' + eventName(g.eventId) + (C.gameLabel(g) ? ' ' + C.gameLabel(g) : '') + ' ・ ' + me.rank + '着 ' + C.fmtPt(me.point)) + '</option>';
      }).join('') + '</select></label>' +
      (games.length ? '' : '<p class="small muted">同じ日の対局がまだありません。対局を保存してから付けられます。</p>') +
      '<div class="actions"><button type="button" class="btn danger" data-act="photo-del" data-id="' + esc(id) + '">削除</button>' +
      '<button type="button" class="btn" data-act="close-modal">閉じる</button><button type="button" class="btn primary" data-act="photo-save" data-id="' + esc(id) + '">保存</button></div></div>');
    api.call('getPhoto', { id: id }, state.token).then(function (r) {
      var box = document.getElementById('photoBig');
      if (box) box.innerHTML = '<img src="' + r.dataUrl + '" alt="写真">';
    }).catch(function (e) { var box = document.getElementById('photoBig'); if (box) box.innerHTML = '<div class="warn">⚠ ' + esc(e.message) + '</div>'; });
  }

  /** 対局を保存したあと、同じ日の未整理の写真があれば、この対局に付けるか聞く */
  function offerInbox(g) {
    var inbox = state.data.photos.filter(function (p) { return !p.gameId && p.date === g.date; });
    if (!inbox.length) return;
    state.ui.offerGame = g.id;
    openModal('<div class="form"><div class="card-title">未整理の写真があります</div>' +
      '<p class="small">同じ日(' + esc(g.date) + ')の未整理の写真が ' + inbox.length + ' 枚あります。今保存した対局に付けるものを選んでください。</p>' +
      '<div class="thumbs pick">' + inbox.map(function (p) {
        return '<label class="thumb"><input type="checkbox" class="offer-pick" value="' + esc(p.id) + '" checked>' +
          (thumbCache[p.id] ? '<img src="' + thumbCache[p.id] + '" alt="">' : '<img data-thumb="' + esc(p.id) + '" alt="">') + '</label>';
      }).join('') + '</div>' +
      '<div class="actions"><button type="button" class="btn" data-act="close-modal">付けない</button><button type="button" class="btn primary" data-act="offer-apply">選んだ写真を付ける</button></div></div>');
    loadThumbs();
  }

  /** メモの入力画面(対局のメモ・日のメモ共通)。🎤 で話して入力できる */
  function memoDialog(opts) {
    state.ui.memoDlg = opts;
    openModal('<div class="form"><div class="card-title">' + esc(opts.title) + '</div>' +
      (opts.day ? '<div class="inline"><label class="grow">日付<input type="date" id="dmDate" value="' + esc(opts.date) + '"></label>' +
        '<label class="grow">イベント(任意)<select id="dmEvent"><option value="">指定しない</option>' + state.data.events.map(function (e) {
          return '<option value="' + esc(e.id) + '"' + (opts.eventId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
        }).join('') + '</select></label></div>' : '') +
      '<label>メモ<span class="label-actions"><button type="button" class="linkish" data-act="mic" data-target="memoText">🎤 話して入力</button></span>' +
      '<textarea id="memoText" rows="7" maxlength="2000" placeholder="気になった局、反省点など">' + esc(opts.text || '') + '</textarea></label>' +
      '<div id="micState" class="small muted"></div>' +
      '<div class="actions">' + (opts.onDelete ? '<button type="button" class="btn danger" data-act="memo-del">削除</button>' : '') +
      '<button type="button" class="btn" data-act="close-modal">キャンセル</button><button type="button" class="btn primary" data-act="memo-save">保存</button></div></div>');
  }

  /** 音声で文字を入れる(止めるまで聞き続け、確定した文をメモの最後に足す) */
  function toggleMic(targetId, btn) {
    if (state.ui.listener) { var l = state.ui.listener; state.ui.listener = null; l.stop(); return; }
    if (!window.TableScan.speechSupported()) return toast('この端末では音声入力を使えません(Android の Chrome で使えます)', true);
    var ta = document.getElementById(targetId);
    if (!ta) return;
    var stateEl = document.getElementById('micState');
    var setState = function (t) { if (stateEl) stateEl.textContent = t; if (btn) btn.textContent = t ? '⏹ 止める' : '🎤 話して入力'; };
    setState('🎤 聞き取っています… 話し終わったら「止める」を押してください');
    var listener = window.TableScan.listen({
      continuous: true,
      onText: function (fin, mid) {
        if (fin) {
          var sep = ta.value && !/[\s。、]$/.test(ta.value) ? '。' : '';
          ta.value = (ta.value + sep + fin).slice(0, 2000);
          ta.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (stateEl) stateEl.textContent = mid ? '🎤 ' + mid : '🎤 聞き取っています…';
      },
      onError: function (msg) { toast(msg, true); },
      onEnd: function () { if (state.ui.listener === listener) state.ui.listener = null; setState(''); }
    });
    state.ui.listener = listener;
  }

  // ---------- 局カウンター ----------
  function counterState() { return store.get(KEY + 'counter'); }
  function counterSave(st) { store.set(KEY + 'counter', st); }

  function counterHtml() {
    var st = counterState();
    if (!st) {
      return '<details class="counter-start"><summary class="btn block">🀄 局カウンターを使う(和了率・放銃率などを記録)</summary><div class="ocr-box">' +
        '<div class="small muted">打ちながら、局が終わるたびに結果を押します。半荘を保存すると一緒に記録され、分析の和了率・放銃率などに使われます。</div>' +
        '<div class="small" style="margin-top:8px">自分の最初の席(起家から)</div><div class="seg">' + C.SEAT_LABEL.map(function (w, i) {
          return '<button type="button" data-act="ctr-seat" data-val="' + i + '" class="' + (state.ui.ctrSeat === i ? 'on' : '') + '">' + w + '</button>';
        }).join('') + '</div><div class="seg">' + [['hanchan', '半荘戦'], ['tonpu', '東風戦']].map(function (x) {
          return '<button type="button" data-act="ctr-len" data-val="' + x[0] + '" class="' + ((state.ui.ctrLen || 'hanchan') === x[0] ? 'on' : '') + '">' + x[1] + '</button>';
        }).join('') + '</div><button type="button" class="btn primary block" data-act="ctr-start">はじめる</button></div></details>';
    }
    var c = st.counts, dealer = st.idx % 4, rel = ['自分', '下家', '対面', '上家'][(dealer - st.mySeat + 4) % 4];
    var done = C.counterDone(st);
    return '<div class="ocr-box counter"><div class="ocr-title">🀄 ' + esc(C.kyokuLabel(st)) + ' <span class="small muted">親: ' + rel + '</span>' +
      '<button type="button" class="linkish right-link" data-act="ctr-stop">やめる</button></div>' +
      (done ? '<div class="small warn-text">' + (st.length === 'tonpu' ? '東風戦' : '半荘戦') + 'の最後の局まで進みました。続く場合はそのまま押せます。点数を入れて保存すると記録されます。</div>' : '') +
      '<div class="ctr-toggles"><button type="button" class="ctr-tg' + (st.riichi ? ' on' : '') + '" data-act="ctr-toggle" data-val="riichi">立直した</button>' +
      '<button type="button" class="ctr-tg' + (st.furo ? ' on' : '') + '" data-act="ctr-toggle" data-val="furo">副露した</button></div>' +
      '<div class="ctr-btns"><button type="button" class="ctr-b win" data-act="ctr-res" data-val="tsumo">ツモ和了</button>' +
      '<button type="button" class="ctr-b win" data-act="ctr-res" data-val="ron">ロン和了</button>' +
      '<button type="button" class="ctr-b deal" data-act="ctr-res" data-val="houju">放銃</button>' +
      '<button type="button" class="ctr-b" data-act="ctr-res" data-val="other">他家の和了</button>' +
      '<button type="button" class="ctr-b" data-act="ctr-res" data-val="ryukyoku">流局</button>' +
      '<button type="button" class="ctr-b undo" data-act="ctr-undo"' + ((state.ui.counterUndo || []).length ? '' : ' disabled') + '>1つ戻す</button></div>' +
      '<div class="small muted">' + c.kyoku + '局 ・ 和了 ' + c.agari + '(ツモ ' + c.tsumo + ') ・ 放銃 ' + c.houju + ' ・ 立直 ' + c.riichi + ' ・ 副露 ' + c.furo +
      (c.maxRenchan ? ' ・ 最大連荘 ' + c.maxRenchan : '') + '</div></div>';
  }

  /** 局の結果を押したとき。必要なら「親は聴牌？」などを聞いてから進める */
  function counterResult(type) {
    var st = counterState();
    if (!st) return;
    var iAmDealer = st.idx % 4 === st.mySeat;
    var go = function (r) {
      state.ui.counterUndo = (state.ui.counterUndo || []).concat([st]).slice(-30);
      counterSave(C.counterStep(st, r));
      closeModal();
      rerenderInput();
    };
    state.ui.ctrGo = go;
    state.ui.ctrType = type;
    if (type === 'tsumo' || type === 'ron') {
      openModal('<div class="form"><div class="card-title">' + (type === 'tsumo' ? 'ツモ和了' : 'ロン和了') + ' の点数(任意)</div>' +
        '<p class="small muted">平均和了の計算に使います。分からなければ「点数なしで記録」。</p>' +
        '<input id="ctrPts" inputmode="numeric" placeholder="例: 3900" autocomplete="off">' +
        '<div class="ctr-quick">' + [1000, 2000, 2600, 3900, 5200, 7700, 8000, 12000].map(function (v) {
          return '<button type="button" class="btn small-btn" data-act="ctr-pts" data-val="' + v + '">' + v + '</button>';
        }).join('') + '</div><div class="actions"><button type="button" class="btn" data-act="ctr-nopts">点数なしで記録</button>' +
        '<button type="button" class="btn primary" data-act="ctr-ptsok">記録</button></div></div>');
      return;
    }
    if ((type === 'houju' || type === 'other') && !iAmDealer) return ask2('和了したのは親ですか？', { dealerWon: true }, { dealerWon: false });
    if (type === 'ryukyoku') return ask2(iAmDealer ? '自分(親)は聴牌でしたか？' : '親は聴牌でしたか？', { dealerTenpai: true }, { dealerTenpai: false });
    go({ type: type });

    function ask2(q, yes, no) {
      state.ui.ctrYes = Object.assign({ type: type }, yes);
      state.ui.ctrNo = Object.assign({ type: type }, no);
      openModal('<div class="form"><div class="card-title">' + esc(q) + '</div><div class="actions">' +
        '<button type="button" class="btn" data-act="ctr-no">いいえ</button><button type="button" class="btn primary" data-act="ctr-yes">はい</button></div></div>');
    }
  }

  // ---------- じゃんたまから届いた結果(PC の送信ツール) ----------
  /** 取り込んだ結果の中の自分(「自家」の印を優先し、なければニックネームで探す) */
  function importMe(players) {
    return players.filter(function (p) { return p.isMe; })[0] || players.filter(function (p) { return C.isMyName(p.name, nicknames()); })[0] || null;
  }
  function importsHtml() {
    var list = (state.data.imports || []).slice().sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
    if (!list.length) return '';
    return '<div class="ocr-box imports"><div class="ocr-title">🖥 じゃんたまから届いた結果 ' + list.length + '件</div>' + list.map(function (im) {
      var res = im.result || {}, players = res.players || [];
      var me = importMe(players);
      var chk = res.check;
      var d = new Date(im.createdAt);
      var when = isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      return '<div class="import-row"><div class="grow"><div class="name">' + esc(when) + ' ' + esc([res.matchType, res.room, res.mode].filter(Boolean).join(' ')) + '</div>' +
        '<div class="small ' + (im.error ? 'minus' : 'muted') + '">' + (im.error ? esc(im.error) : me ? me.rank + '着 ' + C.fmtScore(me.score) + '点' + (me.rankPoint != null ? '(段位pt ' + (me.rankPoint > 0 ? '+' : '') + me.rankPoint + ')' : '')
          : '自分が見つかりません(ニックネームに雀魂の名前を登録してください)') + '</div>' +
        (chk && !im.error ? (chk.ok ? '<div class="small plus">✓ 点数の確認OK(精算pt・合計)' + (res.retried ? '(読み直し済み)' : '') + '</div>'
          : '<div class="small minus">⚠ 要確認: ' + esc(chk.problems.join(' / ')) + '</div>') : '') + '</div>' +
        '<button type="button" class="btn small-btn" data-act="imp-view" data-id="' + esc(im.id) + '">画像</button>' +
        (players.length === 4 ? '<button type="button" class="btn small-btn primary" data-act="imp-apply" data-id="' + esc(im.id) + '">入力欄へ</button>' : '') +
        '<button type="button" class="btn small-btn" data-act="imp-del" data-id="' + esc(im.id) + '" aria-label="削除">✕</button></div>';
    }).join('') + '</div>';
  }

  /** 取り込み先のイベント(ネットの種類)。なければ作るか聞く */
  function onlineEventId() {
    var last = store.get(KEY + 'jantamaEvent');
    var evs = state.data.events.filter(function (e) { return e.kind === 'online'; });
    if (evs.some(function (e) { return e.id === last; })) return last;
    return evs.length ? evs[0].id : '';
  }

  function applyImport(id) {
    var im = (state.data.imports || []).filter(function (x) { return x.id === id; })[0];
    if (!im || !im.result) return;
    var evId = onlineEventId();
    if (!evId) {
      ask('じゃんたま用のイベント(種類: ネット)がありません。「じゃんたま 段位戦」を作りますか？(雀魂の段位pt で計算します)', function () {
        call('saveEvent', { event: { name: 'じゃんたま 段位戦', kind: 'online', rules: C.JT_RULES } }).then(function () { return refresh(false); })
          .then(function () { applyImport(id); }).catch(function () {});
      }, '作る');
      return;
    }
    var players = im.result.players.slice().sort(function (a, b) { return a.rank - b.rank; });
    var f = state.ui.form;
    var d = new Date(im.createdAt);
    f.eventId = evId;
    f.date = isNaN(d) ? today() : ymd(d);
    f.table = ''; f.round = '';
    f.mode = 'score';
    // 席は分からないので順位の順に入れる。相手は登録しない(X)
    var me = importMe(players);
    f.seats = players.map(function (p) {
      return { who: p === me ? ME : '', newName: '', readName: '', score: p.score == null ? '' : String(p.score), point: '' };
    });
    // 読み取りの確認で合わなかったところは、入力欄の下に警告として出す
    f.importCheck = im.result.check && !im.result.check.ok ? im.result.check.problems : null;
    var jt = lastJt();
    var tc = f.touched || {};
    var notes = [];
    // 自分で選び直した項目(touched)はそのまま。選んでいない項目は画像の値、なければ前回の値
    var keep = function (name, fromImage, fallback) {
      if (tc[name] && f[name]) {
        if (fromImage && fromImage !== f[name]) notes.push('画像では「' + fromImage + '」ですが、選んだ「' + f[name] + '」のままにしました');
        return f[name];
      }
      return fromImage || fallback;
    };
    f.matchType = keep('matchType', C.JT_MATCHES.indexOf(im.result.matchType) >= 0 ? im.result.matchType : '', im.result.room ? '段位戦' : jt.matchType || '段位戦');
    f.room = keep('room', C.JT_ROOMS.indexOf(im.result.room) >= 0 ? im.result.room : '', jt.room || '');
    var len = String(im.result.mode || '').replace('戦', '');
    f.gameLength = keep('gameLength', C.JT_LENGTHS.indexOf(len) >= 0 ? len : '', jt.gameLength || '半荘');
    f.dan = keep('dan', '', f.dan || jt.dan || '');
    var last = players.filter(function (p) { return p.rank === 4; })[0];
    // 4位が相手なら、画像の段位pt をそのまま使う(相手の段位は分からないので)
    f.oppLastPt = last && last !== me && last.rankPoint != null ? last.rankPoint : '';
    f.importNotes = notes.length ? notes : null;
    f.readDanPt = me && me.rankPoint != null ? me.rankPoint : '';
    var ev0 = eventById(evId);
    // 段位pt で計算しないイベントのときは、今までどおりひとことに残す
    f.note = ev0 && C.isJantama(ev0.rules) ? '' : ['雀魂', im.result.room, im.result.mode, me && me.rankPoint != null ? '段位pt ' + (me.rankPoint > 0 ? '+' : '') + me.rankPoint : ''].filter(Boolean).join(' ').slice(0, 100);
    f.importId = id;
    rerenderInput();
    var el = document.querySelector('#gameForm .seat-row');
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    toast(me ? '入力欄に入れました。確認して保存してください' : '自分が見つかりません。自分の行を「自分」にしてください', !me);
  }

  // ---------- PC 連携(設定) ----------
  function linkHtml() {
    var on = state.data.linkEnabled;
    return '<div class="card form"><div class="card-title">PC 連携(じゃんたまの結果を送る)</div>' +
      '<p class="small">PC の「麻雀ログ 送信ツール」で、雀魂の終局画面を麻雀ログに送れます。送った結果は入力画面の「じゃんたまから届いた結果」に入り、確認してから保存します。</p>' +
      '<p class="small muted">送信ツールには「PC 連携キー」を設定します。このキーでできるのは画像を送ることだけで、成績を見ることはできません。キーは発行したときに一度だけ表示されます。</p>' +
      '<p class="small">状態: ' + (on ? '<b>連携キー発行済み</b>' : '未設定') + '</p>' +
      '<div class="actions">' + (on ? '<button type="button" class="btn danger" data-act="link-revoke">キーを無効にする</button>' : '') +
      '<button type="button" class="btn primary" data-act="link-create">' + (on ? 'キーを発行し直す' : 'キーを発行する') + '</button></div></div>' +
      '<div class="card"><div class="card-title small">送信ツールの準備</div><ol class="small plain-list">' +
      '<li>PC の <b>mahjong-log\\pc-tool</b> フォルダの <b>setup.cmd</b> をダブルクリックします。</li>' +
      '<li>聞かれたら、この画面の「接続先」と「PC 連携キー」を貼り付けます。</li>' +
      '<li>画面右下(時計の近く)の麻雀ログのアイコンを右クリック →「雀魂の画面を送る」。</li></ol>' +
      '<p class="small muted">接続先: <span style="overflow-wrap:anywhere">' + esc(cfg.API_URL || '(デモモードでは使えません)') + '</span></p></div>';
  }

  // ---------- 電動卓のスキャン・音声で点数 ----------
  var REL_LABEL = { me: '自分', right: '下家', across: '対面', left: '上家' };
  var scanner = null;

  function curStart() { var ev = eventById(state.ui.form.eventId); return ev ? ev.rules.startScore : 25000; }

  /** 電動卓の画像をサーバーで読み取る。返り値: { raw, note, display } */
  function readAmos(img, img2, dataUrl) {
    return api.call('readScoreImage', { image: img, image2: img2 || undefined, mimeType: 'image/jpeg', format: 'amos', startScore: curStart() }, state.token)
      .then(function (r) {
        if (!r.amos) throw new Error('読み取り結果の形式が正しくありませんでした');
        return { raw: { me: r.amos.me, right: r.amos.right, across: r.amos.across, left: r.amos.left }, note: r.note || '', display: r.amos.display };
      });
  }

  function setScanResult(raw, source, note, photoUrl, display) {
    var prevSeat = state.ui.scan && state.ui.scan.mySeat;
    if (prevSeat == null && counterState()) prevSeat = counterState().mySeat;
    state.ui.scan = { raw: raw, source: source, note: note || '', photoUrl: photoUrl || '', display: display || 'score',
      mySeat: prevSeat == null ? null : prevSeat };
    solveScan();
    rerenderInput();
  }
  function solveScan() {
    var sc = state.ui.scan;
    sc.res = C.solveTableScores(sc.raw, curStart());
  }

  function openScan() {
    openModal('<div class="form"><div class="card-title">電動卓をスキャン</div>' +
      '<div id="scanRoot"></div><div id="scanStatus" class="scan-status hint"></div>' +
      '<p class="small muted">CHECK ランプがついた状態で、点数表示に向けてください。照明が映り込むときは、少し角度を付けます。止まると自動で撮影します。</p>' +
      '<div class="actions"><button type="button" class="btn" data-act="scan-close">やめる</button><button type="button" class="btn" data-act="scan-shoot">今すぐ撮る</button></div></div>');
    var tries = 0;
    var st = document.getElementById('scanStatus');
    scanner = window.TableScan.openScanner({
      root: document.getElementById('scanRoot'),
      onStatus: function (msg, kind) { if (st) { st.textContent = msg; st.className = 'scan-status ' + kind; } },
      onCaptured: function (img, img2, dataUrl) {
        readAmos(img, img2).then(function (r) {
          if (!scanner) return;
          tries++;
          var sol = C.solveTableScores(r.raw, curStart());
          var retry = r.display === 'other' ? '「順位」「得点差」ではなく、点数の表示にしてください'
            : (!sol.ok ? (sol.error === 'unreadable' ? '数字の一部が読めませんでした' : sol.error === 'ambiguous' ? '読めない桁がありました' : '4人の合計が合いませんでした') : '');
          if (retry && tries < 3) {
            if (st) { st.textContent = retry + '。もう一度撮ります(' + tries + '/3)'; st.className = 'scan-status warn'; }
            setTimeout(function () { if (scanner) scanner.resume(); }, 1200);
            return;
          }
          closeScan();
          setScanResult(r.raw, 'camera', (retry ? retry + '。数字を確認して直してください。' : '') + (r.note || ''), dataUrl, r.display);
        }).catch(function (e) {
          if (!scanner) return;
          if (st) { st.textContent = e.message; st.className = 'scan-status err'; }
          setTimeout(function () { if (scanner) scanner.resume(); }, 2500);
        });
      }
    });
  }
  function closeScan() { closeModal(); }

  function voiceScore() {
    if (!window.TableScan.speechSupported()) return toast('この端末では音声入力を使えません(Android の Chrome で使えます)', true);
    openModal('<div class="form"><div class="card-title">🎤 音声で点数</div>' +
      '<p>自分 → 下家 → 対面 → 上家 の順に、4人の点数を話してください。</p>' +
      '<p class="small muted">例:「さんまんにせん、にまんはっぴゃく、よんまんはっせんひゃく、マイナスきゅうひゃく」<br>卓の表示どおり「さんびゃくにじゅう、にひゃくはち…」でも入ります。</p>' +
      '<div id="voiceText" class="voice-text">聞き取っています…</div>' +
      '<div class="actions"><button type="button" class="btn" data-act="voice-cancel">やめる</button><button type="button" class="btn primary" data-act="voice-stop">話し終わった</button></div></div>');
    var heard = '';
    state.ui.listener = window.TableScan.listen({
      onText: function (fin, mid) {
        heard += fin;
        var el = document.getElementById('voiceText');
        if (el) el.textContent = (heard + mid) || '聞き取っています…';
      },
      onError: function (msg) { toast(msg, true); },
      onEnd: function () {
        if (!state.ui.listener) return; // 画面を閉じて中止した
        state.ui.listener = null;
        if ($modal.hidden) return;
        closeModal();
        if (!heard) return;
        var raw = C.parseSpokenScores(heard);
        if (!raw) return toast('4人分の点数を聞き取れませんでした:「' + heard + '」', true);
        setScanResult(raw, 'voice', '聞き取った内容:「' + heard + '」');
      }
    });
  }

  function lastRel() {
    var r = store.get(KEY + 'lastRel');
    return r && r.right ? r : null;
  }

  function scanPanelHtml() {
    var sc = state.ui.scan;
    if (!sc) return '';
    if (sc.error && !sc.raw) return '<div class="ocr-box"><div class="warn">⚠ ' + esc(sc.error) + '</div><button type="button" class="btn block" data-act="scan-clear">閉じる</button></div>';
    var res = sc.res || {};
    var vals = res.ok ? res.values : {};
    var cell = function (k) {
      var filled = res.ok && res.filled.indexOf(k) >= 0;
      return '<label class="scan-cell' + (k === 'me' ? ' me' : '') + '"><span class="small muted">' + REL_LABEL[k] + '</span>' +
        '<input class="score' + (filled ? ' filled' : '') + '" data-input="scan-raw" data-k="' + k + '" value="' + esc(sc.raw[k]) + '" inputmode="numeric" aria-label="' + REL_LABEL[k] + '(100点単位)">' +
        '<span class="small">' + (vals[k] != null ? C.fmtScore(vals[k]) + '点' : '') + '</span></label>';
    };
    var html = '<div class="ocr-box scan-result"><div class="ocr-title">' + ({ camera: '電動卓のスキャン結果', photo: '電動卓の写真の読み取り結果', voice: '音声の聞き取り結果' }[sc.source] || '結果') +
      '<button type="button" class="linkish right-link" data-act="scan-clear">閉じる</button></div>' +
      '<div class="scan-grid"><div></div>' + cell('across') + '<div></div>' + cell('left') + '<div class="scan-center small muted">100点単位<br>(0320=32,000)</div>' + cell('right') +
      '<div></div>' + cell('me') + '<div></div></div>';
    if (res.ok) {
      html += (res.filled.length ? '<div class="small warn-text">黄色の欄は、読めなかった桁を合計から補いました。合っているか確認してください。</div>' : '') +
        '<div class="sum ok">合計 ' + C.fmtScore(C.REL.reduce(function (a, r) { return a + vals[r]; }, 0)) + ' ＋ 供託 ' + C.fmtScore(res.kyotaku * 1000) + ' ✓</div>';
      if (res.kyotaku) html += '<div class="small muted">供託 ' + res.kyotaku + '本(' + C.fmtScore(res.kyotaku * 1000) + '点)はトップに加えます。</div>';
    } else {
      html += '<div class="warn">⚠ ' + ({ unreadable: '読めない数字があります。', ambiguous: '読めない桁が、合計からは1つに決まりません。', sum: '4人の合計が合いません(供託を引いても ' + C.fmtScore(curStart() * 4) + ' 点になりません)。' }[res.error] || '') +
        '数字を直すか、撮り直してください。</div>';
    }
    if (sc.display === 'other') html += '<div class="warn">⚠ 「順位」「得点差」の表示かもしれません。点数の表示で撮り直してください。</div>';
    html += '<div class="small muted" style="margin-top:8px">自分の席(東南西北)</div><div class="seg">' + C.SEAT_LABEL.map(function (w, i) {
      return '<button type="button" data-act="scan-seat" data-val="' + i + '" class="' + (sc.mySeat === i ? 'on' : '') + '">' + w + '</button>';
    }).join('') + '</div>';
    if (sc.mySeat != null) {
      var m = C.seatOfRel(sc.mySeat);
      html += '<div class="small muted">→ 下家 ' + C.SEAT_LABEL[m.right] + '・対面 ' + C.SEAT_LABEL[m.across] + '・上家 ' + C.SEAT_LABEL[m.left] + '</div>';
    }
    var lr = lastRel();
    if (lr) {
      html += '<label class="check inline-check" style="margin-top:6px"><input type="checkbox" data-change="scan-uselast"' + (sc.useLast ? ' checked' : '') + '> 相手を前回と同じ並びにする(下家 ' +
        esc(whoText(lr.right)) + '・対面 ' + esc(whoText(lr.across)) + '・上家 ' + esc(whoText(lr.left)) + ')</label>';
    }
    if (sc.note) html += '<div class="small muted">メモ: ' + esc(sc.note) + '</div>';
    if (sc.photoUrl) html += '<details><summary class="small muted">読み取った画像</summary><img class="ocr-photo" src="' + sc.photoUrl + '" alt="読み取った画像"></details>';
    html += '<div class="actions">' + (sc.source === 'camera' ? '<button type="button" class="btn" data-act="scan-open">撮り直す</button>' : '') +
      '<button type="button" class="btn primary" data-act="scan-apply">入力欄に入れる</button></div></div>';
    return html;
  }

  function applyScan() {
    var sc = state.ui.scan, f = state.ui.form;
    if (!sc || !sc.res || !sc.res.ok) return toast('数字を確認してください', true);
    if (sc.mySeat == null) return toast('自分の席(東南西北)を選んでください', true);
    var m = C.seatOfRel(sc.mySeat);
    var vals = sc.res.values;
    var scores = [0, 0, 0, 0];
    C.REL.forEach(function (r) { scores[m[r]] = vals[r]; });
    if (sc.res.kyotaku) {
      // 供託はトップ(同点なら起家に近い方)に加える
      var top = [0, 1, 2, 3].sort(function (a, b) { return (scores[b] - scores[a]) || (a - b); })[0];
      scores[top] += sc.res.kyotaku * 1000;
    }
    var lr = sc.useLast ? lastRel() : null;
    f.mode = 'score';
    f.seats = [0, 1, 2, 3].map(function (i) { return { who: '', newName: '', readName: '', score: String(scores[i]), point: '' }; });
    f.seats[m.me].who = ME;
    if (lr) ['right', 'across', 'left'].forEach(function (r) {
      var w = lr[r];
      if (w && !C.isX(w) && oppById(w)) f.seats[m[r]].who = w; // 不明(X)は引き継がない
    });
    f.relSeats = { right: m.right, across: m.across, left: m.left };
    if (sc.res.kyotaku) f.note = ((f.note ? f.note + ' ' : '') + '供託' + sc.res.kyotaku + '本').slice(0, 100);
    sc.applied = true;
    rerenderInput();
    var el = document.querySelector('#gameForm .seat-row');
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    toast('入力欄に入れました。相手を選んで保存してください');
  }

  // ---------- 不明の相手(X)の付け替え ----------
  function viewUnknown() {
    var games = filteredGames(false).filter(function (g) { return g.seats.some(function (s) { return C.isX(s.who); }); })
      .sort(C.cmpGame).reverse();
    var sel = state.ui.unkSel || (state.ui.unkSel = {});
    var html = '<a class="back" href="#/opponents">‹ 相手一覧</a>' + filterBar() +
      '<p class="small muted">名前が分からなかった相手(X001〜X003)です。分かった人にチェックを付けて、下で相手を選んで付け替えます。同じ日・同じ卓で続けて打った人は「X001 をまとめて選ぶ」などが便利です(X の番号は対局ごとに席順で付くので、同じ人か確認してください)。</p>';
    if (!games.length) return html + '<div class="card empty">不明の相手はいません</div>';
    var groups = [], gm = {};
    games.forEach(function (g) {
      var key = g.date + '|' + g.eventId + '|' + g.table;
      if (!gm[key]) { gm[key] = { key: key, date: g.date, eventId: g.eventId, table: g.table, items: [] }; groups.push(gm[key]); }
      g.seats.forEach(function (s) { if (C.isX(s.who)) gm[key].items.push({ g: g, s: s }); });
    });
    html += groups.map(function (gr) {
      return '<div class="section-title">' + esc(gr.date) + ' ' + esc(eventName(gr.eventId)) + (gr.table ? ' ' + esc(gr.table) + (/^[A-Za-z0-9]{1,3}$/.test(gr.table) ? '卓' : '') : '') +
        '<div class="unk-btns">' + ['X001', 'X002', 'X003'].filter(function (x) { return gr.items.some(function (it) { return it.s.who === x; }); }).map(function (x) {
          return '<button type="button" class="linkish" data-act="unk-group" data-key="' + esc(gr.key) + '" data-x="' + x + '">' + x + ' をまとめて選ぶ</button>';
        }).join('') + '</div></div><div class="card list">' +
        gr.items.map(function (it) {
          var k = it.g.id + ':' + it.s.seat, me = C.mySeat(it.g);
          return '<label class="row unk-row"><input type="checkbox" data-change="unk-sel" data-key="' + esc(k) + '"' + (sel[k] ? ' checked' : '') + '>' +
            '<div class="grow"><div class="name">' + whoHtml(it.s.who) + ' <span class="small muted">' + C.SEAT_LABEL[it.s.seat] + '家' + (C.gameLabel(it.g) ? ' ・ ' + esc(C.gameLabel(it.g)) : '') + '</span></div>' +
            '<div class="small muted">' + it.s.rank + '着 ' + (it.g.mode === 'point' ? C.fmtPt(it.s.point) : C.fmtScore(it.s.score) + '点') + ' ・ 自分は' + me.rank + '着' + (isLeague(it.g) ? ' ' + LEAGUE_TAG : '') + '</div></div></label>';
        }).join('') + '</div>';
    }).join('');
    var n = Object.keys(sel).filter(function (k) { return sel[k]; }).length;
    html += '<div class="card form assign-bar"><div class="card-title small">選んだ ' + n + ' 席を付け替える</div>' + assignTargetHtml() +
      '<div class="actions"><button type="button" class="btn" data-act="unk-clear">選択を外す</button><button type="button" class="btn primary" data-act="unk-assign">付け替える</button></div></div>';
    return html;
  }

  function assignTargetHtml() {
    var opps = state.data.opponents.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    return '<select id="assignTo"><option value="">相手を選ぶ…</option><option value="__new">＋ 新しい相手(名前を入力)</option>' +
      opps.map(function (o) { return '<option value="' + esc(o.id) + '">' + esc(o.id + (o.memo ? ' ' + o.memo : '')) + '</option>'; }).join('') + '</select>' +
      '<input id="assignName" maxlength="40" placeholder="新しい相手の名前" hidden>';
  }

  function doAssign(items) {
    var to = document.getElementById('assignTo').value;
    var nm = document.getElementById('assignName').value.trim();
    if (!items.length) return toast('付け替える席を選んでください', true);
    if (!to) return toast('付け替える相手を選んでください', true);
    if (to === '__new' && !nm) return toast('新しい相手の名前を入力してください', true);
    var p = to === '__new' ? { items: items, newName: nm } : { items: items, to: to };
    call('assignUnknown', p).then(function (r) {
      closeModal();
      state.ui.unkSel = {};
      toast(r.count + '席を ' + r.to + ' に付け替えました');
      return refresh(false);
    }).catch(function () {});
  }

  function assignDialog(gameId, seat) {
    var g = state.data.games.filter(function (x) { return x.id === gameId; })[0];
    if (!g) return;
    state.ui.assignItems = [{ gameId: gameId, seat: Number(seat) }];
    openModal('<div class="form"><div class="card-title">' + esc(g.seats[seat].who) + ' を付け替える</div>' +
      '<p class="small muted">' + esc(g.date) + ' ' + esc(eventName(g.eventId)) + ' の ' + C.SEAT_LABEL[seat] + '家です。名前が分かった相手を選んでください。</p>' +
      assignTargetHtml() + '<div class="actions"><button type="button" class="btn" data-act="close-modal">キャンセル</button>' +
      '<button type="button" class="btn primary" data-act="assign-one">付け替える</button></div></div>');
  }

  // ---------- 結果の写真読み取り ----------
  var SEAT_INDEX = { '東': 0, '南': 1, '西': 2, '北': 3 };

  function readPhoto(file) {
    if (!namesReady()) return;
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      state.ui.photo = { url: url, img: img, crop: { top: 0, bottom: 1 } };
      openCropper();
    };
    img.onerror = function () { toast('画像を開けませんでした。JPEG か PNG の写真を選んでください', true); };
    img.src = url;
  }

  function openCropper() {
    var ph = state.ui.photo;
    if (!ph) return;
    var cr = ph.crop;
    openModal('<div class="form cropper"><div class="card-title">読み取る範囲を選ぶ</div>' +
      '<p class="small muted">自分が出た対局の表だけを枠に入れると、速く正確に読み取れます。枠の上下の線で高さ、枠の中をドラッグで位置を変えられます。</p>' +
      '<div class="crop-wrap" id="cropWrap"><img src="' + ph.url + '" alt="結果の写真" draggable="false">' +
      '<div class="crop-box" id="cropBox"><div class="crop-h top" data-h="top"></div><div class="crop-h bottom" data-h="bottom"></div></div></div>' +
      '<div class="actions"><button type="button" class="btn" data-act="crop-all">全体にする</button>' +
      '<button type="button" class="btn" data-act="close-modal">やめる</button>' +
      '<button type="button" class="btn primary" data-act="ocr-read">この範囲を読み取る</button></div></div>');
    var wrap = document.getElementById('cropWrap'), box = document.getElementById('cropBox');
    var draw = function () { box.style.top = (cr.top * 100) + '%'; box.style.height = ((cr.bottom - cr.top) * 100) + '%'; };
    draw();
    state.ui.drawCrop = draw;
    var drag = null;
    var yOf = function (e) { var rc = wrap.getBoundingClientRect(); return Math.min(Math.max((e.clientY - rc.top) / rc.height, 0), 1); };
    wrap.addEventListener('pointerdown', function (e) {
      var h = e.target.getAttribute && e.target.getAttribute('data-h');
      var y = yOf(e);
      if (h) drag = { mode: h };
      else if (y >= cr.top && y <= cr.bottom) drag = { mode: 'move', offset: y - cr.top, size: cr.bottom - cr.top };
      else {
        var size = cr.bottom - cr.top;
        cr.top = Math.min(Math.max(y - size / 2, 0), 1 - size); cr.bottom = cr.top + size; draw();
        drag = { mode: 'move', offset: size / 2, size: size };
      }
      wrap.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    wrap.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var y = yOf(e), min = 0.05;
      if (drag.mode === 'top') cr.top = Math.min(y, cr.bottom - min);
      else if (drag.mode === 'bottom') cr.bottom = Math.max(y, cr.top + min);
      else { cr.top = Math.min(Math.max(y - drag.offset, 0), 1 - drag.size); cr.bottom = cr.top + drag.size; }
      draw();
    });
    var end = function () { drag = null; };
    wrap.addEventListener('pointerup', end);
    wrap.addEventListener('pointercancel', end);
  }

  /** 写真の一部(または全体)を JPEG にする。幅は最大 maxW */
  function cropToJpeg(img, top, bottom, maxW) {
    var sy = Math.round(top * img.naturalHeight), sh = Math.max(1, Math.round((bottom - top) * img.naturalHeight));
    var scale = Math.min(1, maxW / img.naturalWidth, maxW * 1.4 / sh);
    var cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * scale); cv.height = Math.round(sh * scale);
    cv.getContext('2d').drawImage(img, 0, sy, img.naturalWidth, sh, 0, 0, cv.width, cv.height);
    var dataUrl = cv.toDataURL('image/jpeg', 0.88);
    return { base64: dataUrl.split(',')[1], dataUrl: dataUrl };
  }

  function ocrRead() {
    var ph = state.ui.photo;
    if (!ph) return;
    var pic = cropToJpeg(ph.img, ph.crop.top, ph.crop.bottom, 1600);
    closeModal();
    var ev = eventById(state.ui.form.eventId);
    state.ui.ocr = { waiting: true };
    var box = document.getElementById('ocrResult');
    if (box) box.innerHTML = ocrHtml();
    if (state.ui.ocrFormat === 'amos') {
      state.ui.ocr = null;
      readAmos(pic.base64, null, pic.dataUrl, 'photo').then(function (res) {
        setScanResult(res.raw, 'photo', res.note, pic.dataUrl, res.display);
      }).catch(function (e) { state.ui.scan = { error: e.message, source: 'photo' }; rerenderInput(); });
      return;
    }
    api.call('readScoreImage', { image: pic.base64, mimeType: 'image/jpeg', format: state.ui.ocrFormat || 'other',
      startScore: ev ? ev.rules.startScore : 25000 }, state.token).then(function (r) {
      var games = (r.games || []).filter(function (g) { return g.players && g.players.length === 4; });
      if (!games.length) throw new Error('4人分の結果を読み取れませんでした。範囲を選び直すか、明るい場所で真上から撮り直してください');
      state.ui.ocr = { games: games.map(analyzeOcrGame), note: r.note || '', photoUrl: pic.dataUrl, used: {}, current: -1 };
      // 自分がいる最初の対局を入力欄に入れる(ほかの対局は、保存したあとにボタンで入れられる)
      var mine = state.ui.ocr.games.filter(function (g) { return g.meIdx >= 0; });
      if (mine.length) applyOcr(state.ui.ocr.games.indexOf(mine[0]));
      else rerenderInput();
    }).catch(function (e) {
      var msg = /Failed to fetch|NetworkError|Load failed/i.test(e.message)
        ? 'サーバーから応答がありませんでした(読み取りの時間切れか通信の切断)。範囲を狭めて、もう一度お試しください' : e.message;
      state.ui.ocr = { error: msg };
      rerenderInput();
    });
  }

  /** 読み取った1対局について、自分・相手の判定と、席・点数の並べ替えをする */
  function analyzeOcrGame(g) {
    var cands = state.data.opponents.map(function (o) { return { id: o.id, names: [o.name].concat(o.aliases || []) }; });
    var players = g.players.map(function (p) {
      var mine = C.isMyName(p.name, nicknames());
      var m = mine ? null : C.matchName(p.name, cands);
      return { name: p.name, seat: p.seat, score: p.score, point: p.point, mine: mine, match: m };
    });
    // 自分: 完全一致を優先し、なければ近い名前(1人だけのとき)
    var exact = players.filter(function (p) { return p.mine === 'exact'; });
    var near = players.filter(function (p) { return p.mine === 'near'; });
    var me = exact.length === 1 ? exact[0] : (!exact.length && near.length === 1 ? near[0] : null);
    players.forEach(function (p) { if (p !== me && p.mine) p.mine = ''; });
    // 席: 東南西北が1人ずつ読めていればその順、そうでなければ写っている順
    var seatsOk = players.every(function (p) { return p.seat in SEAT_INDEX; }) &&
      players.map(function (p) { return SEAT_INDEX[p.seat]; }).sort().join() === '0,1,2,3';
    var bySeat = [];
    players.forEach(function (p, i) { bySeat[seatsOk ? SEAT_INDEX[p.seat] : i] = p; });
    return { date: g.date, table: g.table, round: g.round, players: bySeat, seatsOk: seatsOk, meIdx: me ? bySeat.indexOf(me) : -1, meNear: !!(me && me.mine === 'near') };
  }

  function ocrDate(d) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
    var m = String(d || '').match(/^(\d{1,2})-(\d{1,2})$/);
    if (!m) return '';
    var now = new Date(), y = now.getFullYear();
    var s = y + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
    if (s > ymd(new Date(now.getTime() + 31 * 86400000))) s = (y - 1) + s.slice(4); // 年をまたいだ記録
    return s;
  }

  function applyOcr(idx) {
    var o = state.ui.ocr, g = o.games[idx];
    var f = state.ui.form, ev = eventById(f.eventId);
    o.current = idx;
    var scores = g.players.map(function (p) { return p.score; });
    var points = g.players.map(function (p) { return p.point; });
    var allScores = scores.every(function (x) { return x !== null && x !== undefined; });
    var allPoints = points.every(function (x) { return x !== null && x !== undefined; });
    f.mode = allScores || !allPoints ? 'score' : 'point';
    var conv = C.sheetScores(scores.map(function (x) { return x == null ? '' : x; }), ev ? ev.rules.startScore : 25000);
    f.seats = g.players.map(function (p, i) {
      var s = { who: '', newName: '', readName: '', score: f.mode === 'score' ? String(conv[i]) : '', point: f.mode === 'point' ? String(p.point) : '' };
      if (i === g.meIdx) s.who = ME;
      else if (p.match) { s.who = p.match.item.id; s.readName = p.match.exact ? '' : p.name; }
      else if (C.normName(p.name)) s.newName = p.name;
      return s;
    });
    var d = ocrDate(g.date);
    if (d) f.date = d;
    if (g.table) f.table = g.table;
    if (g.round) f.round = String(g.round);
    f.source = '';
    rerenderInput();
    var el = document.getElementById('gameForm');
    if (el) el.querySelector('.seat-row').scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function ocrHtml() {
    var o = state.ui.ocr;
    if (!o) return '';
    if (o.waiting) return '<div class="ocr-wait"><div class="spinner small"></div>読み取り中…(10〜40秒ほどかかります)</div>';
    if (o.error) return '<div class="ocr-box"><div class="warn">⚠ ' + esc(o.error) + '</div>' +
      (state.ui.photo ? '<button type="button" class="btn block" data-act="ocr-recrop">範囲を選び直して読み取る</button>' : '') + '</div>';
    var html = '<div class="ocr-box"><div class="ocr-title">読み取り結果(' + o.games.length + '対局)<button type="button" class="linkish right-link" data-act="close-ocr">閉じる</button></div>';
    o.games.forEach(function (g, gi) {
      var label = [g.table ? g.table + (/^[A-Za-z0-9]{1,3}$/.test(g.table) ? '卓' : '') : '', g.round ? '第' + g.round + '試合' : '', g.date || ''].filter(Boolean).join(' ・ ') || '対局 ' + (gi + 1);
      html += '<div class="ocr-game' + (gi === o.current ? ' on' : '') + '"><div class="ocr-ghead"><b>' + esc(label) + '</b>' +
        (o.used[gi] ? ' <span class="tag">保存済み</span>' : '') + (g.meIdx < 0 ? ' <span class="tag off">自分が見つかりません</span>' : '') + '</div>' +
        '<table class="gt ocr">' + g.players.map(function (p, i) {
          var res = i === g.meIdx ? '<span class="who-me">自分</span>' + (g.meNear ? ' <span class="tag off">要確認</span>' : '')
            : p.match ? whoHtml(p.match.item.id) + (p.match.exact ? '' : ' <span class="tag off">要確認</span>')
              : (C.normName(p.name) ? '<span class="tag">新しい相手</span>' : '<span class="muted">(名前なし)</span>');
          return '<tr class="' + (i === g.meIdx ? 'mine' : '') + '"><td class="small muted">' + (g.seatsOk ? C.SEAT_LABEL[i] : (i + 1)) + '</td>' +
            '<td>' + esc(p.name || '-') + '</td><td>→ ' + res + '</td>' +
            '<td class="num">' + (p.score != null ? esc(p.score) : '') + (p.point != null ? '<div class="small pt ' + ptClass(p.point) + '">' + C.fmtPt(p.point) + '</div>' : '') + '</td></tr>';
        }).join('') + '</table>' +
        (gi === o.current ? '<div class="small muted">この対局を下の入力欄に入れました。確認して保存してください。</div>'
          : '<button type="button" class="btn block" data-act="ocr-apply" data-i="' + gi + '">この対局を入力欄に入れる</button>') + '</div>';
    });
    if (o.games.some(function (g) { return !g.seatsOk; })) html += '<div class="small muted">席(東南西北)が読み取れなかった対局は、写っている順に東から入れています。必要なら直してください。</div>';
    if (o.games.every(function (g) { return g.meIdx < 0; })) html += '<div class="warn">⚠ 登録したニックネーム(' + esc(nicknames().join('、') || '未設定') + ')の人が見つかりませんでした。入力欄で自分の席を「自分」にしてください。用紙での表記を、設定のニックネームに追加しておくと次から自動で見つかります。</div>';
    if (o.note) html += '<div class="small muted">メモ: ' + esc(o.note) + '</div>';
    html += '<details><summary class="small muted">読み取った写真</summary><img class="ocr-photo" src="' + o.photoUrl + '" alt="読み取った範囲"></details>' +
      '<button type="button" class="btn block" data-act="ocr-recrop">範囲を選び直して読み取る</button></div>';
    return html;
  }

  function rerenderInput() {
    if (route().name !== 'input') return;
    var y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  // ---------- 対戦相手 ----------
  function viewOpponents() {
    var games = filteredGames(false);
    var st = C.opponentStats(games);
    var byId = {};
    st.forEach(function (x) { byId[x.id] = x; });
    var sort = state.ui.oppSort || 'games';
    var list = state.data.opponents.map(function (o) { return { o: o, s: byId[o.id] }; });
    if (!state.ui.oppShowAll) list = list.filter(function (x) { return x.s; });
    var keyf = {
      games: function (x) { return x.s ? x.s.games : 0; }, pt: function (x) { return x.s ? x.s.myPt : -1e9; },
      win: function (x) { return x.s ? x.s.wins - x.s.losses : -1e9; }, id: function (x) { return -Number(x.o.id.replace(/\D/g, '')); }
    }[sort] || function () { return 0; };
    list.sort(function (a, b) { return keyf(b) - keyf(a) || (a.o.id < b.o.id ? -1 : 1); });
    var xCount = 0;
    games.forEach(function (g) { g.seats.forEach(function (s) { if (C.isX(s.who)) xCount++; }); });
    var html = filterBar() + (xCount ? '<a class="card row unknown-link" href="#/unknown"><div class="grow"><div class="name">不明の相手 ' + xCount + '席</div>' +
      '<div class="small muted">名前が分かったら、P の ID に付け替えられます</div></div><span class="chev">›</span></a>' : '') +
      '<div class="filters"><select data-change="opp-sort" aria-label="並び順">' +
      [['games', '同卓が多い順'], ['pt', '自分の pt が多い順'], ['win', '勝ち越しが多い順'], ['id', 'ID 順']].map(function (o) {
        return '<option value="' + o[0] + '"' + (sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select><label class="check inline-check"><input type="checkbox" data-change="opp-all"' + (state.ui.oppShowAll ? ' checked' : '') + '> 同卓なしも表示</label></div>' +
      '<p class="small muted">「勝ち越し」は、同卓したときに相手より上の順位だった回数 − 下だった回数です。</p><div class="card list">';
    html += list.length ? list.map(function (x) {
      var s = x.s;
      return '<a class="row" href="#/opponents/' + encodeURIComponent(x.o.id) + '"><div class="grow"><div class="name">' + whoHtml(x.o.id) + '</div>' +
        '<div class="small muted">' + (s ? s.games + '回同卓 ・ ' + s.wins + '勝' + s.losses + '敗 ・ 自分の平均順位 ' + s.myAvgRank.toFixed(2) : '同卓なし') + '</div></div>' +
        (s ? '<div class="pt ' + ptClass(s.myPt) + '">' + C.fmtPt(s.myPt) + '</div>' : '') + '<span class="chev">›</span></a>';
    }).join('') : '<div class="empty">この条件で同卓した相手はいません</div>';
    return html + '</div><button class="btn block" data-act="new-opp">＋ 対戦相手を追加</button>';
  }

  function viewOpponent(id) {
    var o = oppById(id);
    if (!o) return '<a class="back" href="#/opponents">‹ 相手一覧</a><div class="card empty">対戦相手が見つかりません</div>';
    var games = filteredGames(false).filter(function (g) { return g.seats.some(function (s) { return s.who === id; }); });
    var mine = C.myStats(games);
    var os = C.opponentStats(games).filter(function (x) { return x.id === id; })[0];
    var html = '<a class="back" href="#/opponents">‹ 相手一覧</a>' +
      '<div class="profile"><div class="avatar">' + esc(id.replace(/^P0*/, '') || id) + '</div><div class="grow"><div class="name">' + whoHtml(id) + '</div>' +
      '<div class="small muted">' + (os ? os.games + '回同卓 ・ ' + os.wins + '勝' + os.losses + '敗(順位の上下)' : 'この条件では同卓なし') + '</div></div>' +
      '<button class="btn" data-act="edit-opp" data-id="' + esc(id) + '">編集</button></div>' + filterBar();
    if (!games.length) return html;
    html += '<div class="section-title">同卓したときの自分の成績</div>' + statsGrid(mine) + rankBar(mine) +
      '<div class="stats-grid">' + stat('相手の平均順位', os.oppAvgRank.toFixed(2)) + stat('相手の合計pt', C.fmtPt(os.oppPt), ptClass(os.oppPt)) + stat('上下の差', (os.wins - os.losses > 0 ? '+' : '') + (os.wins - os.losses)) + '</div>' +
      '<div class="section-title">対局</div><div class="card list">' + mine.history.map(function (h) {
        var g = h.game, open = state.ui.openGame === g.id, me = h.seat, op = g.seats.filter(function (s) { return s.who === id; })[0];
        return '<div class="row clickable" data-act="toggle-game" data-id="' + esc(g.id) + '"><div class="rank-badge r' + me.rank + '">' + me.rank + '</div>' +
          '<div class="grow"><div class="name">' + esc(g.date) + ' ' + esc(eventName(g.eventId)) + '</div><div class="small muted">相手は ' + op.rank + '着(' + C.fmtPt(op.point) + ')</div></div>' +
          '<div class="pt ' + ptClass(me.point) + '">' + C.fmtPt(me.point) + '</div></div>' + (open ? '<div class="game-detail">' + gameTable(g, id) + '</div>' : '');
      }).join('') + '</div>';
    return html;
  }

  function opponentForm(o) {
    var isNew = !o;
    o = o || { id: '', name: '', aliases: [], memo: '' };
    var others = state.data.opponents.filter(function (x) { return x.id !== o.id; });
    openModal('<form id="oppForm" class="form"><div class="card-title">' + (isNew ? '対戦相手の追加' : esc(o.id) + ' の編集') + '</div>' +
      '<p class="small muted">名前と別名は、写真の読み取りで同じ人かどうかを判定するために使います。画面では ID とメモで表示します。</p>' +
      '<label>名前<input name="name" value="' + esc(o.name) + '" maxlength="40" required></label>' +
      '<label>別名(用紙での表記ゆれ。1行に1つ)<textarea name="aliases" rows="3">' + esc((o.aliases || []).join('\n')) + '</textarea></label>' +
      '<label>メモ(一覧で ID の横に表示。例: 金曜の常連)<input name="memo" value="' + esc(o.memo) + '" maxlength="40"></label>' +
      '<div class="actions">' + (isNew ? '' : '<button type="button" class="btn danger" data-act="del-opp" data-id="' + esc(o.id) + '">削除</button>') +
      '<button type="button" class="btn" data-act="close-modal">キャンセル</button><button class="btn primary" type="submit">保存</button></div>' +
      (isNew || !others.length ? '' : '<div class="merge-box"><div class="card-title small">同じ人の別の ID とまとめる</div>' +
        '<p class="small muted">' + esc(o.id) + ' の対局と名前を、選んだ ID に移して ' + esc(o.id) + ' を消します。</p>' +
        '<div class="inline"><select name="into">' + others.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.id + (x.memo ? ' ' + x.memo : '')) + '</option>'; }).join('') +
        '</select><button type="button" class="btn" data-act="merge-opp" data-id="' + esc(o.id) + '">統合</button></div></div>') +
      '</form>');
    document.getElementById('oppForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var t = e.target;
      call('saveOpponent', { opponent: { id: o.id || undefined, name: t.name.value, aliases: t.aliases.value, memo: t.memo.value } }).then(function (saved) {
        closeModal(); toast(saved.id + ' を保存しました');
        if (isNew) location.hash = '#/opponents/' + encodeURIComponent(saved.id);
        return refresh(false);
      }).catch(function () {});
    });
  }

  // ---------- 設定 ----------
  function viewSettings(tab) {
    var tabs = [['basic', '基本'], ['events', 'イベント'], ['import', '対抗戦'], ['link', 'PC連携'], ['account', 'アカウント']];
    var html = '<div class="seg">' + tabs.map(function (t) {
      return '<a href="#/settings/' + t[0] + '" class="' + (tab === t[0] ? 'on' : '') + '">' + t[1] + '</a>';
    }).join('') + '</div>';
    var s = state.data.settings;
    if (tab === 'events') {
      var counts = {};
      state.data.games.forEach(function (g) { counts[g.eventId] = (counts[g.eventId] || 0) + 1; });
      html += '<div class="card list">' + state.data.events.map(function (e) {
        return '<div class="row clickable" data-act="edit-event" data-id="' + esc(e.id) + '"><div class="grow"><div class="name">' + esc(e.name) + (isLeague(e) ? ' ' + LEAGUE_TAG : '') + '</div>' +
          '<div class="small muted">' + esc(C.kindLabel(e.kind)) + ' ・ ' + (counts[e.id] || 0) + '戦' + (e.startDate || e.endDate ? ' ・ ' + esc(e.startDate) + '〜' + esc(e.endDate) : '') +
          '<br>' + ruleText(e.rules) + '</div></div><span class="chev">›</span></div>';
      }).join('') + '</div><button class="btn block primary" data-act="new-event">＋ イベントを追加</button>';
    } else if (tab === 'import') {
      var last = s.leagueLastSync;
      html += '<form id="importForm" class="card form"><div class="card-title">チーム対抗戦アプリとの同期</div>' +
        '<p class="small">対抗戦アプリのスプレッドシートから、自分(登録したニックネームと同じ名前のユーザー)が出た対局を読み込みます。シーズンごとにイベントを作り、ルールもシーズンの設定に合わせます。</p>' +
        '<ul class="small plain-list"><li>新しい対局 → 追加</li><li>対抗戦アプリで直された対局 → 上書き</li><li>対抗戦アプリで消された対局 → 削除</li></ul>' +
        '<p class="small muted">同期した対局(' + LEAGUE_TAG + 'の印)は、このアプリでは直せません。対抗戦アプリで直してください。</p>' +
        '<label>対抗戦のスプレッドシートの URL<input name="sheet" value="' + esc(s.leagueSheetId ? 'https://docs.google.com/spreadsheets/d/' + s.leagueSheetId + '/edit' : '') + '" placeholder="https://docs.google.com/spreadsheets/d/…"></label>' +
        '<p class="small muted">このアプリの Apps Script を動かしている Google アカウントで、そのスプレッドシートを開ける必要があります(読み取りだけで、変更はしません)。</p>' +
        '<div class="actions"><button type="button" class="btn" data-act="import-check">件数を確認</button><button class="btn primary" type="submit">今すぐ同期</button></div>' +
        '<div id="importResult"></div></form>' +
        '<div class="card"><div class="card-title">最後の同期</div>' +
        (last ? '<p class="small">' + esc(fmtTime(last.at)) + ' ・ ' + (last.ok ? '成功' : '<span class="minus">失敗</span>') + '</p>' +
          '<p class="small muted">' + (last.ok ? esc(syncSummary(last.info)) : esc(last.info)) + '</p>' : '<p class="small muted">まだ同期していません</p>') +
        '<div class="card-title small">毎晩の自動同期</div>' +
        '<p class="small muted">Apps Script の画面で、関数 <b>setupAutoSync</b> を一度実行すると、毎晩3時台に自動で同期します。やめるときは <b>stopAutoSync</b> を実行します。自動同期の結果も、ここに表示されます。</p></div>';
    } else if (tab === 'link') {
      html += linkHtml();
    } else if (tab === 'account') {
      html += '<form id="pwForm" class="card form"><div class="card-title">パスワードの変更</div>' +
        '<input type="text" name="username" value="owner" autocomplete="username" hidden>' +
        '<label>現在のパスワード<input type="password" name="old" autocomplete="current-password" required></label>' +
        '<label>新しいパスワード(10文字以上)<input type="password" name="nw" autocomplete="new-password" required minlength="10"></label>' +
        '<label>新しいパスワード(確認)<input type="password" name="nw2" autocomplete="new-password" required minlength="10"></label>' +
        '<p class="small muted">変更すると、この端末以外でのログインは自動的にログアウトされます。</p>' +
        '<button class="btn block" type="submit">パスワードを変更</button></form>' +
        '<div class="card"><p class="small muted">接続先サーバー: ' + esc(state.data.serverVersion || '-') + '<br><span style="overflow-wrap:anywhere">' + esc(cfg.API_URL || 'デモモード') + '</span></p>' +
        '<button class="btn danger block" data-act="logout-ask">ログアウト</button></div>';
    } else {
      html += '<form id="basicForm" class="card form"><div class="card-title">基本設定</div>' +
        '<label>アプリ名<input name="appName" value="' + esc(s.appName) + '" maxlength="30" required></label>' +
        '<label>自分のニックネーム(1行に1つ、10個まで)<textarea name="nicknames" rows="4" placeholder="たろう&#10;タロー&#10;taro">' + esc((s.nicknames || []).join('\n')) + '</textarea></label>' +
        '<p class="small muted">写真を読み取るとき、ここにある名前の人を自分として扱います。用紙によって表記が違う場合(ひらがな・漢字・略称など)は、すべて登録してください。ひらがなとカタカナ、全角と半角の違いは同じとみなします。</p>' +
        '<div class="actions"><button class="btn primary" type="submit">保存</button></div></form>' + statsViewForm();
    }
    return html;
  }

  var SECTION_LABELS = [['analysis', '成績(雀魂と同じ15項目)'], ['totals', '合計pt・平均pt・平均点'], ['rankbar', '着順の割合'], ['charts', '推移グラフ'],
    ['compare', 'リアルとネットの比較'], ['events', 'イベント別'], ['months', '月別'], ['recent', '最近の対局']];
  function statsViewForm() {
    var v = statsView();
    var opt = function (list, cur) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (cur === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); };
    return '<form id="statsViewForm" class="card form"><div class="card-title">成績画面の初期表示</div>' +
      '<p class="small muted">アプリを開いたときの成績画面の表示です。成績画面で切り替えた内容は、次に開いたときにここの表示に戻ります。</p>' +
      '<div class="inline"><label class="grow">期間<select name="period">' + opt(PERIODS.filter(function (p) { return p[0] !== 'custom'; }), v.period) + '</select></label>' +
      '<label class="grow">リアル／ネット／段位戦<select name="scope">' + opt(SCOPES, v.scope) + '</select></label></div>' +
      '<label>イベント<select name="eventId"><option value="">すべてのイベント</option>' + opt(state.data.events.map(function (e) { return [e.id, e.name]; }), v.eventId) + '</select></label>' +
      '<div class="inline"><label class="grow">今期の開始日<input type="date" name="termStart" value="' + esc(v.termStart) + '"></label>' +
      '<label class="grow">今期の終了日(任意)<input type="date" name="termEnd" value="' + esc(v.termEnd) + '"></label></div>' +
      '<p class="small muted">「今期」は、ここで決めた期間の成績です(例: 対抗戦のシーズンや、自分で決めた半年など)。</p>' +
      '<div class="small" style="font-weight:700;margin:6px 0">表示する項目</div>' +
      SECTION_LABELS.map(function (x) {
        return '<label class="check inline-check sv-check"><input type="checkbox" name="sec_' + x[0] + '"' + (v.sections[x[0]] !== false ? ' checked' : '') + '> ' + esc(x[1]) + '</label>';
      }).join('') +
      '<div class="actions"><button class="btn primary" type="submit">保存</button></div></form>';
  }

  function eventForm(e) {
    var isNew = !e;
    e = e || { id: '', name: '', kind: 'free', startDate: '', endDate: '', note: '', rules: C.DEFAULT_RULES };
    var r = e.rules;
    var lock = isLeague(e) ? ' disabled' : '';
    openModal('<form id="eventForm" class="form"><div class="card-title">' + (isNew ? 'イベントの追加' : 'イベントの編集') + '</div>' +
      '<label>名前<input name="name" value="' + esc(e.name) + '" maxlength="50" required placeholder="例: 雀荘〇〇、〇〇カップ"></label>' +
      '<label>種類<select name="kind">' + C.EVENT_KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (e.kind === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select></label>' +
      '<div class="inline"><label class="grow">開始日<input type="date" name="startDate" value="' + esc(e.startDate) + '"></label><label class="grow">終了日<input type="date" name="endDate" value="' + esc(e.endDate) + '"></label></div>' +
      '<div class="card-title small">ルール</div>' +
      (lock ? '<p class="small muted">対抗戦アプリと同期するイベントです。ルールは対抗戦アプリのシーズン設定に合わせて自動で変わります。</p>' : '') +
      '<label>計算のしかた<select name="calc"' + lock + '><option value="normal"' + (C.isJantama(r) ? '' : ' selected') + '>通常(持ち点・返し・順位点)</option>' +
      '<option value="jantama"' + (C.isJantama(r) ? ' selected' : '') + '>雀魂の段位pt</option></select></label>' +
      '<p class="small muted jt-only"' + (C.isJantama(r) ? '' : ' hidden') + '>雀魂の段位pt: 切り上げ((持ち点 − 25,000) ÷ 1,000) + 順位点。順位点は対局ごとに選ぶ部屋・東風/半荘・自分の段位で決まります(4位は段位ごとの減点あり)。</p>' +
      '<div class="normal-only"' + (C.isJantama(r) ? ' hidden' : '') + '>' +
      '<div class="inline"><label class="grow">持ち点<input name="startScore" value="' + esc(r.startScore) + '" inputmode="numeric"' + lock + '></label>' +
      '<label class="grow">返し<input name="returnScore" value="' + esc(r.returnScore) + '" inputmode="numeric"' + lock + '></label></div>' +
      '<label>順位点(1〜4着、オカ込み)<input name="uma" value="' + esc(r.uma) + '" placeholder="50,10,-10,-30"' + lock + '></label>' +
      '<p class="small muted">Mリーグルール(持ち点25000・返し30000・ウマ10-30)なら「50,10,-10,-30」。オカなし・ウマ10-20 なら「20,10,-10,-20」で返しを持ち点と同じにします。</p>' +
      '<label>同点のとき<select name="tieRule"' + lock + '><option value="seat"' + (r.tieRule !== 'split' ? ' selected' : '') + '>起家に近い方を上位にする</option>' +
      '<option value="split"' + (r.tieRule === 'split' ? ' selected' : '') + '>順位点を等分する</option></select></label></div>' +
      '<label>メモ<input name="note" value="' + esc(e.note) + '" maxlength="200"></label>' +
      (isNew || lock ? '' : '<p class="small muted">ルールを変えると、このイベントの対局(点数で入力したもの)の順位と pt を計算し直します。</p>') +
      '<div class="actions">' + (isNew ? '' : '<button type="button" class="btn danger" data-act="del-event" data-id="' + esc(e.id) + '">削除</button>') +
      '<button type="button" class="btn" data-act="close-modal">キャンセル</button><button class="btn primary" type="submit">保存</button></div></form>');
    var evf = document.getElementById('eventForm');
    evf.calc.addEventListener('change', function () {
      var jt = evf.calc.value === 'jantama';
      evf.querySelector('.normal-only').hidden = jt;
      evf.querySelector('.jt-only').hidden = !jt;
      if (jt && evf.kind.value !== 'online') evf.kind.value = 'online';
    });
    evf.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var t = ev.target;
      var rules = t.calc.value === 'jantama' ? C.JT_RULES
        : { startScore: toHalf(t.startScore.value), returnScore: toHalf(t.returnScore.value), uma: t.uma.value, tieRule: t.tieRule.value };
      call('saveEvent', { event: { id: e.id || undefined, name: t.name.value, kind: t.kind.value, startDate: t.startDate.value, endDate: t.endDate.value, note: t.note.value,
        rules: rules } }).then(function (saved) {
        closeModal();
        toast('保存しました' + (saved.recalced ? '(' + saved.recalced + '件を再計算)' : ''));
        return refresh(false);
      }).catch(function () {});
    });
  }

  // ---------- モーダル ----------
  function openModal(html) {
    $modal.innerHTML = '<div class="sheet">' + html + '</div>';
    $modal.hidden = false;
  }
  function ask(msg, onYes, yesLabel) {
    state.ui.askFn = onYes;
    openModal('<div class="form"><div class="card-title">確認</div><p>' + esc(msg) + '</p>' +
      '<div class="actions"><button class="btn" data-act="close-modal">キャンセル</button><button class="btn danger" data-act="ask-yes">' + esc(yesLabel || '削除する') + '</button></div></div>');
  }
  function closeModal() {
    // カメラとマイクは、画面を閉じたら必ず止める
    if (scanner) { scanner.stop(); scanner = null; }
    if (state.ui.listener) { var l = state.ui.listener; state.ui.listener = null; l.stop(); }
    $modal.hidden = true; $modal.innerHTML = '';
  }

  function newNameDialog(i) {
    if (!namesReady()) return;
    openModal('<form id="newNameForm" class="form"><div class="card-title">新しい対戦相手</div>' +
      '<p class="small muted">保存するときに ID(P001 など)を付けて登録します。登録済みの名前(別名を含む)と同じなら、その人として扱います。</p>' +
      '<label>名前<input name="nm" maxlength="40" required></label>' +
      '<div class="actions"><button type="button" class="btn" data-act="close-modal">キャンセル</button><button class="btn primary" type="submit">決定</button></div></form>');
    var form = document.getElementById('newNameForm');
    form.nm.focus();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var nm = form.nm.value.trim();
      if (!nm) return;
      if (C.isMyName(nm, nicknames()) === 'exact') return toast('自分のニックネームと同じ名前です', true);
      var s = state.ui.form.seats[i];
      var hit = C.matchName(nm, state.data.opponents.map(function (o) { return { id: o.id, names: [o.name].concat(o.aliases || []) }; }));
      if (hit && hit.exact) { s.who = hit.item.id; s.newName = ''; toast(hit.item.id + ' として登録済みの人です'); }
      else { s.who = ''; s.newName = nm; }
      closeModal();
      rerenderInput();
    });
  }

  // ---------- イベント処理 ----------
  function afterRender(r) {
    loadThumbs();
    if (r.name === 'input') {
      var f = document.getElementById('gameForm');
      if (f) f.addEventListener('submit', function (e) { e.preventDefault(); saveForm(); });
    }
    if (r.name === 'settings') {
      var bf = document.getElementById('basicForm');
      if (bf) bf.addEventListener('submit', function (e) {
        e.preventDefault();
        call('saveSettings', { settings: { appName: bf.appName.value, nicknames: bf.nicknames.value } }).then(function () { toast('保存しました'); return refresh(false); }).catch(function () {});
      });
      var sf = document.getElementById('statsViewForm');
      if (sf) sf.addEventListener('submit', function (e) {
        e.preventDefault();
        var sections = {};
        SECTION_LABELS.forEach(function (x) { sections[x[0]] = sf['sec_' + x[0]].checked; });
        var sv = { period: sf.period.value, scope: sf.scope.value, eventId: sf.eventId.value, termStart: sf.termStart.value, termEnd: sf.termEnd.value, sections: sections };
        call('saveSettings', { settings: { statsView: sv } }).then(function () {
          toast('保存しました。成績画面をこの表示にしました');
          state.ui.fInit = false;
          return refresh(false).then(function () { applyStatsView(); });
        }).catch(function () {});
      });
      var pf = document.getElementById('pwForm');
      if (pf) pf.addEventListener('submit', function (e) {
        e.preventDefault();
        if (pf.nw.value !== pf.nw2.value) return toast('新しいパスワードが一致しません', true);
        call('changePassword', { oldPassword: pf.old.value, newPassword: pf.nw.value }).then(function () { pf.reset(); toast('パスワードを変更しました'); }).catch(function () {});
      });
      var imf = document.getElementById('importForm');
      if (imf) imf.addEventListener('submit', function (e) { e.preventDefault(); runImport(false); });
    }
  }

  function syncSummary(r) {
    if (!r) return '';
    var t = '追加 ' + r.added + '件・更新 ' + r.updated + '件・削除 ' + r.deleted + '件';
    if (r.events) t += '・新しいイベント ' + r.events + '件';
    if (r.opponents) t += '・新しい相手 ' + r.opponents + '人';
    if (r.deleteBlocked) t += '(消える対局が ' + r.blockedCount + '件と多いため、削除は保留しました)';
    return t;
  }

  function runImport(dry, force) {
    var f = document.getElementById('importForm');
    var url = f.sheet.value.trim();
    var p = url !== (state.data.settings.leagueSheetId ? 'https://docs.google.com/spreadsheets/d/' + state.data.settings.leagueSheetId + '/edit' : '')
      ? call('saveSettings', { settings: { leagueSheetId: url } }).then(function (s) { state.data.settings = s; })
      : Promise.resolve();
    p.then(function () { return call('syncLeague', { dryRun: dry, force: !!force }); }).then(function (r) {
      var html = '<div class="notice">対抗戦のユーザー「' + esc(r.myNames.join('、')) + '」の対局が ' + r.found + ' 件あります。<br>';
      html += dry ? '同期すると: 新しい対局 ' + r.added + '件を追加、' + r.toCheck + '件は修正がないか確認' + (r.deleted ? '、' + r.deleted + '件を削除' : '') + 'します。'
        : esc(syncSummary(r)) + '。';
      html += '</div>';
      if (r.deleteBlocked) {
        html += '<div class="warn">⚠ 対抗戦アプリにない対局が ' + r.blockedCount + ' 件あります。ニックネームを変えたばかりなどの可能性があるため、削除はしていません。' +
          '対抗戦アプリで本当に消した対局なら、下のボタンで削除も反映してください。</div>' +
          '<button type="button" class="btn danger block" data-act="sync-force">削除も反映して同期</button>';
      }
      var show = function () { var b = document.getElementById('importResult'); if (b) b.innerHTML = html; };
      show();
      if (!dry) { toast('同期しました'); return refresh(false).then(show); }
    }).catch(function () { if (!dry) refresh(false).catch(function () {}); });
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) { if (e.target === $modal) closeModal(); return; }
    if (el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
    var act = el.dataset.act, id = el.dataset.id;
    switch (act) {
      case 'refresh': refresh(true).then(function () { toast('最新の状態にしました'); }).catch(function () {}); break;
      case 'logout': logout(); break;
      case 'logout-ask': ask('ログアウトしますか？', logout, 'ログアウト'); break;
      case 'close-modal': closeModal(); break;
      case 'ask-yes': { var fn = state.ui.askFn; state.ui.askFn = null; closeModal(); if (fn) fn(); break; }
      case 'toggle-game': state.ui.openGame = state.ui.openGame === id ? null : id; rerender(); break;
      case 'more-games': state.ui.gameLimit = (state.ui.gameLimit || 50) + 50; rerender(); break;
      case 'pick-event': setFilter('eventId', id); break;
      case 'go-opp': location.hash = '#/opponents/' + encodeURIComponent(id); break;
      case 'del-game':
        ask('この対局を削除しますか？', function () {
          call('deleteGame', { id: id }).then(function () { toast('削除しました'); return refresh(false); }).catch(function () {});
        });
        break;
      case 'mode': state.ui.form.mode = el.dataset.val; rerenderInput(); break;
      case 'neg': {
        var f = state.ui.form, k = f.mode === 'point' ? 'point' : 'score', s = f.seats[Number(el.dataset.i)];
        var v = toHalf(s[k]);
        s[k] = v === '' ? '-' : (v.charAt(0) === '-' ? v.slice(1) : '-' + v);
        var inp = document.querySelector('[data-input="seat-val"][data-i="' + el.dataset.i + '"]');
        if (inp) { inp.value = s[k]; inp.focus(); }
        updatePreview();
        break;
      }
      case 'clear-form': state.ui.form = newForm({ eventId: state.ui.form.eventId, date: state.ui.form.date, table: state.ui.form.table }); state.ui.ocr = null; rerenderInput(); break;
      case 'ocr-read': ocrRead(); break;
      case 'scan-open': closeModal(); openScan(); break;
      case 'scope': state.ui.scope = el.dataset.val; rerender(); break;
      case 'ctr-seat': state.ui.ctrSeat = Number(el.dataset.val); rerenderInput(); { var dd = document.querySelector('.counter-start'); if (dd) dd.open = true; } break;
      case 'ctr-len': state.ui.ctrLen = el.dataset.val; rerenderInput(); { var d2 = document.querySelector('.counter-start'); if (d2) d2.open = true; } break;
      case 'ctr-start':
        if (state.ui.ctrSeat == null) { toast('自分の最初の席を選んでください', true); break; }
        counterSave(C.counterNew(state.ui.ctrSeat, state.ui.ctrLen || 'hanchan'));
        state.ui.counterUndo = [];
        rerenderInput();
        break;
      case 'ctr-stop': ask('局カウンターをやめますか？(数えた内容は消えます)', function () { store.del(KEY + 'counter'); state.ui.counterUndo = []; rerenderInput(); }, 'やめる'); break;
      case 'ctr-toggle': { var cs = counterState(); cs[el.dataset.val] = !cs[el.dataset.val]; counterSave(cs); rerenderInput(); break; }
      case 'ctr-res': counterResult(el.dataset.val); break;
      case 'ctr-undo': { var u = state.ui.counterUndo || []; if (u.length) { counterSave(u.pop()); rerenderInput(); } break; }
      case 'ctr-yes': state.ui.ctrGo(state.ui.ctrYes); break;
      case 'ctr-no': state.ui.ctrGo(state.ui.ctrNo); break;
      case 'ctr-pts': state.ui.ctrGo({ type: state.ui.ctrType, points: Number(el.dataset.val) }); break;
      case 'ctr-nopts': state.ui.ctrGo({ type: state.ui.ctrType }); break;
      case 'ctr-ptsok': {
        var pv = Number(toHalf(document.getElementById('ctrPts').value));
        state.ui.ctrGo({ type: state.ui.ctrType, points: pv > 0 && pv <= 200000 ? pv : 0 });
        break;
      }
      case 'imp-apply': applyImport(id); break;
      case 'imp-del':
        ask('この結果を削除しますか？(送った画像も消えます)', function () {
          call('closeImport', { id: id }).then(function () { toast('削除しました'); return refresh(false); }).catch(function () {});
        });
        break;
      case 'imp-view':
        openModal('<div class="form"><div class="card-title">送られた画像</div><div class="photo-big" id="impBig"><div class="small muted">読み込み中…</div></div>' +
          '<div class="actions"><button type="button" class="btn" data-act="close-modal">閉じる</button></div></div>');
        api.call('getImportImage', { id: id }, state.token).then(function (r) {
          var b = document.getElementById('impBig');
          if (b && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(r.dataUrl)) b.innerHTML = '<img src="' + r.dataUrl + '" alt="送られた画像">';
        }).catch(function (e) { var b = document.getElementById('impBig'); if (b) b.textContent = e.message; });
        break;
      case 'link-create':
        ask(state.data.linkEnabled ? '新しいキーを発行すると、今の送信ツールのキーは使えなくなります。発行しますか？' : 'PC 連携キーを発行しますか？', function () {
          call('createLinkKey', {}).then(function (r) {
            openModal('<div class="form"><div class="card-title">PC 連携キー</div><p class="small">送信ツールの設定で、このキーを貼り付けてください。<b>この画面を閉じると、もう表示できません。</b></p>' +
              '<textarea readonly rows="3" id="linkKey">' + esc(r.key) + '</textarea>' +
              '<p class="small muted">接続先(送信ツールに一緒に貼り付け):<br><span style="overflow-wrap:anywhere">' + esc(cfg.API_URL || '') + '</span></p>' +
              '<div class="actions"><button type="button" class="btn" data-act="link-copy">キーをコピー</button><button type="button" class="btn primary" data-act="close-modal">閉じる</button></div></div>');
            return refresh(false);
          }).catch(function () {});
        }, '発行する');
        break;
      case 'link-copy': {
        var ta = document.getElementById('linkKey');
        if (navigator.clipboard) navigator.clipboard.writeText(ta.value).then(function () { toast('コピーしました'); }, function () { ta.select(); });
        else ta.select();
        break;
      }
      case 'link-revoke':
        ask('PC 連携キーを無効にしますか？ 送信ツールから送れなくなります。', function () {
          call('revokeLinkKey', {}).then(function () { toast('無効にしました'); return refresh(false); }).catch(function () {});
        }, '無効にする');
        break;
      case 'photo-view': photoViewer(id); break;
      case 'photo-save':
        call('savePhoto', { id: id, memo: document.getElementById('photoMemo').value, gameId: document.getElementById('photoGame').value })
          .then(function () { closeModal(); toast('保存しました'); return refresh(false); }).catch(function () {});
        break;
      case 'photo-del':
        ask('この写真を削除しますか？(ドライブのごみ箱に移ります)', function () {
          call('deletePhoto', { id: id }).then(function () { toast('削除しました'); return refresh(false); }).catch(function () {});
        });
        break;
      case 'offer-apply': {
        var picks = Array.prototype.map.call(document.querySelectorAll('.offer-pick:checked'), function (x) { return x.value; });
        var gid = state.ui.offerGame;
        closeModal();
        picks.reduce(function (pr, pid) { return pr.then(function () { return call('savePhoto', { id: pid, gameId: gid }, { silent: true }); }); }, Promise.resolve())
          .then(function () { if (picks.length) toast(picks.length + '枚の写真を付けました'); return refresh(false); }).catch(function () {});
        break;
      }
      case 'memo-game': {
        var gm = state.data.games.filter(function (x) { return x.id === id; })[0];
        if (gm) memoDialog({ title: gm.date + ' の対局のメモ', text: gm.memo, onSave: function (t) { return call('saveGameMemo', { id: id, memo: t }); } });
        break;
      }
      case 'day-memo-new':
        memoDialog({ title: '日のメモ', day: true, date: el.dataset.date || today(), eventId: state.ui.f.eventId || '',
          onSave: function (t, d, ev) { return call('saveDayMemo', { memo: { date: d, eventId: ev, text: t } }); } });
        break;
      case 'day-memo-edit': {
        var dmm = state.data.dayMemos.filter(function (x) { return x.id === id; })[0];
        if (dmm) memoDialog({ title: '日のメモ', day: true, date: dmm.date, eventId: dmm.eventId, text: dmm.text,
          onSave: function (t, d, ev) { return call('saveDayMemo', { memo: { id: id, date: d, eventId: ev, text: t } }); },
          onDelete: function () { return call('deleteDayMemo', { id: id }); } });
        break;
      }
      case 'memo-save': {
        var md = state.ui.memoDlg, txt = document.getElementById('memoText').value;
        var dd = document.getElementById('dmDate'), de = document.getElementById('dmEvent');
        md.onSave(txt, dd ? dd.value : '', de ? de.value : '').then(function () { closeModal(); toast('保存しました'); return refresh(false); }).catch(function () {});
        break;
      }
      case 'memo-del': {
        var md2 = state.ui.memoDlg;
        closeModal();
        ask('このメモを削除しますか？', function () { md2.onDelete().then(function () { toast('削除しました'); return refresh(false); }).catch(function () {}); });
        break;
      }
      case 'mic': toggleMic(el.dataset.target, el); break;
      case 'scan-close': closeScan(); break;
      case 'scan-shoot': if (scanner) scanner.shoot(); break;
      case 'scan-clear': state.ui.scan = null; rerenderInput(); break;
      case 'scan-seat': state.ui.scan.mySeat = Number(el.dataset.val); rerenderInput(); break;
      case 'scan-apply': applyScan(); break;
      case 'voice-score': voiceScore(); break;
      case 'voice-stop': if (state.ui.listener) state.ui.listener.stop(); else closeModal(); break;
      case 'voice-cancel': closeModal(); break;
      case 'assign-x': assignDialog(id, Number(el.dataset.seat)); break;
      case 'assign-one': doAssign(state.ui.assignItems || []); break;
      case 'unk-assign': {
        var items = Object.keys(state.ui.unkSel || {}).filter(function (k) { return state.ui.unkSel[k]; })
          .map(function (k) { var a = k.split(':'); return { gameId: a[0], seat: Number(a[1]) }; });
        doAssign(items);
        break;
      }
      case 'unk-clear': state.ui.unkSel = {}; rerender(); break;
      case 'unk-group': {
        var key = el.dataset.key, sel = state.ui.unkSel || (state.ui.unkSel = {});
        filteredGames(false).forEach(function (g) {
          if (g.date + '|' + g.eventId + '|' + g.table !== key) return;
          g.seats.forEach(function (s) { if (s.who === el.dataset.x) sel[g.id + ':' + s.seat] = true; });
        });
        rerender();
        break;
      }
      case 'ocr-recrop': openCropper(); break;
      case 'crop-all': state.ui.photo.crop.top = 0; state.ui.photo.crop.bottom = 1; if (state.ui.drawCrop) state.ui.drawCrop(); break;
      case 'ocr-apply': applyOcr(Number(el.dataset.i)); break;
      case 'close-ocr': state.ui.ocr = null; rerenderInput(); break;
      case 'new-opp': opponentForm(null); break;
      case 'edit-opp': if (namesReady()) opponentForm(oppById(id)); break;
      case 'del-opp':
        ask(id + ' を削除しますか？', function () {
          call('deleteOpponent', { id: id }).then(function () { toast('削除しました'); location.hash = '#/opponents'; return refresh(false); }).catch(function () {});
        });
        break;
      case 'merge-opp': {
        var into = document.querySelector('#oppForm [name=into]').value;
        ask(id + ' を ' + into + ' にまとめますか？ ' + id + ' は消え、対局と名前は ' + into + ' に移ります。', function () {
          call('mergeOpponent', { fromId: id, intoId: into }).then(function (r) {
            toast(r.moved + '件の対局を ' + into + ' に移しました');
            location.hash = '#/opponents/' + encodeURIComponent(into);
            return refresh(false);
          }).catch(function () {});
        }, 'まとめる');
        break;
      }
      case 'new-event': eventForm(null); break;
      case 'edit-event': eventForm(eventById(id)); break;
      case 'del-event':
        ask('このイベントを削除しますか？', function () {
          call('deleteEvent', { id: id }).then(function () { toast('削除しました'); return refresh(false); }).catch(function () {});
        });
        break;
      case 'import-check': runImport(true); break;
      case 'sync-force': ask('対抗戦アプリにない対局を、このアプリからも削除しますか？', function () { runImport(false, true); }, '削除も反映する'); break;
    }
  });

  function rerender() { var y = window.scrollY; render(); window.scrollTo(0, y); }

  function setFilter(key, val) {
    state.ui.f[key] = val;
    state.ui.gameLimit = 50;
    rerender();
  }

  document.addEventListener('change', function (e) {
    var el = e.target, kind = el.dataset && el.dataset.change;
    if (el.dataset && el.dataset.input === 'scan-raw') { rerenderInput(); return; }
    if (el.id === 'assignTo') { var nm = document.getElementById('assignName'); if (nm) { nm.hidden = el.value !== '__new'; if (!nm.hidden) nm.focus(); } return; }
    if (!kind) return;
    var f = state.ui.form;
    switch (kind) {
      case 'filter': setFilter(el.dataset.key, el.value); break;
      case 'opp-sort': state.ui.oppSort = el.value; rerender(); break;
      case 'opp-all': state.ui.oppShowAll = el.checked; rerender(); break;
      case 'ocr-format': state.ui.ocrFormat = el.value; break;
      case 'scan-uselast': state.ui.scan.useLast = el.checked; break;
      case 'photo-add': {
        var files = el.files;
        if (files && files.length) addPhotos(files, el.dataset.game, el.dataset.game ? el.dataset.date : (state.ui.form && state.ui.form.date) || el.dataset.date);
        el.value = '';
        break;
      }
      case 'photo-only': state.ui.photoOnly = el.checked; rerender(); break;
      case 'unk-sel': (state.ui.unkSel || (state.ui.unkSel = {}))[el.dataset.key] = el.checked; {
        var t = document.querySelector('.assign-bar .card-title');
        if (t) t.textContent = '選んだ ' + Object.keys(state.ui.unkSel).filter(function (k) { return state.ui.unkSel[k]; }).length + ' 席を付け替える';
      }
        break;
      case 'photo': if (el.files && el.files[0]) readPhoto(el.files[0]); el.value = ''; break;
      case 'form':
        f[el.name] = el.value;
        // 自分で選び直した雀魂の項目は、あとから画像の結果を入れても上書きしない
        if (['room', 'gameLength', 'dan', 'matchType'].indexOf(el.name) >= 0) { f.touched = f.touched || {}; f.touched[el.name] = true; f.importNotes = null; }
        rerenderInput();
        break;
      case 'seat-wind':
        f.seats[Number(el.dataset.i)].wind = Number(el.value);
        rerenderInput();
        break;
      case 'seat-who': {
        var s = f.seats[Number(el.dataset.i)];
        if (el.value === '__new') { el.value = s.who || ''; newNameDialog(Number(el.dataset.i)); return; }
        if (el.value === '__keepnew') return;
        // 「自分」を選んだら、ほかの席の「自分」は外す
        if (el.value === ME) f.seats.forEach(function (x) { if (x.who === ME) x.who = ''; });
        s.who = el.value; s.newName = ''; s.readName = '';
        rerenderInput();
        break;
      }
    }
  });

  document.addEventListener('input', function (e) {
    var el = e.target, kind = el.dataset && el.dataset.input;
    if (kind === 'q') {
      state.ui.q = el.value;
      clearTimeout(state.ui.qTimer);
      state.ui.qTimer = setTimeout(function () {
        rerender();
        var box = document.querySelector('[data-input="q"]');
        if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
      }, 300);
      return;
    }
    if (kind === 'scan-raw' && state.ui.scan) {
      state.ui.scan.raw[el.dataset.k] = toHalf(el.value);
      solveScan();
      return;
    }
    if (!kind || !state.ui.form) return;
    var f = state.ui.form;
    if (kind === 'form') f[el.name] = el.value;
    if (kind === 'seat-val') f.seats[Number(el.dataset.i)][f.mode === 'point' ? 'point' : 'score'] = el.value;
    updatePreview();
  });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
  start();
})();
