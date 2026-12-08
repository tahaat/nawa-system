// أداء BTT الشهري بحجم حقيقي (150 طفل × 8 أنشطة × 9 أشهر): تغيير فلتر الأشهر يجب ألا يتراكم
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch(), pg = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
const log = (m, ok) => console.log(ok ? 'ok  ' : 'FAIL', m);
await pg.goto('http://localhost:8765/'); await pg.waitForSelector('#nav'); await pg.click('[data-act=newProject]'); await pg.waitForTimeout(300);
await pg.evaluate(() => { const d = window.__nawa.db, p = d.projects[0]; d.centers.push({ id: 'cz', name: 'الزيتونة' });
  for (let a = 0; a < 8; a++) p.activities.push({ id: 'a' + a, name: 'نشاط ' + a, cat: 'تعليم', nature: 'دورة' });
  for (let i = 0; i < 150; i++) d.beneficiaries.push({ id: 'k' + i, name: 'طفل ' + i + ' تجربة', sex: i % 2 ? 'M' : 'F', age: 9 });
  let n = 0; for (let m = 1; m <= 9; m++) for (let a = 0; a < 8; a++) for (let j = 0; j < 12; j++) d.sessions.push({ id: 's' + n++, projectId: p.id, activityId: 'a' + a, centerId: 'cz', mode: 'roll', grp: 'أبج'[j % 3], date: `2026-0${m}-${String(1 + j * 2).padStart(2, '0')}`, attendance: Array.from({ length: 12 }, (_, k) => 'k' + ((j * 7 + k * 13 + a) % 150)) }); });
await pg.click('a[data-go=bnf]'); await pg.waitForTimeout(300);
let t = Date.now(); await pg.click('[data-act=bTab][data-t=m]'); await pg.waitForSelector('.mtab'); log(`فتح التبويب ${Date.now() - t}ms`, Date.now() - t < 2500);
const times = []; for (const m of ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08']) {
  t = Date.now(); await pg.fill('#mo-from', m); await pg.locator('#mo-from').dispatchEvent('change'); await pg.fill('#mo-to', m); await pg.locator('#mo-to').dispatchEvent('change'); await pg.waitForTimeout(0); await pg.evaluate(() => new Promise((r) => requestAnimationFrame(() => r()))); times.push(Date.now() - t); }
console.log('أزمنة تغيير الشهر:', times.join(', '));
log('لا تراكم (آخر تغيير ليس أبطأ بكثير من الأول)', times[5] < Math.max(times[0] * 2.5, 400));
t = Date.now(); await pg.fill('#mo-from', ''); await pg.locator('#mo-from').dispatchEvent('change'); await pg.fill('#mo-to', ''); await pg.locator('#mo-to').dispatchEvent('change'); await pg.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
log(`كامل المدة (${await pg.locator('.mtab tbody tr').count()} صف) ${Date.now() - t}ms`, Date.now() - t < 2500);
await b.close();
