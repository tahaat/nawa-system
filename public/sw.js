// عمل بلا إنترنت: يُخزَّن البرنامج عند أول فتح بالإنترنت. الشبكة أولًا (فتصلك التحديثات) ثم النسخة المخزّنة عند انقطاع الاتصال.
const CACHE = 'nawa-v4', CORE = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
// التثبيت لا يفشل أبدًا بسبب ملف واحد (مثل غياب الجلسة): ما لا يُحمَّل الآن يُخزَّن عند أول فتح
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => fetch(u, { redirect: 'manual', credentials: 'same-origin' }).then((res) => (res.status === 200 && res.type === 'basic' && !res.redirected ? c.put(u, res) : null)).catch(() => null)))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return; // الترجمة والمزامنة (خارجية) لا تُعترض
  if (u.pathname.startsWith('/api/') || u.pathname === '/sso') return; // البيانات والدخول لا تُخزَّن هنا أبدًا (البيانات المحلية في IndexedDB)
  // الواجهة: المخزّنة فورًا إن وُجدت، وتُحدَّث في الخلفية للفتح التالي (فتح سريع حتى على إنترنت بطيء)
  if (r.mode === 'navigate') {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      // المفتاح «/» لا «/index.html»: Cloudflare يحوّل الثاني إلى الأول، والاستجابة المحوَّلة لا تصلح لفتح صفحة (ERR_FAILED)
      let hit = await c.match('./');
      if (hit && hit.redirected) hit = new Response(await hit.blob(), { status: 200, headers: hit.headers });
      const b = hit?.headers.get('x-build');
      // تحديث في الخلفية: نسأل «هل تغيّر؟» برقم النسخة المخزّنة، فلا يُنزَّل الملف (3 ميغابايت) إلا إن تغيّر فعلًا
      const net = fetch(new Request(new URL('./', self.registration.scope), { credentials: 'same-origin', redirect: 'manual', cache: 'no-store', headers: b ? { 'if-none-match': `W/"${b}"` } : {} }))
        .then((res) => { if (res.status === 200 && res.type === 'basic' && !res.redirected) c.put('./', res.clone()); return res; });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return fetch(r).catch(() => caches.match('./').then((m) => m || Response.error()));
    }));
    return;
  }
  e.respondWith(fetch(r, { cache: 'no-cache' }).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(r, cp)); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: true }).then((m) => m || (r.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
