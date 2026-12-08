// عمل بلا إنترنت: يُخزَّن البرنامج عند أول فتح بالإنترنت. الشبكة أولًا (فتصلك التحديثات) ثم النسخة المخزّنة عند انقطاع الاتصال.
const CACHE = 'nawa-v3', CORE = ['./index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return; // الترجمة والمزامنة (خارجية) لا تُعترض
  if (u.pathname.startsWith('/api/') || u.pathname === '/sso') return; // البيانات والدخول لا تُخزَّن هنا أبدًا (البيانات المحلية في IndexedDB)
  // الواجهة: المخزّنة فورًا إن وُجدت، وتُحدَّث في الخلفية للفتح التالي (فتح سريع حتى على إنترنت بطيء)
  if (r.mode === 'navigate') {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match('./index.html'), b = hit?.headers.get('x-build');
      // تحديث في الخلفية: نسأل «هل تغيّر؟» برقم النسخة المخزّنة، فلا يُنزَّل الملف (3 ميغابايت) إلا إن تغيّر فعلًا
      const net = fetch(new Request(r.url, { credentials: 'same-origin', redirect: 'manual', cache: 'no-store', headers: b ? { 'if-none-match': `W/"${b}"` } : {} }))
        .then((res) => { if (res.status === 200 && res.type === 'basic') c.put('./index.html', res.clone()); return res; });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return fetch(r).catch(() => Response.error());
    }));
    return;
  }
  e.respondWith(fetch(r, { cache: 'no-cache' }).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(r, cp)); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: true }).then((m) => m || (r.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
