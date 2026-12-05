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
    var o = oppById(who);
    return '<span class="oid">' + esc(who) + '</span>' + (o && o.memo ? '<span class="memo">' + esc(o.memo) + '</span>' : '');
  }
  function whoText(who) {
    if (who === ME) return '自分';
    if (!who) return '(不明)';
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
      toast(e.message, true);
      throw e;
    });
  }

  // ---------- 起動 ----------
  function start() {
    state.token = store.get(KEY + 'token');
    state.ui.f = store.get(KEY + 'filter') || { eventId: '', period: 'all', from: '', to: '' };
    var cached = store.get(KEY + 'cache');
    if (state.token && cached) { state.data = cached; render(); }
    if (state.token) refresh(!cached).catch(function () { if (!state.data) renderLogin(); });
    else renderLogin();
    window.addEventListener('hashchange', function () { closeModal(); if (state.data) render(); window.scrollTo(0, 0); });
  }

  function refresh(showBusy) {
    var tok = state.token;
    return call('bootstrap', {}, { silent: !showBusy }).then(function (d) {
      if (!tok || state.token !== tok) return;
      state.data = d;
      if (!d.mustChange) store.set(KEY + 'cache', d);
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
      (api.demo ? '<div class="demo-note">デモモードです(データはブラウザ内だけ、再読み込みで元に戻ります)<br>パスワード: <b>demo1234</b></div>' : '') +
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
      '<label>新しいパスワード(6文字以上)<input type="password" name="nw" autocomplete="new-password" required minlength="6"></label>' +
      '<label>新しいパスワード(確認)<input type="password" name="nw2" autocomplete="new-password" required minlength="6"></label>' +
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
      case 'settings': body = viewSettings(r.a || 'basic'); break;
      default: r.name = 'stats'; body = viewStats();
    }
    var nav = [['stats', '📊', '成績'], ['games', '🀄', '対局'], ['input', '✏️', '入力'], ['opponents', '👥', '相手'], ['settings', '⚙️', '設定']];
    $root.innerHTML =
      '<header class="topbar"><div class="title"><div class="league">' + esc(s.appName) + '</div>' +
      '<div class="sub">' + esc(nicknames()[0] || 'ニックネーム未設定') + (api.demo ? ' ・ <span class="demo-badge">デモ</span>' : '') + '</div></div>' +
      '<button class="icon-btn" data-act="refresh" aria-label="更新">⟳</button></header>' +
      '<main class="content">' + (nicknames().length ? '' :
        '<div class="notice">まず <a href="#/settings/basic"><b>設定</b></a> で、麻雀で使っているニックネームを登録してください。写真を読み取るときに、この名前の人を自分として扱います。</div>') +
      body + '</main>' +
      '<nav class="bottomnav">' + nav.map(function (n) {
        return '<a href="#/' + n[0] + '" class="' + (r.name === n[0] ? 'on' : '') + '"><span>' + n[1] + '</span>' + n[2] + '</a>';
      }).join('') + '</nav>';
    afterRender(r);
  }

  // ---------- 絞り込み(イベント・期間) ----------
  var PERIODS = [['all', '全期間'], ['year', '今年'], ['3m', '直近3か月'], ['month', '今月'], ['custom', '期間指定']];
  function periodRange(f) {
    var d = new Date(), y = d.getFullYear();
    if (f.period === 'year') return { from: y + '-01-01', to: '' };
    if (f.period === 'month') return { from: today().slice(0, 8) + '01', to: '' };
    if (f.period === '3m') { var x = new Date(d); x.setMonth(x.getMonth() - 3); return { from: ymd(x), to: '' }; }
    if (f.period === 'custom') return { from: f.from || '', to: f.to || '' };
    return { from: '', to: '' };
  }
  function filteredGames(ignoreEvent) {
    var f = state.ui.f, p = periodRange(f);
    return C.filterGames(state.data.games, { eventId: ignoreEvent ? '' : f.eventId, from: p.from, to: p.to });
  }
  function filterBar() {
    var f = state.ui.f;
    if (f.eventId && !eventById(f.eventId)) f.eventId = '';
    return '<div class="filters">' +
      '<select data-change="filter" data-key="eventId" aria-label="イベント"><option value="">すべてのイベント</option>' +
      state.data.events.map(function (e) { return '<option value="' + esc(e.id) + '"' + (f.eventId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('') +
      '</select><select data-change="filter" data-key="period" aria-label="期間">' +
      PERIODS.map(function (p) { return '<option value="' + p[0] + '"' + (f.period === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') +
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
  function viewStats() {
    var games = filteredGames(false);
    var s = C.myStats(games);
    var html = filterBar() + statsGrid(s) + rankBar(s);
    if (!s.games) return html + '<div class="card empty">この条件の対局はまだありません<br><a class="btn primary" href="#/input" style="margin-top:12px">対局を入力する</a></div>';
    if (!state.ui.f.eventId) {
      var all = filteredGames(true);
      var rows = state.data.events.map(function (e) {
        return { e: e, s: C.myStats(all.filter(function (g) { return g.eventId === e.id; })) };
      }).filter(function (x) { return x.s.games; });
      if (rows.length > 1) {
        html += '<div class="section-title">イベント別</div><div class="card list">' + rows.map(function (x) {
          return '<div class="row clickable" data-act="pick-event" data-id="' + esc(x.e.id) + '"><div class="grow"><div class="name">' + esc(x.e.name) + '</div>' +
            '<div class="small muted">' + esc(C.kindLabel(x.e.kind)) + ' ・ ' + x.s.games + '戦 ・ 平均順位 ' + x.s.avgRank.toFixed(2) + ' ・ トップ率 ' + C.pct(x.s.topRate) + '</div></div>' +
            '<div class="pt ' + ptClass(x.s.pt) + '">' + C.fmtPt(x.s.pt) + '</div></div>';
        }).join('') + '</div>';
      }
    }
    var months = C.monthlyStats(games);
    if (months.length > 1) {
      html += '<div class="section-title">月別</div><div class="card list">' + months.slice(0, 12).map(function (m) {
        return '<div class="row"><div class="grow"><div class="name">' + esc(m.month.replace('-', '年') + '月') + '</div>' +
          '<div class="small muted">' + m.games + '戦 ・ 平均順位 ' + m.avgRank.toFixed(2) + '</div></div><div class="pt ' + ptClass(m.pt) + '">' + C.fmtPt(m.pt) + '</div></div>';
      }).join('') + '</div>';
    }
    html += '<div class="section-title">最近の対局</div><div class="card list">' +
      s.history.slice(0, 5).map(function (h) { return gameRow(h.game); }).join('') +
      '</div><a class="btn block" href="#/games">すべての対局を見る</a>';
    return html;
  }

  // ---------- 対局一覧 ----------
  function gameRow(g) {
    var me = C.mySeat(g);
    var open = state.ui.openGame === g.id;
    var head = '<div class="row clickable" data-act="toggle-game" data-id="' + esc(g.id) + '">' +
      '<div class="rank-badge r' + me.rank + '">' + me.rank + '</div>' +
      '<div class="grow"><div class="name">' + esc(g.date) + (C.gameLabel(g) ? ' ' + esc(C.gameLabel(g)) : '') + '</div>' +
      '<div class="small muted">' + (isLeague(g) ? LEAGUE_TAG + ' ' : '') + esc(eventName(g.eventId)) + ' ・ ' + C.SEAT_LABEL[me.seat] + '家' + (g.mode === 'point' ? '' : ' ・ ' + C.fmtScore(me.score) + '点') + '</div></div>' +
      '<div class="pt ' + ptClass(me.point) + '">' + C.fmtPt(me.point) + '</div></div>';
    if (!open) return head;
    return head + '<div class="game-detail">' + gameTable(g) +
      (g.note ? '<div class="small muted">メモ: ' + esc(g.note) + '</div>' : '') +
      (g.mode === 'point' ? '<div class="small muted">pt で記録した対局です</div>' : '') +
      (isLeague(g) ? '<div class="small muted">対抗戦アプリと同期している対局です。直すときは対抗戦アプリで直してください(次の同期で反映されます)。</div></div>' :
        '<div class="actions"><button class="btn danger" data-act="del-game" data-id="' + esc(g.id) + '">削除</button>' +
        '<a class="btn" href="#/input/' + esc(g.id) + '">編集</a></div></div>');
  }
  function gameTable(g, highlight) {
    var seats = g.seats.slice().sort(function (a, b) { return a.rank - b.rank || a.seat - b.seat; });
    return '<table class="gt">' + seats.map(function (s) {
      var link = s.who && s.who !== ME ? ' data-act="go-opp" data-id="' + esc(s.who) + '"' : '';
      return '<tr class="' + (s.who === ME ? 'mine' : (highlight && s.who === highlight ? 'hl' : '')) + '"><td class="rk r' + s.rank + '">' + s.rank + '</td>' +
        '<td' + link + (link ? ' class="clickable"' : '') + '>' + whoHtml(s.who) + '<div class="small muted">' + C.SEAT_LABEL[s.seat] + '家</div></td>' +
        '<td class="num">' + (g.mode === 'point' ? '' : C.fmtScore(s.score)) + '</td><td class="num pt ' + ptClass(s.point) + '">' + C.fmtPt(s.point) + '</td></tr>';
    }).join('') + '</table>';
  }

  function viewGames() {
    var games = filteredGames(false).slice().sort(C.cmpGame).reverse();
    var limit = state.ui.gameLimit || 50;
    var html = filterBar() + '<div class="meta">' + games.length + '件の対局</div><div class="card list">';
    html += games.length ? games.slice(0, limit).map(function (g) { return gameRow(g); }).join('') : '<div class="empty">この条件の対局はありません</div>';
    html += '</div>';
    if (games.length > limit) html += '<button class="btn block" data-act="more-games">さらに表示</button>';
    return html;
  }

  // ---------- 入力 ----------
  function newForm(keep) {
    keep = keep || {};
    var evId = keep.eventId || store.get(KEY + 'lastEvent') || '';
    if (!eventById(evId)) evId = state.data.events[0] ? state.data.events[0].id : '';
    return { id: '', eventId: evId, date: keep.date || today(), table: keep.table || '', round: '', note: '', mode: 'score',
      seats: [0, 1, 2, 3].map(function () { return { who: '', newName: '', readName: '', score: '', point: '' }; }) };
  }
  function formFromGame(g) {
    return { id: g.id, eventId: g.eventId, date: g.date, table: g.table, round: g.round === '' ? '' : String(g.round), note: g.note, mode: g.mode,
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
      html += '<div class="photo-row"><label class="btn photo-btn">📷 結果の写真を読み取る<input type="file" accept="image/*" data-change="photo"></label>' +
        '<select data-change="ocr-format" aria-label="用紙の種類"><option value="other"' + (state.ui.ocrFormat !== 'league' ? ' selected' : '') + '>雀荘・大会など</option>' +
        '<option value="league"' + (state.ui.ocrFormat === 'league' ? ' selected' : '') + '>チーム対抗戦の用紙</option></select></div>' +
        '<div id="ocrResult">' + ocrHtml() + '</div>';
    }
    html += '<label>イベント<select name="eventId" data-change="form">' + state.data.events.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (f.eventId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
    }).join('') + '</select></label>' +
      (ev ? '<div class="small muted rule-line">ルール: 持ち点 ' + C.fmtScore(ev.rules.startScore) + ' / 返し ' + C.fmtScore(ev.rules.returnScore) +
        ' / 順位点 ' + esc(ev.rules.uma) + ' / 同点 ' + (ev.rules.tieRule === 'split' ? '順位点を等分' : '起家に近い方が上') + '</div>' : '') +
      '<div class="row3"><label>日付<input type="date" name="date" value="' + esc(f.date) + '" data-input="form" required></label>' +
      '<label>卓<input name="table" value="' + esc(f.table) + '" maxlength="10" data-input="form" placeholder="A"></label>' +
      '<label>試合<input name="round" value="' + esc(f.round) + '" inputmode="numeric" maxlength="3" data-input="form" placeholder="1"></label></div>' +
      '<div class="seg mode-seg"><button type="button" data-act="mode" data-val="score" class="' + (f.mode === 'score' ? 'on' : '') + '">点数で入力</button>' +
      '<button type="button" data-act="mode" data-val="point" class="' + (f.mode === 'point' ? 'on' : '') + '">pt で入力</button></div>' +
      '<p class="small muted">席は東(起家)から順に入力します。' + (f.mode === 'point' ? 'pt は順位点込みの成績を入力します(点数が分からない雀荘の成績表など)。' : '') + '</p>' +
      seatRowsHtml(f) +
      '<div id="preview" class="preview">' + previewHtml() + '</div>' +
      '<label>メモ<input name="note" value="' + esc(f.note) + '" maxlength="100" data-input="form"></label>' +
      '<div class="actions">' + (f.id ? '<a class="btn" href="#/games">やめる</a>' : '<button type="button" class="btn" data-act="clear-form">クリア</button>') +
      '<button class="btn primary" type="submit">保存</button></div></form>';
    return html;
  }

  function whoOptions(cur, seat) {
    var opps = state.data.opponents.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    return '<option value=""' + (!cur && !seat.newName ? ' selected' : '') + '>(不明・未登録)</option>' +
      '<option value="' + ME + '"' + (cur === ME ? ' selected' : '') + '>自分</option>' +
      (seat.newName ? '<option value="__keepnew" selected>新しい相手(保存時に ID を付けます)</option>' : '') +
      '<option value="__new">＋ 新しい相手を追加…</option>' +
      '<optgroup label="対戦相手">' + opps.map(function (o) {
        return '<option value="' + esc(o.id) + '"' + (cur === o.id ? ' selected' : '') + '>' + esc(o.id + (o.memo ? ' ' + o.memo : '')) + '</option>';
      }).join('') + '</optgroup>';
  }

  function seatRowsHtml(f) {
    return f.seats.map(function (s, i) {
      var val = f.mode === 'point' ? s.point : s.score;
      return '<div class="seat-row"><div class="seat">' + C.SEAT_LABEL[i] + '</div>' +
        '<select data-change="seat-who" data-i="' + i + '" aria-label="' + C.SEAT_LABEL[i] + '家">' + whoOptions(s.who, s) + '</select>' +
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
    var vals = f.seats.map(function (s) { var v = toHalf(s[key]); return v === '' || isNaN(v) ? null : Number(v); });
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
      if (vals.every(function (x) { return x !== null; }) && total === want) {
        var res = C.calcGame(vals, ev.rules);
        html += resultTable(res.map(function (r, i) { return { seat: i, rank: r.rank, point: r.point, score: vals[i] }; }));
      }
    } else if (vals.every(function (x) { return x !== null; })) {
      var rk = C.rankByPoints(vals);
      var sum = Math.round(vals.reduce(function (a, b) { return a + b; }, 0) * 10) / 10;
      html += '<div class="sum' + (sum === 0 ? ' ok' : '') + '">pt の合計 ' + C.fmtPt(sum) + (sum === 0 ? ' ✓' : '(0 にならない場合はチップ・場代などを確認)') + '</div>';
      html += resultTable(vals.map(function (v, i) { return { seat: i, rank: rk[i], point: Math.round(v * 10) / 10, score: '' }; }));
    }
    return html + warn.map(function (w) { return '<div class="warn">⚠ ' + esc(w) + '</div>'; }).join('');
  }
  function resultTable(rows) {
    var f = state.ui.form;
    return '<table class="gt">' + rows.sort(function (a, b) { return a.rank - b.rank || a.seat - b.seat; }).map(function (r) {
      var s = f.seats[r.seat];
      return '<tr class="' + (s.who === ME ? 'mine' : '') + '"><td class="rk r' + r.rank + '">' + r.rank + '</td><td>' +
        (s.newName ? '<span class="muted">新しい相手</span>' : whoHtml(s.who)) + ' <span class="small muted">' + C.SEAT_LABEL[r.seat] + '</span></td>' +
        '<td class="num">' + (r.score === '' ? '' : C.fmtScore(r.score)) + '</td><td class="num pt ' + ptClass(r.point) + '">' + C.fmtPt(r.point) + '</td></tr>';
    }).join('') + '</table>';
  }
  function updatePreview() { var el = document.getElementById('preview'); if (el) el.innerHTML = previewHtml(); }

  function saveForm() {
    var f = state.ui.form;
    var key = f.mode === 'point' ? 'point' : 'score';
    var game = { id: f.id || undefined, eventId: f.eventId, date: f.date, table: f.table, round: toHalf(f.round), note: f.note, mode: f.mode,
      source: f.source || '',
      seats: f.seats.map(function (s) {
        var o = s.newName ? { newName: s.newName } : { who: s.who };
        if (s.readName && s.who && s.who !== ME) o.readName = s.readName;
        o[key] = toHalf(s[key]);
        return o;
      }) };
    call('saveGame', { game: game }).then(function (g) {
      store.set(KEY + 'lastEvent', f.eventId);
      var msg = '保存しました' + (g.createdOpponents && g.createdOpponents.length ? '(新しい相手: ' + g.createdOpponents.join('、') + ')' : '');
      var wasEdit = !!f.id;
      state.ui.form = wasEdit ? null : newForm({ eventId: f.eventId, date: f.date, table: f.table });
      if (state.ui.ocr && state.ui.ocr.used && !wasEdit) { state.ui.ocr.used[state.ui.ocr.current] = true; state.ui.ocr.current = -1; }
      state.ui.openGame = g.id;
      toast(msg);
      if (wasEdit) location.hash = '#/games';
      return refresh(false);
    }).catch(function () {});
  }

  // ---------- 結果の写真読み取り ----------
  var SEAT_INDEX = { '東': 0, '南': 1, '西': 2, '北': 3 };

  function readPhoto(file) {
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
    var html = filterBar() + '<div class="filters"><select data-change="opp-sort" aria-label="並び順">' +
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
    var tabs = [['basic', '基本'], ['events', 'イベント'], ['import', '対抗戦'], ['account', 'アカウント']];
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
          '<br>持ち点 ' + C.fmtScore(e.rules.startScore) + ' / 返し ' + C.fmtScore(e.rules.returnScore) + ' / 順位点 ' + esc(e.rules.uma) + '</div></div><span class="chev">›</span></div>';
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
    } else if (tab === 'account') {
      html += '<form id="pwForm" class="card form"><div class="card-title">パスワードの変更</div>' +
        '<input type="text" name="username" value="owner" autocomplete="username" hidden>' +
        '<label>現在のパスワード<input type="password" name="old" autocomplete="current-password" required></label>' +
        '<label>新しいパスワード(6文字以上)<input type="password" name="nw" autocomplete="new-password" required minlength="6"></label>' +
        '<label>新しいパスワード(確認)<input type="password" name="nw2" autocomplete="new-password" required minlength="6"></label>' +
        '<p class="small muted">変更すると、この端末以外でのログインは自動的にログアウトされます。</p>' +
        '<button class="btn block" type="submit">パスワードを変更</button></form>' +
        '<div class="card"><p class="small muted">接続先サーバー: ' + esc(state.data.serverVersion || '-') + '<br><span style="overflow-wrap:anywhere">' + esc(cfg.API_URL || 'デモモード') + '</span></p>' +
        '<button class="btn danger block" data-act="logout-ask">ログアウト</button></div>';
    } else {
      html += '<form id="basicForm" class="card form"><div class="card-title">基本設定</div>' +
        '<label>アプリ名<input name="appName" value="' + esc(s.appName) + '" maxlength="30" required></label>' +
        '<label>自分のニックネーム(1行に1つ、10個まで)<textarea name="nicknames" rows="4" placeholder="たろう&#10;タロー&#10;taro">' + esc((s.nicknames || []).join('\n')) + '</textarea></label>' +
        '<p class="small muted">写真を読み取るとき、ここにある名前の人を自分として扱います。用紙によって表記が違う場合(ひらがな・漢字・略称など)は、すべて登録してください。ひらがなとカタカナ、全角と半角の違いは同じとみなします。</p>' +
        '<div class="actions"><button class="btn primary" type="submit">保存</button></div></form>';
    }
    return html;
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
      '<div class="inline"><label class="grow">持ち点<input name="startScore" value="' + esc(r.startScore) + '" inputmode="numeric"' + lock + '></label>' +
      '<label class="grow">返し<input name="returnScore" value="' + esc(r.returnScore) + '" inputmode="numeric"' + lock + '></label></div>' +
      '<label>順位点(1〜4着、オカ込み)<input name="uma" value="' + esc(r.uma) + '" placeholder="50,10,-10,-30"' + lock + '></label>' +
      '<p class="small muted">Mリーグルール(持ち点25000・返し30000・ウマ10-30)なら「50,10,-10,-30」。オカなし・ウマ10-20 なら「20,10,-10,-20」で返しを持ち点と同じにします。</p>' +
      '<label>同点のとき<select name="tieRule"' + lock + '><option value="seat"' + (r.tieRule !== 'split' ? ' selected' : '') + '>起家に近い方を上位にする</option>' +
      '<option value="split"' + (r.tieRule === 'split' ? ' selected' : '') + '>順位点を等分する</option></select></label>' +
      '<label>メモ<input name="note" value="' + esc(e.note) + '" maxlength="200"></label>' +
      (isNew || lock ? '' : '<p class="small muted">ルールを変えると、このイベントの対局(点数で入力したもの)の順位と pt を計算し直します。</p>') +
      '<div class="actions">' + (isNew ? '' : '<button type="button" class="btn danger" data-act="del-event" data-id="' + esc(e.id) + '">削除</button>') +
      '<button type="button" class="btn" data-act="close-modal">キャンセル</button><button class="btn primary" type="submit">保存</button></div></form>');
    document.getElementById('eventForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var t = ev.target;
      call('saveEvent', { event: { id: e.id || undefined, name: t.name.value, kind: t.kind.value, startDate: t.startDate.value, endDate: t.endDate.value, note: t.note.value,
        rules: { startScore: toHalf(t.startScore.value), returnScore: toHalf(t.returnScore.value), uma: t.uma.value, tieRule: t.tieRule.value } } }).then(function (saved) {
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
  function closeModal() { $modal.hidden = true; $modal.innerHTML = ''; }

  function newNameDialog(i) {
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
      case 'ocr-recrop': openCropper(); break;
      case 'crop-all': state.ui.photo.crop.top = 0; state.ui.photo.crop.bottom = 1; if (state.ui.drawCrop) state.ui.drawCrop(); break;
      case 'ocr-apply': applyOcr(Number(el.dataset.i)); break;
      case 'close-ocr': state.ui.ocr = null; rerenderInput(); break;
      case 'new-opp': opponentForm(null); break;
      case 'edit-opp': opponentForm(oppById(id)); break;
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
    store.set(KEY + 'filter', state.ui.f);
    state.ui.gameLimit = 50;
    rerender();
  }

  document.addEventListener('change', function (e) {
    var el = e.target, kind = el.dataset && el.dataset.change;
    if (!kind) return;
    var f = state.ui.form;
    switch (kind) {
      case 'filter': setFilter(el.dataset.key, el.value); break;
      case 'opp-sort': state.ui.oppSort = el.value; rerender(); break;
      case 'opp-all': state.ui.oppShowAll = el.checked; rerender(); break;
      case 'ocr-format': state.ui.ocrFormat = el.value; break;
      case 'photo': if (el.files && el.files[0]) readPhoto(el.files[0]); el.value = ''; break;
      case 'form':
        f[el.name] = el.value;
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
