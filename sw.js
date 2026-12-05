// アプリ本体をキャッシュしてオフラインでも起動できるようにする
// ファイルを更新したら VERSION と ?v= を上げてください
var VERSION = 'mlog-v11';
var FILES = ['./', 'index.html', 'style.css?v=11', 'config.js?v=11', 'core.js?v=11', 'api.js?v=11', 'table.js?v=11', 'app.js?v=11',
  'manifest.webmanifest', 'icons/icon-192-v2.png', 'icons/icon-512-v2.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // API は素通し
  // ネットワーク優先(ブラウザのキャッシュも使わず毎回確認)、失敗したらキャッシュ
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(function (res) {
    var copy = res.clone();
    caches.open(VERSION).then(function (c) { c.put(e.request, copy); });
    return res;
  }).catch(function () {
    return caches.match(e.request).then(function (r) { return r || caches.match('index.html'); });
  }));
});
