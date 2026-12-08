// ربط «نَسيج» بـ«بوابة النوى الرقمية» (PORTAL_URL).
// - الدخول: البوابة تصدر تذكرة موقّعة (ES256) صالحة دقيقتين لمرة واحدة ← /sso يتحقق منها بمفتاح البوابة المنشور على رابطها
//   ← جلسة كوكي هنا (12 ساعة). لا كلمات مرور ولا أسرار مشتركة يُدخلها أحد بيده.
// - الدليل: كل ساعة (وبعد الدخول إن تقادم) يطلب نسيج من البوابة من له وصول ودوره وتكليفاته + المراكز والمشاريع،
//   بطلب موقّع بمفتاح نسيج (المنشور على /api/sso/key). من خرج من الدليل يُعطَّل هنا.
// - المعرّفات: مراكز البوابة = pc<رقم> (سجلات centers هنا)، ومشاريعها = pp<رقم>، ويُترجم pp إلى مشروع نسيج المربوط بـ portalId.

export const PORTAL = (env) => String(env.PORTAL_URL || '').replace(/\/+$/, '');
export const portalOn = (env) => !!env.PORTAL_URL;
const COOKIE = '__Host-naseej';
const SESSION_SECONDS = 12 * 3600;
const SYNC_STALE_MS = 15 * 60e3;
const ROLES = ['facilitator', 'coordinator', 'entry', 'projects', 'meal', 'admin'];

const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const rand = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
const jp = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export async function signJwt(priv, payload) {
  const key = await crypto.subtle.importKey('jwk', priv, ALG, false, ['sign']);
  const h = b64u(enc.encode(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: priv.kid }))), p = b64u(enc.encode(JSON.stringify(payload)));
  return `${h}.${p}.${b64u(await crypto.subtle.sign(SIG, key, enc.encode(`${h}.${p}`)))}`;
}
export async function verifyJwt(token, pub, { iss, aud, now = Date.now() }) {
  try {
    const [h, p, s] = String(token || '').split('.'); if (!s || token.length > 8000) return null;
    if (JSON.parse(new TextDecoder().decode(unb64u(h))).alg !== 'ES256') return null;
    const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y }, ALG, false, ['verify']);
    if (!(await crypto.subtle.verify(SIG, key, unb64u(s), enc.encode(`${h}.${p}`)))) return null;
    const pay = JSON.parse(new TextDecoder().decode(unb64u(p))), t = Math.floor(now / 1000);
    if (pay.iss !== iss || pay.aud !== aud || !(pay.exp > t) || (pay.iat && pay.iat > t + 60) || pay.exp - (pay.iat || t) > 600) return null;
    return pay;
  } catch { return null; }
}

// ===== الجداول (تُنشأ عند أول استعمال؛ ومعرّفة أيضاً في schema.sql)
let ready = false;
async function ensure(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, email TEXT, exp INTEGER)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS sso_jti(jti TEXT PRIMARY KEY, exp INTEGER)'),
  ]);
  for (const c of ['title', 'photo']) { try { await env.DB.prepare(`ALTER TABLE users ADD COLUMN ${c} TEXT`).run(); } catch { /* موجود */ } }
  ready = true;
}
const kvGet = async (env, k) => (await env.DB.prepare('SELECT v FROM kv WHERE k=?').bind(k).first())?.v ?? null;
const kvSet = (env, k, v) => env.DB.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(k, v);

// ===== مفتاح نسيج (يُولَّد مرة ويُحفظ في kv؛ لا يُنسخ في النسخة الاحتياطية لأنها تنسخ records/users/policy/meta/audit فقط)
let myKey = null;
async function naseejKey(env) {
  if (myKey) return myKey;
  await ensure(env);
  let v = await kvGet(env, 'sso_jwk');
  if (!v) {
    const pair = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
    const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), kid: rand(6) };
    await env.DB.prepare("INSERT OR IGNORE INTO kv(k,v) VALUES('sso_jwk',?)").bind(JSON.stringify(jwk)).run();
    v = await kvGet(env, 'sso_jwk');
  }
  const priv = JSON.parse(v);
  myKey = { priv, pub: { kty: 'EC', crv: 'P-256', x: priv.x, y: priv.y, kid: priv.kid, alg: 'ES256', use: 'sig' } };
  return myKey;
}
export const ssoKey = async (env) => (await naseejKey(env)).pub;

let portalPub = { at: 0, jwk: null };
async function portalKey(env, force = false) {
  if (!force && portalPub.jwk && Date.now() - portalPub.at < 3600e3) return portalPub.jwk;
  const r = await fetch(`${PORTAL(env)}/api/naseej/key`, { headers: { accept: 'application/json' } });
  if (!r.ok) return null;
  const j = await r.json(); if (j?.kty !== 'EC' || !j.x) return null;
  portalPub = { at: Date.now(), jwk: j };
  return j;
}
export const _reset = () => { ready = false; myKey = null; portalPub = { at: 0, jwk: null }; };

// ===== الجلسة
const readCookie = (req) => { const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`)); return m ? m[1] : null; };
const cookie = (v, age) => `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
export async function sessionEmail(req, env) {
  const t = readCookie(req); if (!t) return null;
  await ensure(env);
  const r = await env.DB.prepare('SELECT email FROM sessions WHERE token_hash=? AND exp>?').bind(await sha256(t), Date.now()).first();
  return r?.email || null;
}
export async function handleLogout(req, env) {
  const t = readCookie(req);
  if (t) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(t)).run();
  return new Response(JSON.stringify({ ok: true, portal: portalOn(env) ? PORTAL(env) + '/#/portal' : null }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'set-cookie': cookie('', 0) } });
}

// ===== ترجمة تكليفات البوابة: pp<رقم> ← مشروع نسيج المربوط به (portalId)، وإلا يبقى pp<رقم> حتى يُربط
async function projectMap(env) {
  const rows = (await env.DB.prepare("SELECT id, json_extract(data,'$.portalId') AS pid FROM records WHERE coll='projects' AND deleted=0 AND json_extract(data,'$.portalId') IS NOT NULL").all()).results;
  return new Map(rows.map((r) => [`pp${r.pid}`, r.id]));
}
export const mapAssign = (list, pm) => (Array.isArray(list) ? list : []).slice(0, 40).map((a) => ({ project: pm.get(a.project) || String(a.project || ''), center: String(a.center || ''), from: a.from || '', to: a.to || '' })).filter((a) => a.project);
const userRow = (p, pm) => ({ email: String(p.email).toLowerCase(), name: String(p.name || p.email).slice(0, 60), title: String(p.title || '').slice(0, 80), photo: /^https:\/\//.test(p.photo || '') ? String(p.photo).slice(0, 500) : '', role: ROLES.includes(p.role) ? p.role : null, centers: JSON.stringify(p.home ? [p.home] : []), assignments: JSON.stringify(mapAssign(p.assignments, pm)) });
const UPSERT = `INSERT INTO users(email,name,title,photo,role,centers,assignments,active) VALUES(?,?,?,?,?,?,?,1)
  ON CONFLICT(email) DO UPDATE SET name=excluded.name, title=excluded.title, photo=excluded.photo, role=excluded.role, centers=excluded.centers, assignments=excluded.assignments, active=1`;

// ===== /sso?t=… : تذكرة البوابة ← جلسة
const page = (env, msg, code = 403) => new Response(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>نَسيج</title><body style="font-family:system-ui,Tahoma,sans-serif;background:#f8f5f2;display:grid;place-items:center;min-height:100vh;margin:0"><main style="background:#fff;border:1px solid #e6dccf;border-radius:14px;padding:28px;max-width:420px;text-align:center"><h1 style="color:#A21008;font-size:22px;margin:0 0 10px">نَسيج</h1><p style="line-height:1.8">${esc(msg)}</p>${portalOn(env) ? `<p><a href="${esc(PORTAL(env))}/#/portal" style="display:inline-block;background:#A21008;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none">العودة إلى البوابة</a></p>` : ''}</main></body></html>`, { status: code, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });

export async function handleSso(req, env, ctx) {
  if (!portalOn(env)) return page(env, 'الدخول عبر البوابة غير مفعّل في هذا النشر.', 404);
  const t = new URL(req.url).searchParams.get('t');
  if (!t) return Response.redirect(PORTAL(env) + '/#/naseej', 302);
  await ensure(env);
  const opts = { iss: 'nawa-portal', aud: 'naseej' };
  let key = await portalKey(env).catch(() => null), c = key && (await verifyJwt(t, key, opts));
  if (!c) { key = await portalKey(env, true).catch(() => null); c = key && (await verifyJwt(t, key, opts)); }
  if (!c || !c.sub || !c.jti) return page(env, 'انتهت صلاحية رابط الدخول أو أنه غير صالح. ارجع إلى البوابة واضغط «نسيج» مرة أخرى.', 401);
  const now = Date.now();
  const used = await env.DB.prepare('INSERT OR IGNORE INTO sso_jti(jti,exp) VALUES(?,?)').bind(c.jti, c.exp * 1000).run();
  if (!used.meta?.changes) return page(env, 'استُعمل رابط الدخول هذا من قبل. ارجع إلى البوابة واضغط «نسيج» مرة أخرى.', 401);
  const u = userRow(c, await projectMap(env));
  if (!u.role) return page(env, 'دورك في نسيج غير معروف. راجع مسؤول النظام.', 403);
  const token = rand(32);
  await env.DB.batch([
    env.DB.prepare(UPSERT).bind(u.email, u.name, u.title, u.photo, u.role, u.centers, u.assignments),
    env.DB.prepare('UPDATE users SET last_login=? WHERE email=?').bind(now, u.email),
    env.DB.prepare('INSERT INTO sessions(token_hash,email,exp) VALUES(?,?,?)').bind(await sha256(token), u.email, now + SESSION_SECONDS * 1000),
    env.DB.prepare('DELETE FROM sessions WHERE exp<?').bind(now),
    env.DB.prepare('DELETE FROM sso_jti WHERE exp<?').bind(now),
    env.DB.prepare('INSERT INTO audit VALUES(?,?,?,?)').bind(now, u.email, 'login', 'portal'),
  ]);
  const last = Date.parse((await kvGet(env, 'dir_at')) || 0) || 0;
  if (now - last > SYNC_STALE_MS && ctx?.waitUntil) ctx.waitUntil(syncDirectory(env).catch((e) => console.error('dir sync', e)));
  return new Response(null, { status: 302, headers: { location: '/#from=portal', 'set-cookie': cookie(token, SESSION_SECONDS), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}

// ===== الدليل
export async function syncDirectory(env) {
  if (!portalOn(env)) return { ok: false, error: 'off' };
  await ensure(env);
  const iat = Math.floor(Date.now() / 1000);
  const tok = await signJwt((await naseejKey(env)).priv, { iss: 'naseej', aud: 'nawa-portal', iat, exp: iat + 60 });
  let r;
  try { r = await fetch(`${PORTAL(env)}/api/naseej/directory`, { headers: { authorization: `Bearer ${tok}`, accept: 'application/json' } }); } catch (e) { return { ok: false, error: 'network' }; }
  if (!r.ok) return { ok: false, error: 'portal', status: r.status };
  const d = await r.json();
  if (!Array.isArray(d.people) || !Array.isArray(d.centers) || !Array.isArray(d.projects)) return { ok: false, error: 'shape' };
  const DB = env.DB, stmts = [], pm = await projectMap(env);

  // المستخدمون: يُكتب المتغيّر فقط، ومن غاب عن الدليل يُعطَّل (بشرط وجود مدير واحد على الأقل كي لا يُقفل النظام بخطأ إعداد)
  const have = new Map((await DB.prepare('SELECT email,name,title,photo,role,centers,assignments,active FROM users').all()).results.map((u) => [String(u.email).toLowerCase(), u]));
  const want = d.people.map((p) => userRow(p, pm)).filter((u) => u.role);
  let changed = 0, off = 0;
  for (const u of want) { const o = have.get(u.email); if (!o || o.active !== 1 || o.name !== u.name || (o.title || '') !== u.title || (o.photo || '') !== u.photo || o.role !== u.role || o.centers !== u.centers || o.assignments !== u.assignments) { stmts.push(DB.prepare(UPSERT).bind(u.email, u.name, u.title, u.photo, u.role, u.centers, u.assignments)); changed++; } }
  if (want.some((u) => u.role === 'admin')) {
    const keep = new Set(want.map((u) => u.email));
    for (const [em, o] of have) if (o.active === 1 && !keep.has(em)) { stmts.push(DB.prepare('UPDATE users SET active=0 WHERE email=?').bind(em), DB.prepare('DELETE FROM sessions WHERE email=?').bind(em)); off++; }
  }

  // المراكز: سجلات centers بمعرّف pc<رقم> (تصل للأجهزة بالمزامنة العادية)، والمشاريع المربوطة تأخذ اسمها وممولها ومدتها من البوابة
  const recs = [];
  const exC = new Map((await DB.prepare("SELECT id,data,deleted FROM records WHERE coll='centers' AND id LIKE 'pc%'").all()).results.map((x) => [x.id, x]));
  for (const c of d.centers) {
    const o = exC.get(c.id), old = o && !o.deleted ? jp(o.data, {}) : {};
    const nd = { ...old, id: c.id, name: c.name, nameEn: c.nameEn || '', en: c.nameEn || old.en || '', kind: c.kind || 'center', portalId: c.portalId, active: c.active ? 1 : 0, fromPortal: true };
    if (!o || o.deleted || JSON.stringify(nd) !== JSON.stringify(old)) recs.push({ coll: 'centers', id: c.id, data: nd, project: null });
  }
  const byPid = new Map(d.projects.map((p) => [p.portalId, p]));
  for (const x of (await DB.prepare("SELECT id,data FROM records WHERE coll='projects' AND deleted=0 AND json_extract(data,'$.portalId') IS NOT NULL").all()).results) {
    const old = jp(x.data, {}), p = byPid.get(Number(old.portalId)); if (!p) continue;
    const nd = { ...old, name: p.name || old.name, nameEn: p.nameEn || old.nameEn || '', donor: p.donor || old.donor || '', start: p.start || old.start, end: p.end || old.end };
    if (JSON.stringify(nd) !== JSON.stringify(old)) recs.push({ coll: 'projects', id: x.id, data: nd, project: x.id });
  }
  if (recs.length) {
    const end = (await DB.prepare("UPDATE meta SET v=v+? WHERE k='seq' RETURNING v").bind(recs.length).first()).v, first = end - recs.length, ts = Date.now();
    recs.forEach((x, i) => stmts.push(DB.prepare('INSERT OR REPLACE INTO records(coll,id,data,ts,deleted,seq,by_user,center,project) VALUES(?,?,?,?,0,?,?,?,?)').bind(x.coll, x.id, JSON.stringify(x.data), ts, first + i + 1, 'portal', null, x.project)));
  }
  stmts.push(kvSet(env, 'portal_projects', JSON.stringify(d.projects)), kvSet(env, 'dir_at', new Date().toISOString()));
  for (let i = 0; i < stmts.length; i += 40) await DB.batch(stmts.slice(i, i + 40));
  return { ok: true, people: want.length, changed, deactivated: off, records: recs.length, projects: d.projects.length, at: new Date().toISOString() };
}
