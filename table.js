// 麻雀ログ — 電動卓のスキャン(カメラ)と音声入力
(function () {
  'use strict';

  // 枠の位置(映像に対する割合)。電動卓の点数表示をこの中に入れる
  var BOX = { x: 0.04, y: 0.22, w: 0.92, h: 0.56 };
  var BURST = 8;          // 連写の枚数
  var BURST_GAP = 70;     // 連写の間隔(ミリ秒)
  var TICK = 120;         // 手ぶれ確認の間隔(ミリ秒)
  var STEADY_TICKS = 5;   // この回数続けて止まっていたら撮る

  /**
   * カメラを開いて、点数表示が止まって見えたら自動で連写し、重ね合わせた画像を返す。
   * opts.root: 画面を作る要素 / opts.onStatus(文字, 種類) / opts.onCaptured(重ねた画像, いちばんくっきりした画像)
   * 返り値: { resume(), stop(), shoot() }
   */
  function openScanner(opts) {
    var root = opts.root;
    root.innerHTML =
      '<div class="scan-wrap"><video playsinline muted autoplay></video>' +
      '<div class="scan-box" style="left:' + BOX.x * 100 + '%;top:' + BOX.y * 100 + '%;width:' + BOX.w * 100 + '%;height:' + BOX.h * 100 + '%"></div>' +
      '<div class="scan-guide">点数表示を枠に合わせる(手前の大きい数字が下)</div></div>' +
      '<div class="scan-meter"><div class="scan-meter-bar"></div></div>';
    var video = root.querySelector('video');
    var bar = root.querySelector('.scan-meter-bar');
    var stream = null, timer = null, busy = false, stopped = false;
    var prev = null, steady = 0;
    var small = document.createElement('canvas');
    small.width = 96; small.height = 48;
    var sctx = small.getContext('2d', { willReadFrequently: true });

    var status = function (msg, kind) { if (opts.onStatus) opts.onStatus(msg, kind || ''); };

    function region() {
      var vw = video.videoWidth, vh = video.videoHeight;
      return { x: Math.round(vw * BOX.x), y: Math.round(vh * BOX.y), w: Math.round(vw * BOX.w), h: Math.round(vh * BOX.h) };
    }

    /** 枠の中を小さく縮めて、前の画面との差(手ぶれ)と赤い LED の量を調べる */
    function measure() {
      var r = region();
      sctx.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, small.width, small.height);
      var d = sctx.getImageData(0, 0, small.width, small.height).data;
      var gray = new Uint8Array(small.width * small.height), red = 0, diff = 0;
      for (var i = 0, j = 0; i < d.length; i += 4, j++) {
        gray[j] = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
        if (d[i] > 140 && d[i] > d[i + 1] * 1.6 && d[i] > d[i + 2] * 1.6) red++;
        if (prev) diff += Math.abs(gray[j] - prev[j]);
      }
      var res = { moved: prev ? diff / gray.length : 99, red: red / gray.length };
      prev = gray;
      return res;
    }

    function tick() {
      if (busy || stopped || !video.videoWidth) return;
      var m = measure();
      if (m.red < 0.004) { steady = 0; status('点数表示(赤い数字)を枠に入れてください', 'hint'); }
      else if (m.moved > 7) { steady = 0; status('スマホを動かさないでください', 'hint'); }
      else { steady++; status('そのまま…', 'ok'); }
      bar.style.width = Math.min(100, steady / STEADY_TICKS * 100) + '%';
      if (steady >= STEADY_TICKS) burst();
    }

    /** 連写して、各点のいちばん明るい色を重ねる(LED の点滅で欠けた部分を埋める) */
    function burst() {
      busy = true;
      steady = 0;
      status('撮影中…', 'ok');
      var r = region();
      var scale = Math.min(1, 1400 / r.w);
      var cv = document.createElement('canvas');
      cv.width = Math.round(r.w * scale); cv.height = Math.round(r.h * scale);
      var ctx = cv.getContext('2d', { willReadFrequently: true });
      var acc = null, best = null, bestSharp = -1, n = 0;
      var shot = function () {
        if (stopped) return;
        ctx.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
        var img = ctx.getImageData(0, 0, cv.width, cv.height);
        var d = img.data;
        if (!acc) acc = new Uint8ClampedArray(d);
        else for (var i = 0; i < d.length; i++) if (d[i] > acc[i]) acc[i] = d[i];
        var sharp = sharpness(d, cv.width, cv.height);
        if (sharp > bestSharp) { bestSharp = sharp; best = img; }
        n++;
        if (n < BURST) { setTimeout(shot, BURST_GAP); return; }
        ctx.putImageData(new ImageData(acc, cv.width, cv.height), 0, 0);
        var composite = cv.toDataURL('image/jpeg', 0.9);
        ctx.putImageData(best, 0, 0);
        var sharpest = cv.toDataURL('image/jpeg', 0.9);
        status('読み取り中…(数秒かかります)', 'wait');
        opts.onCaptured(composite.split(',')[1], sharpest.split(',')[1], composite);
      };
      shot();
    }

    function sharpness(d, w, h) {
      var s = 0, step = 4;
      for (var y = 0; y < h - 1; y += step) for (var x = 0; x < w - 1; x += step) {
        var i = (y * w + x) * 4;
        s += Math.abs(d[i] - d[i + 4]) + Math.abs(d[i] - d[i + w * 4]);
      }
      return s;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      status('この端末ではカメラを使えません。写真から読み取るか、手で入力してください', 'err');
    } else {
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
        .then(function (s) {
          if (stopped) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
          stream = s;
          video.srcObject = s;
          return video.play();
        }).then(function () {
          if (stopped) return;
          status('点数表示(赤い数字)を枠に入れてください', 'hint');
          timer = setInterval(tick, TICK);
        }).catch(function (e) {
          status('カメラを開けませんでした(' + (e && e.name === 'NotAllowedError' ? 'カメラの使用が許可されていません' : (e && e.message) || e) + ')', 'err');
        });
    }

    return {
      resume: function () { busy = false; steady = 0; prev = null; },
      shoot: function () { if (!busy && video.videoWidth) burst(); },
      stop: function () {
        stopped = true;
        clearInterval(timer);
        if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      }
    };
  }

  // ---------- 音声入力(Chrome の音声認識。端末やブラウザによっては使えない) ----------
  function speechSupported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }

  /**
   * 話した内容を文字にする。
   * opts.continuous: 止めるまで聞き続ける(メモ用) / opts.onText(確定した文字, 途中の文字) / opts.onEnd() / opts.onError(メッセージ)
   * 返り値: { stop() }
   */
  function listen(opts) {
    var R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!R) { opts.onError('この端末では音声入力を使えません(Android の Chrome で使えます)'); return { stop: function () {} }; }
    var rec = new R();
    rec.lang = 'ja-JP';
    rec.interimResults = true;
    rec.continuous = !!opts.continuous;
    rec.maxAlternatives = 1;
    rec.onresult = function (ev) {
      var fin = '', mid = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) fin += ev.results[i][0].transcript;
        else mid += ev.results[i][0].transcript;
      }
      opts.onText(fin, mid);
    };
    rec.onerror = function (ev) {
      var map = { 'not-allowed': 'マイクの使用が許可されていません', 'no-speech': '声が聞き取れませんでした', 'network': '通信エラーで音声入力が使えませんでした', 'audio-capture': 'マイクが見つかりません' };
      if (ev.error !== 'aborted') opts.onError(map[ev.error] || ('音声入力のエラー: ' + ev.error));
    };
    rec.onend = function () { if (opts.onEnd) opts.onEnd(); };
    try { rec.start(); } catch (e) { opts.onError('音声入力を開始できませんでした'); }
    return { stop: function () { try { rec.stop(); } catch (e) { /* 無視 */ } } };
  }

  window.TableScan = { openScanner: openScanner, speechSupported: speechSupported, listen: listen };
})();
