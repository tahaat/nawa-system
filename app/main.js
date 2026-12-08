import Chart from 'chart.js/auto';
import { pager } from './pager.js';
import { db, ui, sync, saveHandle, load, save, project, backupJSON, restoreJSON } from './store.js';
import { createSync } from '../core/sync.js';
import { createFolderSync } from '../core/sync-folder.js';
import { dirFromHandle, folderSupported } from './fsdir.js';
import { TEMPLATES, allForms, buildForm, xlsformBuffer } from '../core/forms.js';
import { ask, askText } from './dialogs.js';
import { initBuilder, builderCard } from './form-builder.js';
import { importResponses, computeOutcomes } from '../core/outcomes.js';
import { france } from './sim_france.js';
import { giz, gizExtras, GIZ_ID } from './giz.js';
import { vPlan, initPlan } from './plan-view.js';
import { renderBrand, brandHtml, showSplash } from './brand.js';
import { tr, getLang, toggleLang, applyDoc } from './i18n.js';
import { initCopy } from './copy-card.js';
import { vGloss, initGloss, glossActions } from './gloss-view.js';
import { loadGlossary } from './glossary.js';
import { vSettings, initSettings, settingsActions } from './settings-view.js';
import { loadConfig } from '../core/settings.js';
import { setPrintCfg } from './sheet-pdf.js';
import { ROLE_AR, initUsers, vUsers, wireUsers, usersActions, showLogin, loginCall, wipeLocal } from './users-view.js';
import { DTYPES } from '../core/sheets.js';
import { backfillEnrollments } from '../core/enroll.js';
import { assignFolders, folderOf } from '../core/share.js';
import { setFolderMap } from '../core/sync-folder.js';
import { initTeam, teamCard, teamActions, loadTeam } from './team-view.js';
import { initMobileUx } from './mobile-ux.js';
import { initUx } from './ux.js';
import { initBackup, wireBackup, backupCard, backupActions, autoBackup } from './backup.js';
import { initUsage, usageChip, refreshUsage, usageActions } from './usage.js';
import { initIdentity, idChip, renderWho, identityActions } from './identity.js';
import { DEV_ROLES } from '../core/roles.js';
import { initDevRole, devMe, ensureRole, revalidate, roleActions, pinsCard, roleChip, canManage } from './devrole.js';
import { kvGet, kvSet } from './store.js';
import { initOffline, offlineCard, offlineActions } from './offline.js';
import { vBnf, initBnf, bnfActions, bnfAuto, restoreBnf } from './bnf-view.js';
import { initPlaceholders, icon, getTheme, toggleTheme, initTheme, initHints, openPanel, closePanel, hintsHtml } from './ui-tools.js';
import { vSheets, initSheets, openSheet, sheetAuto, restoreSheet } from './sheets-view.js';
import { loadDrafts, putDraft, delDraft, getDraft, draftsCard, draftsOf, draftCount, draftRows, newDraftId, TYPES as DTYPES_D } from './drafts.js';
import { openOp } from './ops-view.js';
import { initFix, fixActions, render as fixRender, start as fixStart, end as fixEnd, issuesOf, HOW, resolve as fixResolve, active as fixActive } from './fix.js';
import { vOps, initOps, opsAuto, restoreOp } from './ops-view.js';
import { commitSheet } from '../core/sheets.js';
import { purgeDemo, uid, GROUPS, AGE_BANDS, ageAt, bandOf, iso } from '../core/model.js';
import { dashboard, sttRows, sessionCats, sumCats, context } from '../core/aggregate.js';
import { validateEntry, reconcile } from '../core/validate.js';
import { filterSessions, summarize, emptyF, isActiveF } from '../core/sessquery.js';
import { exportPTT } from '../core/ptt-export.js';
import { exportSTT, exportBTT, exportSummary } from '../core/xlsx-export.js';
import { catsOf } from '../core/btt.js';
import ExcelJS from 'exceljs';
import logoUrl from './logo.png?inline';
import pttTemplate from '../assets/ptt.xlsx?inline';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const view = () => $('#view');
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; setTimeout(() => (t.style.display = 'none'), 3500); };
const ROUTES = { dash: ['لوحة القيادة', vDash], sheets: ['كشوفات الحضور (إدخال)', vSheets], sessions: ['الجلسات (STT)', vSessions], ops: ['الإنجاز التشغيلي', vOps], bnf: ['المستفيدون (BTT)', vBnf], projects: ['المشاريع (PTT)', vProjects], plan: ['ملف PTT الكامل', vPlan], centers: ['المراكز', vCenters], check: ['التحقق والتكامل', vCheck], surveys: ['الاستبيانات (KoBo)', vSurveys], users: ['المستخدمون والصلاحيات', vUsers], cloud: ['السحابة والمزامنة', vCloud], export: ['التصدير والنسخ', vExport], settings: ['القوائم والإعدادات', vSettings], gloss: ['الترجمة', vGloss] };
const me = () => sync.cfg.me || devMe();
const allowed = (r) => { const p = me()?.policy; if (r === 'users') return !!p?.manageUsers; return !p || p.routes === '*' || p.routes.includes(r); };
const myCenters = () => { const x = me(); return x?.role === 'coordinator' || x?.policy?.write?.sessions === 'own' ? db.centers.filter((c) => x.centers.includes(c.id)) : db.centers; };
function chartTheme() { const d = getTheme() === 'dark', cs = getComputedStyle(document.documentElement); Chart.defaults.color = d ? '#d8cac6' : '#4a3f3f'; Chart.defaults.borderColor = d ? 'rgba(255,235,225,.12)' : 'rgba(0,0,0,.08)'; Chart.defaults.font.family = 'Tajawal'; Chart.defaults.elements.arc.borderColor = cs.getPropertyValue('--card').trim() || '#fff'; }
let sf = emptyF();   // فلتر سجل الجلسات
let route = 'dash', charts = [], sess = { mode: 'roll', att: new Set(), q: '', bands: false };

// الإشعارات: أخطاء وتحذيرات التحقق والتكامل (مجمَّعة بالنص)
function notes() { const m = new Map(); for (const i of [...reconcile(db), ...validateEntry(db)]) { if (i.level !== 'error' && i.level !== 'warn') continue; const k = i.level + i.msg; const e = m.get(k) || { ...i, n: 0 }; e.n++; m.set(k, e); } return [...m.values()].sort((a, b) => (a.level === 'error' ? 0 : 1) - (b.level === 'error' ? 0 : 1)); }
const ENTRY_TABS = ['sheets', 'sessions', 'surveys', 'cloud'];
const entryMode = () => { try { return me()?.role === 'facilitator' || localStorage.getItem('nawa.entry') === '1'; } catch { return me()?.role === 'facilitator'; } };
function entryUI() {
  const on = entryMode(); document.body.classList.toggle('entry', on); let tb = $('#tabbar');
  if (!on) { tb?.remove(); return; } if (!tb) { tb = document.createElement('nav'); tb.id = 'tabbar'; document.body.append(tb); }
  tb.innerHTML = ENTRY_TABS.filter(allowed).map((k) => `<a data-go="${k}" class="${k === route ? 'on' : ''}">${{ sheets: 'كشوف الحضور', sessions: 'الجلسات', surveys: 'الاستبيانات', cloud: 'المزامنة' }[k]}</a>`).join('');
}
function nav() {
  entryUI(); renderBrand();
  $('#nav').innerHTML = Object.entries(ROUTES).filter(([k]) => allowed(k)).map(([k, [t]]) => `<a data-go="${k}" class="${k === route ? 'on' : ''}">${t}</a>`).join('');
  const opts = db.projects.map((p) => `<option value="${p.id}" ${p.id === ui.projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  if (!$('#sidefab')) { const b = document.createElement('button'); b.id = 'sidefab'; b.className = 'sec ic'; b.dataset.act = 'side'; b.title = 'إظهار/إخفاء الشريط الجانبي'; b.setAttribute('aria-label', b.title); document.body.appendChild(b); }
  $('#sidefab').innerHTML = icon('menu'); renderWho(); setTimeout(refreshUsage, 400); requestAnimationFrame(fitSide); if (!window.__bk) { window.__bk = 1; setTimeout(autoBackup, 5000); } setTimeout(fitSide, 600);
  $('#top').innerHTML = `<div class="tl"><button class="sec ic sidetog" data-act="side" title="إظهار/إخفاء الشريط الجانبي" aria-label="إظهار/إخفاء الشريط الجانبي">${icon('menu')}</button><h1>${ROUTES[route][0]}</h1></div><div class="tools">${idChip() || roleChip()}<label>المشروع<select id="pj">${opts || '<option>— لا مشاريع —</option>'}</select></label>
    ${usageChip()}<button class="sec ic" data-act="bell" title="الإشعارات" aria-label="الإشعارات">${icon('bell')}${notes().length ? `<b class="dot">${notes().length}</b>` : ''}</button>
    <button class="sec ic" data-act="drafts" title="المسودات" aria-label="المسودات">${icon('clip')}${draftCount(ui.projectId) ? `<b class="dot">${draftCount(ui.projectId)}</b>` : ''}</button>
    <button class="sec ic" data-act="hints" title="التلميحات" aria-label="التلميحات">${icon('hint')}</button>
    <button class="sec ic" data-act="theme" title="الوضع المظلم / الفاتح" aria-label="الوضع المظلم / الفاتح">${icon(getTheme() === 'dark' ? 'sun' : 'moon')}</button>
    <button class="sec lang" data-act="lang" title="Language / اللغة">${getLang() === 'en' ? 'العربية' : 'English'}</button></div>`;
}
function fitSide() { const a = document.querySelector('aside'); if (!a || innerWidth <= 800) { document.body.classList.remove('sidetall'); a && (a.style.top = ''); return; } document.body.classList.remove('sidetall'); a.style.top = ''; if (a.scrollHeight > innerHeight - 24) { document.body.classList.add('sidetall'); a.style.top = Math.min(12, innerHeight - a.scrollHeight - 12) + 'px'; } }   // أطول من الشاشة: يلتصق أسفله عند النزول فيبقى عائمًا بلا تمرير داخلي
window.addEventListener('resize', () => fitSide());
function autoAll(clear = false) { const a = [sheetAuto(clear), sessAuto(clear), opsAuto(clear), bnfAuto(clear)]; return a.some(Boolean); }
function go(r) { chartTheme(); { const hp = document.getElementById('hintpop'); if (hp) hp.style.display = 'none'; } if (!allowed(r)) r = Object.keys(ROUTES).find(allowed) || 'dash'; if (r !== route && autoAll(true)) toast('حُفظ عملك غير المكتمل كمسودة'); route = r; charts.forEach((c) => c.destroy()); charts = []; nav(); ROUTES[r][1](); if (fixActive()) { if (r === 'check') fixEnd(false); else fixRender(); } }
const rerender = () => go(route);
const grpOf = (t) => { const f = (a) => { const m = new Map(); for (const i of a) { if (ckf !== 'all' && i.level !== ckf) continue; const k = i.level + i.code + i.msg; const e = m.get(k) || { ...i, items: [] }; e.items.push(i); m.set(k, e); } return [...m.values()].sort((a, b) => ['error', 'warn', 'info'].indexOf(a.level) - ['error', 'warn', 'info'].indexOf(b.level)); }; return f(t.dataset.s === 'r' ? reconcile(db) : validateEntry(db))[+t.dataset.k]; };
function openSession(id) { const x = db.sessions.find((r) => r.id === id); if (!x || x.sheetId) return false; ui.projectId = x.projectId; Object.assign(sess, { editId: id, act: x.activityId, center: x.centerId, date: x.date, educator: x.educator || '', grp: x.grp || '', units: x.units || 1, notes: x.notes || '', mode: x.mode, att: new Set(x.attendance || []), counts: x.counts || null, bands: !!x.bandCounts, bandCounts: x.bandCounts || null }); vSessions(); scrollTo({ top: 0 }); return true; }

document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('a.kpi')) e.target.click(); });
document.addEventListener('click', async (e) => {
  if (innerWidth > 800 && innerWidth <= 1100 && !document.body.classList.contains('nonav') && !e.target.closest('aside,#sidefab')) document.body.classList.add('nonav');
  const t = e.target.closest('[data-go],[data-act]'); if (!t) return;
  if (t.dataset.go) { if (t.closest('#nav') && innerWidth > 800 && innerWidth <= 1100) document.body.classList.add('nonav'); return go(t.dataset.go); }
  const f = actions[t.dataset.act]; if (f) { try { await f(t, e); } catch (err) { console.error(err); toast('خطأ: ' + err.message); } }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'pj') { autoAll(true); ui.projectId = e.target.value; save(); rerender(); }
  const b = e.target.dataset?.bind; if (b) bind(e.target);
});
function bind(el) { // data-bind="list|idx|field"  أو "obj|field"
  const [a, b, c] = el.dataset.bind.split('|'); const p = project(); let tgt, key;
  if (c !== undefined) { tgt = p[a][+b]; key = c; } else { tgt = a === 'p' ? p : p[a]; key = b; }
  let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : +el.value) : el.multiple ? [...el.selectedOptions].map((o) => o.value) : el.value;
  tgt[key] = v; save(); if (el.dataset.re) rerender();
}

// ======================= لوحة القيادة =======================
const kpi = (to, ic, val, label, src, cls = '') => `<a class="card kpi ${cls}" data-go="${to}" tabindex="0" role="link" data-tip="${src}"><div class="kh"><span class="ki">${icon(ic)}</span><b>${val}</b></div><span class="kl">${label}</span></a>`;
// ---- ضبط كل بطاقة بمفردها: مقياس المحور العمودي، محور ثانٍ، ارتفاع، شفافية، فترة (يُحفظ في المتصفح) ----
const NARROW = () => window.innerWidth < 600;
let _nw = NARROW(); window.addEventListener('resize', () => { clearTimeout(window.__rz); window.__rz = setTimeout(() => { if (NARROW() !== _nw) { _nw = NARROW(); if (route === 'dash') rerender(); } }, 250); });
const CS_DEF = { max: '', min: '', log: false, y2: false, max2: '', h: '', alpha: 55, per: 'all' };
const csAll = () => { try { return JSON.parse(localStorage.getItem('nawa.cards') || '{}'); } catch { return {}; } };
const csGet = (id) => ({ ...CS_DEF, ...(csAll()[id] || {}) });
const csSet = (id, v) => { const a = csAll(); a[id] = { ...(a[id] || {}), ...v }; try { localStorage.setItem('nawa.cards', JSON.stringify(a)); } catch { /* خاص */ } };
function perRange(per) {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  if (per === '30') return [iso(new Date(now.getTime() - 29 * 864e5)), iso(now)];
  if (per === 'month') return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))];
  if (per === 'quarter') { const q = Math.floor(m / 3) * 3; return [iso(new Date(y, q, 1)), iso(new Date(y, q + 3, 0))]; }
  return ['', ''];
}
const CARD_TITLES = { c1: 'الحضور حسب الجنس والإعاقة', c2: 'الأنشطة: المنفذ مقابل المخطط', c3: 'الجلسات والحضور شهريًا', c4: 'الفئات العمرية', c5: 'الحضور حسب المركز', c6: 'الحضور حسب الفئة المستهدفة' };
const AXIS_CARDS = ['c2', 'c3', 'c4', 'c5'];
const cardBox = (id, title, extra = '') => { const c = csGet(id); return `<div class="card cc" data-cid="${id}" style="--ca:${c.alpha}"><h3>${title}<button class="cg" data-act="cardset" data-c="${id}" title="ضبط هذه البطاقة (المقياس، الارتفاع، الشفافية، الفترة)" aria-label="ضبط هذه البطاقة"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button></h3>${extra}<div class="cw" style="${c.h ? `height:${+c.h}px` : ''}"><canvas id="${id}"></canvas></div></div>`; };
function cardPanel(id) {
  const c = csGet(id), ax = AXIS_CARDS.includes(id), two = ['c2', 'c3', 'c5'].includes(id);
  const num = (k, ph = 'تلقائي') => `<input type="number" data-cs="${k}" value="${c[k]}" placeholder="${ph}" style="width:110px">`;
  return `<h3>ضبط البطاقة: ${CARD_TITLES[id]}</h3><div class="row" style="flex-direction:column;align-items:stretch;gap:10px">
  ${ax ? `<div class="row"><label>أعلى قيمة للمحور العمودي${num('max')}</label><label>أدنى قيمة${num('min')}</label></div>
  <label>نوع المقياس<select data-cs="log"><option value="" ${c.log ? '' : 'selected'}>خطي (عادي)</option><option value="1" ${c.log ? 'selected' : ''}>لوغاريتمي (يُظهر القيم الصغيرة بجانب الكبيرة)</option></select></label>` : ''}
  ${two ? `<label class="chk"><input type="checkbox" data-cs="y2" ${c.y2 ? 'checked' : ''}> محور ثانٍ مستقل للسلسلة الثانية (يظهر على الجانب الآخر)</label>${c.y2 ? `<label>أعلى قيمة للمحور الثاني${num('max2')}</label>` : ''}` : ''}
  <div class="row"><label>ارتفاع البطاقة (بكسل)${num('h', 'تلقائي')}</label><label>الفترة<select data-cs="per">${[['all', 'كل المشروع'], ['30', 'آخر 30 يومًا'], ['month', 'هذا الشهر'], ['quarter', 'هذا الربع']].map(([k, t]) => `<option value="${k}" ${c.per === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
  <div><div class="small">شفافية البطاقة: <b id="cav">${c.alpha}</b>% معتمة</div><input type="range" min="15" max="100" step="5" value="${c.alpha}" data-cs="alpha" style="width:100%"></div>
  <p class="small" style="margin:0">${ax ? 'مثال: إن كانت أعلى قيمة 3000 وقيمة أخرى 5 فاستخدم المقياس اللوغاريتمي، أو محوراً ثانياً للسلسلة الأصغر، أو خفّض «أعلى قيمة». ' : ''}الفترة تُطبَّق على الجلسات والحضور (STT) في هذه البطاقة فقط.</p>
  <p><button class="sec" data-act="cardReset" data-c="${id}">إعادة ضبط هذه البطاقة</button></p></div>`;
}
function vDash() {
  charts.forEach((c) => c.destroy()); charts = [];
  const p = project(); if (!p) return empty();
  const d = dashboard(p, db), rec = reconcile(db).filter((x) => x.level === 'error'), val = validateEntry(db);
  const nErr = val.filter((x) => x.level === 'error').length;
  view().innerHTML = `<div class="dash">
  <div class="kpis">
    ${kpi('sessions', 'cal', d.sessions, 'جلسة منفذة', 'المصدر: الجلسات (STT) وكشوفات الحضور')}
    ${kpi('sessions', 'clip', d.attendance, 'إجمالي الحضور', 'المصدر: الجلسات (STT) وكشوفات الحضور')}
    ${kpi('bnf', 'users', d.directCount, 'مستفيد مباشر (حسب تعريف المشروع)', 'المصدر: سجل المستفيدين (BTT) وتعريف المشروع', 'gold')}
    ${kpi('sheets', 'idcard', d.uniqueRolled, 'أفراد فريدون بكشف الأسماء', 'المصدر: كشوفات الحضور بالأسماء', 'gold')}
    ${kpi('check', rec.length + nErr ? 'alert' : 'shield', rec.length + nErr ? rec.length + nErr : '✔', rec.length + nErr ? 'ملاحظات تحتاج معالجة (انظر التحقق)' : 'الأدوات الثلاث متطابقة', 'المصدر: التحقق والتكامل')}
  </div>
  ${d.unclassified ? `<div class="card"><span class="badge b-warn">تنبيه</span> ${d.unclassified} مشارك بلا فئة عمرية (جلسات بالأعداد دون توزيع عمري) لا يدخلون في جدول الفئات العمرية.</div>` : ''}
  ${outcomeBlock(p)}
  <div class="grid g2">
    ${cardBox('c1', 'الحضور حسب الجنس والإعاقة')}
    ${cardBox('c2', 'الأنشطة: المنفذ مقابل المخطط')}
    ${cardBox('c3', 'الجلسات والحضور شهريًا')}
    ${cardBox('c4', 'الفئات العمرية', '<p class="small" style="margin:0">الأحمر: أفراد فريدون لكل ربع وبند (جلسات الأسماء). الذهبي: مشاركات جلسات الأعداد (غير فريدة).</p>')}
    ${cardBox('c5', 'الحضور حسب المركز')}
    ${cardBox('c6', 'الحضور حسب الفئة المستهدفة')}
  </div></div>`;
  const RED = '#A21008', GOLD = '#E6A901', PINK = '#FF9798', DK = getTheme() === 'dark' ? '#d98a82' : '#5b0a05', GR = '#9a8f8f';
  const dCache = {}, dFor = (per) => dCache[per] || (dCache[per] = per === 'all' ? d : (() => { const [f, t] = perRange(per); return dashboard(p, { ...db, sessions: db.sessions.filter((x) => x.date >= f && x.date <= t) }); })());
  const mk = (id, cfg) => {
    const cs = csGet(id); if (cfg.data) { if (cfg.data.labels) cfg.data.labels = cfg.data.labels.map(tr); (cfg.data.datasets || []).forEach((ds) => { if (ds.label) ds.label = tr(ds.label); }); }
    let scales = {};
    if (cfg.type !== 'doughnut') {
      const y = { beginAtZero: true }; if (cs.max !== '' && cs.max != null) y.max = +cs.max; if (cs.min !== '' && cs.min != null) { y.min = +cs.min; y.beginAtZero = false; }
      if (cs.log) { y.type = 'logarithmic'; y.beginAtZero = false; if (y.min == null || y.min <= 0) delete y.min; }
      scales = { x: { ticks: NARROW() ? { font: { family: 'Tajawal', size: 11 }, maxRotation: 55, autoSkip: true, callback(v) { const l = String(this.getLabelForValue(v)); return l.length > 11 ? l.slice(0, 10) + '…' : l; } } : { font: { family: 'Tajawal', size: 14 } } }, y };
      if (cs.y2 && cfg.data.datasets[1]) { cfg.data.datasets[1].yAxisID = 'y2'; scales.y2 = { position: 'right', beginAtZero: true, grid: { drawOnChartArea: false }, ...(cs.max2 !== '' && cs.max2 != null ? { max: +cs.max2 } : {}), ...(cs.log ? { type: 'logarithmic', beginAtZero: false } : {}) }; }
      // قيم متباعدة جدًا: نبّه على أيقونة الضبط
      const vals = cfg.data.datasets.flatMap((ds) => ds.data).filter((v) => v > 0); if (vals.length > 1 && Math.max(...vals) / Math.min(...vals) >= 40 && !cs.log && !cs.y2 && cs.max === '') document.querySelector(`[data-cid=${id}] .cg`)?.classList.add('warn');
    }
    let ix = {}, ar = null;
    if (NARROW() && cfg.type === 'bar' && !cs.h && !cs.log && !cs.y2 && (cfg.data.labels || []).length > 3) { // جوال: أعمدة أفقية بأسماء مقروءة
      const n = cfg.data.labels.length, ns = cfg.data.datasets.length, w = $('#' + id).parentElement.clientWidth || 340; ix = { indexAxis: 'y' }; ar = w / Math.max(260, n * (ns * 15 + 14) + 70);
      scales = { x: { beginAtZero: true, ...(scales.y?.max != null ? { max: scales.y.max } : {}) }, y: { ticks: { font: { family: 'Tajawal', size: 12 }, autoSkip: false, callback(v) { const l = String(this.getLabelForValue(v)); return l.length > 24 ? l.slice(0, 23) + '…' : l; } } } };
    }
    const c = new Chart($('#' + id), { ...cfg, options: { ...ix, responsive: true, maintainAspectRatio: !cs.h, ...(NARROW() ? { aspectRatio: ar || (cfg.type === 'doughnut' ? 0.95 : 1.05) } : {}), plugins: { legend: { position: NARROW() && cfg.type === 'doughnut' ? 'bottom' : 'top', labels: { boxWidth: NARROW() ? 18 : 40, font: { family: 'Tajawal', size: NARROW() ? 12 : 15 } } } }, scales }, data: cfg.data }); charts.push(c);
  };
  { const d = dFor(csGet('c1').per); mk('c1', { type: 'doughnut', data: { labels: ['ذكور', 'إناث', 'ذكور (إعاقة)', 'إناث (إعاقة)'], datasets: [{ data: [d.cats.M, d.cats.F, d.cats.CWD_M, d.cats.CWD_F], backgroundColor: [RED, PINK, GOLD, DK] }] } }); }
  { const d = dFor(csGet('c2').per), an = Object.keys(d.byAct);
    mk('c2', { type: 'bar', data: { labels: an, datasets: [{ label: 'منفذ', data: an.map((k) => d.byAct[k].sessions), backgroundColor: RED }, { label: 'مخطط', data: an.map((k) => d.byAct[k].planned), backgroundColor: GOLD }] } }); }
  { const d = dFor(csGet('c3').per), ml = Array.from({ length: 12 }, (_, i) => { const x = new Date(Date.UTC(+p.start.slice(0, 4), +p.start.slice(5, 7) - 1 + i, 1)); return x.toISOString().slice(0, 7); });
    mk('c3', { type: 'line', data: { labels: ml, datasets: [{ label: 'الحضور', data: d.byMonth.map((m) => m.att), borderColor: RED, backgroundColor: RED }, { label: 'الجلسات', data: d.byMonth.map((m) => m.sessions), borderColor: GOLD, backgroundColor: GOLD }] } }); }
  { const d = dFor(csGet('c4').per);
    mk('c4', { type: 'bar', data: { labels: AGE_BANDS.map((b) => b.key), datasets: [{ label: 'أفراد فريدون (أسماء)', data: d.byBand.map((n, i) => n - d.byBandCounts[i]), backgroundColor: PINK, borderColor: RED, borderWidth: 1 }, { label: 'مشاركات (أعداد)', data: d.byBandCounts, backgroundColor: GOLD, borderColor: GOLD, borderWidth: 1 }] } }); }
  { const d = dFor(csGet('c5').per), cn = Object.keys(d.byCenter);
    mk('c5', { type: 'bar', data: { labels: cn, datasets: [{ label: 'الحضور', data: cn.map((k) => d.byCenter[k].att), backgroundColor: RED }, { label: 'الجلسات', data: cn.map((k) => d.byCenter[k].sessions), backgroundColor: GOLD }] } }); }
  { const d = dFor(csGet('c6').per), gk = Object.keys(d.byGroup);
    mk('c6', { type: 'doughnut', data: { labels: gk.map((k) => GROUPS[k] || k), datasets: [{ data: gk.map((k) => d.byGroup[k]), backgroundColor: [RED, GOLD, PINK, DK, GR] }] } }); }
}
function outcomeBlock(p) {
  const os = computeOutcomes(p, db); if (!os.length) return '';
  const pct = (n, d) => (d ? Math.round((100 * n) / d) + '%' : '—');
  return `<div class="card"><h3>مؤشرات النتائج (من الاستبيانات)</h3><table><tr><th>المؤشر</th><th>ذكور</th><th>إناث</th><th>ذكور (إعاقة)</th><th>إناث (إعاقة)</th><th>الإجمالي</th></tr>${os.map((o) => { const N = { M: 0, F: 0, CWD_M: 0, CWD_F: 0 }, D = { ...N }; o.quarters.forEach((q) => Object.keys(N).forEach((k) => { N[k] += q.N[k]; D[k] += q.D[k]; })); const tn = Object.values(N).reduce((a, b) => a + b, 0), td = Object.values(D).reduce((a, b) => a + b, 0);
    return `<tr><td>${esc(o.ind.name)}${o.issues.length ? ` <span class="badge b-warn" title="${esc(o.issues.slice(0, 5).join(' | '))}">${o.issues.length}</span>` : ''}</td>${['M', 'F', 'CWD_M', 'CWD_F'].map((k) => `<td>${N[k]}/${D[k]} (${pct(N[k], D[k])})</td>`).join('')}<td><b>${tn}/${td} (${pct(tn, td)})</b></td></tr>`; }).join('')}</table></div>`;
}
const hasDemo = () => ['projects', 'centers', 'beneficiaries', 'sessions', 'surveyResponses', 'sheets'].some((k) => db[k].some((r) => r.demo));
const empty = () => (view().innerHTML = `<div class="card"><h2>ابدأ</h2><p>لا يوجد مشروع بعد.</p><button data-act="newProject">إنشاء مشروع</button> <button class="sec" data-act="demo">تحميل مشروع تجريبي</button> <button class="sec" data-act="demoGiz">تحميل مشروع GIZ النموذجي</button></div>`);

// ======================= المشاريع =======================
const sel = (opts, v) => opts.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('');
function vProjects() {
  const p = project(); if (!p) return empty();
  const iv = p.interventions.map((i) => [i.id, `${i.result} — ${i.name}`]);
  view().innerHTML = `
  <div class="card row"><button data-act="newProject">+ مشروع جديد</button><button class="sec" data-act="demo">مشروع تجريبي</button><button class="sec" data-act="demoGiz">مشروع GIZ النموذجي</button>${hasDemo() ? '<button class="x" data-act="purgeDemo">مسح بيانات المحاكاة كلها</button>' : ''}<button class="sec" data-act="delProject">حذف هذا المشروع</button></div>
  <div class="card"><h2>بيانات المشروع</h2>${portalLink(p)}<div class="row">
    <label>الاسم بالإنجليزية (اختياري)<input data-bind="p|nameEn" dir="ltr" value="${esc(p.nameEn || '')}" placeholder="Project name in English"></label><label>الاسم<input data-bind="p|name" value="${esc(p.name)}" style="width:280px"></label>
    <label>الممول<input data-bind="p|donor" value="${esc(p.donor)}"></label>
    <label>البداية<input type="date" data-bind="p|start" value="${p.start}" data-re="1"></label>
    <label>النهاية<input type="date" data-bind="p|end" value="${p.end}"></label></div>
    <p class="small">قالب PTT يغطي 12 شهرًا من تاريخ البداية؛ الجلسات خارجها تظهر في النظام ولا تظهر في الملف المصدَّر.</p>
    <h3>تعريف «المستفيد المباشر»</h3><div class="row">
      <label>الطريقة<select data-bind="directRule|mode" data-re="1">${sel([['once', 'حضور جلسة واحدة'], ['threshold', 'حد أدنى للحضور / نسبة'], ['manual', 'يدوي (تحديد من السجل)']], p.directRule?.mode)}</select></label>
      ${p.directRule?.mode === 'threshold' ? `<label>أقل عدد جلسات<input type="number" min="1" data-bind="directRule|minSessions" value="${p.directRule.minSessions ?? 1}" style="width:90px"></label><label>أو نسبة % من جلسات النشاط<input type="number" min="0" max="100" data-bind="directRule|minPct" value="${p.directRule.minPct ?? 0}" style="width:90px"></label>` : ''}</div></div>
  <div class="card"><h2>بنود تفصيل المستفيدين (حتى 5)</h2><p class="small">كل بند يظهر كصف في جدول «Beneficiaries Breakdown».</p>
  <table><tr><th>النتيجة</th><th>اسم البند</th><th>English</th><th>الفئة</th><th></th></tr>${p.interventions.map((i, k) => `<tr>
    <td><select data-bind="interventions|${k}|result">${sel(['R1', 'R2', 'R3'].map((x) => [x, x]), i.result)}</select></td>
    <td><input data-bind="interventions|${k}|name" value="${esc(i.name)}" style="width:100%"></td><td><input data-bind="interventions|${k}|en" dir="ltr" value="${esc(i.en || '')}" placeholder="English" style="width:100%"></td>
    <td><select data-bind="interventions|${k}|group">${sel(Object.entries(GROUPS), i.group)}</select></td>
    <td><button class="x" data-act="delIv" data-i="${k}">حذف</button></td></tr>`).join('')}</table>
  <button class="sec" data-act="addIv" ${p.interventions.length >= 5 ? 'disabled' : ''}>+ بند</button></div>
  <div class="card"><h2>الأنشطة</h2>
  <div class="row"><label>تصنيفات الأنشطة في هذا المشروع (مفصولة بفاصلة)<input id="pcats" value="${esc(catsOf(p).join('، '))}" style="width:340px"></label><span class="small">تظهر كصف «التصنيف» في أداة BTT الشهرية. «المادة» تجمع المستويات تحت عنوان واحد (مثلًا: لغة عربية ← مستوى أول/ثاني/ثالث).</span></div>
  <datalist id="subjl">${[...new Set(p.activities.map((a) => a.subject).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
  <div class="tw"><table><tr><th>النشاط</th><th>English</th><th>التصنيف</th><th>الطبيعة</th><th>المادة</th><th>النوع (STT)</th><th>البند</th><th>الفئة</th><th>عمر من</th><th>إلى</th><th>جلسات/وحدات مخططة</th><th>أشهر الخطة (من–إلى)</th><th>تشغيلي</th><th></th></tr>${p.activities.map((a, k) => `<tr>
    <td><input data-bind="activities|${k}|name" value="${esc(a.name)}"></td><td><input data-bind="activities|${k}|en" dir="ltr" value="${esc(a.en || '')}" placeholder="English" style="width:170px"></td><td><select data-bind="activities|${k}|cat"><option value="">—</option>${sel(catsOf(p).map((x) => [x, x]), a.cat)}${a.cat && !catsOf(p).includes(a.cat) ? `<option selected>${esc(a.cat)}</option>` : ''}</select></td>
    <td><select data-bind="activities|${k}|nature"><option value="">—</option>${sel([['نشاط', 'نشاط'], ['دورة', 'دورة']], a.nature)}</select></td>
    <td><input data-bind="activities|${k}|subject" list="subjl" value="${esc(a.subject || '')}" placeholder="اختياري" style="width:110px"></td><td><input data-bind="activities|${k}|type" value="${esc(a.type)}" style="width:100px"></td>
    <td><select data-bind="activities|${k}|interventionId">${sel(iv, a.interventionId)}</select></td>
    <td><select data-bind="activities|${k}|group">${sel(Object.entries(GROUPS), a.group)}</select></td>
    <td><input type="number" style="width:60px" data-bind="activities|${k}|ageMin" value="${a.ageMin ?? ''}"></td><td><input type="number" style="width:60px" data-bind="activities|${k}|ageMax" value="${a.ageMax ?? ''}"></td>
    <td><input type="number" style="width:80px" data-bind="activities|${k}|plannedSessions" value="${a.plannedSessions ?? ''}"></td>
    <td>${planMonths(a, k)}</td><td title="نشاط بلا حضور (تدقيق، صيانة، مشتريات…)"><input type="checkbox" data-bind="activities|${k}|ops" ${a.ops ? 'checked' : ''}></td><td><button class="x" data-act="delAct" data-i="${k}">حذف</button></td></tr>`).join('')}</table></div>
  <button class="sec" data-act="addAct" ${!p.interventions.length ? 'disabled title="أضف بندًا أولًا"' : ''}>+ نشاط</button></div>
  <div class="card"><h2>مؤشرات المخرجات (Output indicators)</h2><table><tr><th>المخرج</th><th>المؤشر</th><th>English</th><th>الأنشطة المحتسبة</th><th>طريقة العد</th><th></th></tr>${p.outputIndicators.map((o, k) => `<tr>
    <td><select data-bind="outputIndicators|${k}|output">${sel(['output 1', 'output 2', 'output 3'].map((x) => [x, x]), o.output)}</select></td>
    <td><input data-bind="outputIndicators|${k}|name" value="${esc(o.name)}" style="width:100%"></td><td><input data-bind="outputIndicators|${k}|en" dir="ltr" value="${esc(o.en || '')}" placeholder="English" style="width:100%"></td>
    <td><select multiple size="3" data-bind="outputIndicators|${k}|activityIds">${p.activities.map((a) => `<option value="${a.id}" ${o.activityIds.includes(a.id) ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></td>
    <td><select data-bind="outputIndicators|${k}|measure">${sel([['unique', 'أفراد فريدون في الشهر'], ['sessions-attendance', 'مشاركات (كل حضور)'], ['sessions-held', 'عدد الجلسات المنفَّذة (تلقائي)'], ['count', 'عدد منجز (من سجل الإنجاز التشغيلي)']], o.measure)}</select></td>
    <td><button class="x" data-act="delOut" data-i="${k}">حذف</button></td></tr>`).join('')}</table><button class="sec" data-act="addOut">+ مؤشر</button>
  <p class="small">قيود القالب: output 1 = 3 مؤشرات، output 2 = 4، output 3 = 6. المؤشرات العدّية (عدد جلسات/عدد منجز) تُكتب في عمود الفئة الأولى لأن القالب بلا عمود إجمالي؛ اكتب مستهدفها في خانة «ذكور» في تبويب المستهدفات.</p></div>
  <div class="card"><h2>مؤشرات النتائج (Outcome indicators)</h2><p class="small">تُحسب من ردود الاستبيانات وتُكتب في ورقة Outcome indicators (البسط والمقام لكل ربع وفئة).</p>
  <table><tr><th>الصف</th><th>المؤشر</th><th>English</th><th>الاستبيان</th><th>النوع</th><th>الحد (% من الدرجة)</th><th>المرحلة</th><th></th></tr>${(p.outcomeIndicators || []).map((o, k) => `<tr>
    <td><select data-bind="outcomeIndicators|${k}|row">${sel([4, 5, 7, 8, 9, 10, 11, 12].map((x) => [x, x === 4 || x === 5 ? 'هدف عام ' + x : 'نتيجة ' + x]), String(o.row))}</select></td>
    <td><input data-bind="outcomeIndicators|${k}|name" value="${esc(o.name)}" style="width:100%"></td><td><input data-bind="outcomeIndicators|${k}|en" dir="ltr" value="${esc(o.en || '')}" placeholder="English" style="width:100%"></td>
    <td><select data-bind="outcomeIndicators|${k}|formId">${sel(allForms(p).map((t) => [t.id, t.ar]), o.formId)}</select></td>
    <td><select data-bind="outcomeIndicators|${k}|kind" data-re="1">${sel([['threshold', 'نسبة من تجاوز حدًّا'], ['improvement', 'نسبة من تحسّنت درجته (قبلي→بعدي)']], o.kind)}</select></td>
    <td>${o.kind === 'improvement' ? `<input type="number" style="width:70px" data-bind="outcomeIndicators|${k}|minGain" value="${o.minGain ?? 1}" title="أقل مكسب بالدرجات">` : `<input type="number" style="width:70px" data-bind="outcomeIndicators|${k}|valuePct" value="${o.valuePct ?? 70}">`}</td>
    <td><select data-bind="outcomeIndicators|${k}|round">${sel(['endline', 'baseline', 'followup'].map((x) => [x, x]), o.round || 'endline')}</select></td>
    <td><button class="x" data-act="delOutc" data-i="${k}">حذف</button></td></tr>`).join('')}</table><button class="sec" data-act="addOutc">+ مؤشر نتائج</button></div>`;
}
const planMonths = (a, k) => { const m = a.planMonths || [0, 11]; const o = (v) => Array.from({ length: 12 }, (_, i) => `<option value="${i}" ${i === v ? 'selected' : ''}>${i + 1}</option>`).join(''); return `<select class="pm" data-i="${k}" data-w="0">${o(m[0])}</select> – <select class="pm" data-i="${k}" data-w="1">${o(m[1])}</select>`; };
document.addEventListener('change', (e) => { if (e.target.id !== 'pcats') return; const p = project(); if (!p) return; p.categories = e.target.value.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean); save(); rerender(); toast('حُفظت التصنيفات'); });
document.addEventListener('change', (e) => { if (e.target.classList?.contains('pm')) { const a = project().activities[+e.target.dataset.i]; a.planMonths = a.planMonths || [0, 11]; a.planMonths[+e.target.dataset.w] = +e.target.value; save(); } });

document.addEventListener('change', (e) => { if (e.target.id !== 'plink') return; const p = project(); if (!p) return; const v = e.target.value; if (!v) { delete p.portalId; save(); rerender(); return; } const x = (portalProjects || []).find((y) => String(y.portalId) === v); if (!x) return; Object.assign(p, { portalId: x.portalId, name: x.name || p.name, nameEn: x.nameEn || p.nameEn, donor: x.donor || p.donor, ...(x.start ? { start: x.start } : {}), ...(x.end ? { end: x.end } : {}) }); save(); rerender(); toast('رُبط المشروع بالبوابة — تصل التكليفات بعد المزامنة التالية'); });
document.addEventListener('change', (e) => { const id = e.target.dataset?.cen; if (id) { const c = db.centers.find((x) => x.id === id); if (c) { c.en = e.target.value.trim(); if (!c.en) delete c.en; save(); } } });
// ======================= المراكز =======================
// ربط مشروع نسيج بمشروع «سجل المشاريع» في البوابة: الاسم والممول والمدة تأتي من هناك، وتكليفات الموظفين على مشروع البوابة تصير على هذا المشروع
let portalProjects = null;
function portalLink(p) {
  if (!me()?.managed) return '';
  if (!portalProjects) { portalProjects = []; capi('/api/portal/projects').then((r) => { portalProjects = r.projects || []; if (route === 'projects') rerender(); }).catch(() => {}); }
  const used = new Set(db.projects.filter((x) => x.id !== p.id && x.portalId != null).map((x) => x.portalId)), cur = portalProjects.find((x) => x.portalId === p.portalId);
  return `<div class="row"><label>مشروع البوابة (سجل المشاريع)<select id="plink">${['<option value="">— غير مربوط —</option>', ...portalProjects.filter((x) => !used.has(x.portalId)).map((x) => `<option value="${x.portalId}" ${x.portalId === p.portalId ? 'selected' : ''}>${esc(x.name)}${x.donor ? ' — ' + esc(x.donor) : ''}</option>`)].join('')}</select></label>${p.portalId != null ? `<span class="small">${cur ? 'مربوط: الاسم والممول والمدة تُحدَّث من البوابة تلقائيًا.' : 'مربوط بمشروع لم يعد ظاهرًا في سجل البوابة.'}</span>` : '<span class="small">اربطه كي يأخذ اسمه وممولّه ومدته من البوابة، وتصله تكليفات الموظفين المضبوطة هناك.</span>'}</div>`;
}

function vCenters() {
  const M = !!me()?.managed, P = me()?.portal; // المراكز والنقاط من البوابة: للعرض هنا وتُعدَّل هناك
  view().innerHTML = `<div class="card">${M ? `<p class="small">المراكز والنقاط التعليمية تأتي من «بوابة النوى الرقمية» وتُضاف وتُعدَّل هناك (المراكز والنقاط التعليمية)، فتبقى قائمة واحدة لكل الأنظمة.${P ? ` <a href="${esc(P)}/#/center-locations" target="_blank" rel="noopener">فتحها في البوابة</a>` : ''}</p>` : `<div class="row"><label>اسم المركز<input id="cn"></label><button data-act="addCenter">+ إضافة</button></div>`}
  <table><tr><th>المركز</th><th>English</th><th>جلسات</th><th></th></tr>${db.centers.map((c) => { const fp = c.fromPortal; return `<tr><td>${esc(c.name)}${c.kind === 'point' ? ' <span class="badge">نقطة تعليمية</span>' : ''}${fp && c.active === 0 ? ' <span class="badge b-warn">موقوف</span>' : ''}${M && !fp ? ' <span class="badge b-warn">غير مرتبط بالبوابة</span>' : ''}</td><td>${fp ? `<span dir="ltr">${esc(c.en || c.nameEn || '')}</span>` : `<input data-cen="${c.id}" dir="ltr" value="${esc(c.en || '')}" placeholder="English name">`}</td><td>${db.sessions.filter((s) => s.centerId === c.id).length}</td><td>${fp ? '<span class="small">من البوابة</span>' : `<button class="x" data-act="delCenter" data-id="${c.id}">حذف</button>`}</td></tr>`; }).join('')}</table></div>`;
}

// ======================= المستفيدون =======================
// ======================= الجلسات =======================
const sessDirty = () => !sess.editId && !!(sess.att.size || sess.notes?.trim() || (sess.counts && Object.values(sess.counts).some((v) => v)) || (sess.bandCounts && /[1-9]/.test(JSON.stringify(sess.bandCounts))));
const sessSnap = () => { try { sess.rd?.(); } catch { /* الشاشة غير معروضة */ } return { act: sess.act, center: sess.center, date: sess.date, educator: sess.educator, grp: sess.grp, units: sess.units, notes: sess.notes, mode: sess.mode, att: [...sess.att], counts: sess.counts || null, bands: !!sess.bands, bandCounts: sess.bandCounts || null }; };
const sessClear = () => { sess.draftId = null; sess.att = new Set(); sess.counts = null; sess.bandCounts = null; sess.bands = false; sess.notes = ''; sess.grp = ''; };
function sessAuto(clear = false) {
  const pid = sess.pid; let saved = false; if (route === 'sessions') { try { sess.rd?.(); } catch { /* x */ } }
  if (pid && sessDirty()) { const d = sessSnap(), a = db.projects.find((x) => x.id === pid)?.activities.find((x) => x.id === d.act); sess.draftId ||= newDraftId('session'); putDraft({ id: sess.draftId, type: 'session', projectId: pid, title: `جلسة${a ? ' — ' + a.name : ''}${d.date ? ' — ' + d.date : ''}${d.mode === 'roll' ? ` (${d.att.length} حاضر)` : ''}`, data: d }); saved = true; }
  if (clear && saved) sessClear(); return saved;
}
function restoreSess(d) { Object.assign(sess, { editId: null, act: d.act, center: d.center, date: d.date, educator: d.educator || '', grp: d.grp || '', units: d.units || 1, notes: d.notes || '', mode: d.mode, att: new Set(d.att || []), counts: d.counts, bands: !!d.bands, bandCounts: d.bandCounts }); }
function vSessions() {
  const p = project(); if (!p) return empty();
  const cx = context(db), acts = p.activities.filter((x) => !x.ops), a = acts.find((x) => x.id === sess.act) || acts[0]; sess.act = a?.id; sess.pid = p.id;
  const list = db.beneficiaries.filter((b) => !sess.q || b.name.includes(sess.q)).slice(0, 300);
  const today = iso(new Date());
  const allS = db.sessions.filter((s) => s.projectId === p.id).sort((x, y) => y.date.localeCompare(x.date));
  const issues = new Map(), issuesOf = (s) => { let v = issues.get(s.id); if (!v) { v = validateEntry({ ...db, sessions: [s] }).filter((i) => i.ref === s.id || i.ref === s.activityId); issues.set(s.id, v); } return v; };
  const levelOf = (s) => { const v = issuesOf(s); return v.some((i) => i.level === 'error') ? 'error' : v.some((i) => i.level === 'warn') ? 'warn' : 'ok'; };
  const sfList = () => filterSessions(allS, sf, cx, levelOf);
  const sessLog = () => { const L = sfList(), SP = pager('sess-' + p.id, L.length, () => { const e = $('#sesslog'); if (e) e.innerHTML = sessLog(); }, JSON.stringify(sf)), sm = summarize(L, cx);
    return `<p class="small" id="sfsum"><b>${sm.sessions}</b> جلسة${isActiveF(sf) ? ` من ${allS.length}` : ''} · إجمالي الحضور <b>${sm.attendance}</b> · مستفيدون بلا تكرار (كشوف الأسماء) <b>${sm.unique}</b>${sm.blind ? ` · حضور بالأعداد بلا هوية <b>${sm.blind}</b>` : ''}</p>${SP.html()}<div class="tw"><table><tr><th>التاريخ</th><th>النشاط</th><th>المركز</th><th>المنشّط</th><th>النمط</th><th>ذ</th><th>إ</th><th>ذ-إ</th><th>إ-إ</th><th>المجموع</th><th>تحقق</th><th></th></tr>${SP.slice(L).map((s) => { const c = sessionCats(s, cx), v = issuesOf(s), lv = levelOf(s);
    return `<tr><td>${s.date}</td><td>${esc(cx.act.get(s.activityId)?.name)}</td><td>${esc(cx.ctr.get(s.centerId)?.name)}</td><td>${esc(s.educator)}</td><td>${s.mode === 'roll' ? 'أسماء' : 'أعداد'}</td><td>${c.M}</td><td>${c.F}</td><td>${c.CWD_M}</td><td>${c.CWD_F}</td><td><b>${sumCats(c)}</b></td><td><span class="badge b-${lv}" title="${esc(v.map((i) => i.msg).join(' | '))}">${lv === 'ok' ? '✔' : v.length}</span></td><td>${s.sheetId ? `<button class="sec" data-act="openSheetOf" data-id="${s.id}">فتح الكشف</button>` : `<button class="sec" data-act="editSess" data-id="${s.id}">تعديل</button>`} <button class="x" data-act="delSess" data-id="${s.id}">حذف</button></td></tr>`; }).join('') || `<tr><td colspan="12">لا جلسات مطابقة للفلتر</td></tr>`}</table></div>${SP.html()}`; };
  const sfBar = () => `<div class="row" id="sfbar">
    <label>من تاريخ<input type="date" data-sf="from" value="${esc(sf.from)}"></label><label>إلى تاريخ<input type="date" data-sf="to" value="${esc(sf.to)}"></label>
    <label>النشاط<select data-sf="act"><option value="">الكل</option>${acts.map((x) => `<option value="${esc(x.id)}" ${sf.act === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label>المركز<select data-sf="center"><option value="">الكل</option>${db.centers.map((c) => `<option value="${esc(c.id)}" ${sf.center === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <label>المنشّط<input data-sf="edu" list="sfeds" value="${esc(sf.edu)}" placeholder="اسم أو جزء منه" style="width:150px"></label><datalist id="sfeds">${[...new Set(allS.map((x) => x.educator).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
    <label>النمط<select data-sf="mode"><option value="">الكل</option><option value="roll" ${sf.mode === 'roll' ? 'selected' : ''}>أسماء</option><option value="counts" ${sf.mode === 'counts' ? 'selected' : ''}>أعداد</option></select></label>
    <label>المصدر<select data-sf="src"><option value="">الكل</option><option value="sheet" ${sf.src === 'sheet' ? 'selected' : ''}>من كشف حضور</option><option value="direct" ${sf.src === 'direct' ? 'selected' : ''}>إدخال مباشر</option></select></label>
    <label>التحقق<select data-sf="status"><option value="">الكل</option><option value="ok" ${sf.status === 'ok' ? 'selected' : ''}>سليمة ✔</option><option value="issue" ${sf.status === 'issue' ? 'selected' : ''}>بها ملاحظات</option><option value="warn" ${sf.status === 'warn' ? 'selected' : ''}>تحذير فقط</option><option value="error" ${sf.status === 'error' ? 'selected' : ''}>بها أخطاء</option></select></label>
    <label>بحث<input data-sf="q" value="${esc(sf.q)}" placeholder="ملاحظات أو أي نص" style="width:150px"></label>
    <button class="sec" id="sf-reset">مسح الفلتر</button><button class="sec" id="sf-xl">تصدير النتائج (Excel)</button></div>`;
  view().innerHTML = (sess.editId ? '' : draftsCard(p.id, 'session')) + `
  <div class="card"><div class="row-h"><h2>${sess.editId ? 'تعديل جلسة' : 'جلسة جديدة'}</h2>${sess.editId ? '' : '<button class="sec" data-act="saveSessDraft" title="احفظ ما أنجزته كمسودة وأكمله لاحقًا">حفظ كمسودة</button>'}</div><div class="row">
    <label>النشاط<select id="sa">${acts.map((x) => `<option value="${x.id}" ${x.id === a?.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label>المركز<select id="sc">${myCenters().map((c) => `<option value="${c.id}" ${c.id === sess.center ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <label>التاريخ<input type="date" id="sd" value="${sess.date || today}"></label>
    <label>المنشّط<input id="se" value="${esc(sess.educator || '')}" list="eds"></label><datalist id="eds">${[...new Set(db.sessions.map((s) => s.educator).filter(Boolean))].map((e) => `<option>${esc(e)}</option>`).join('')}</datalist></div>
  <div class="tabs" style="margin-top:12px"><button data-act="mode" data-m="roll" class="${sess.mode === 'roll' ? 'on' : ''}">كشف بالأسماء</button><button data-act="mode" data-m="counts" class="${sess.mode === 'counts' ? 'on' : ''}">أعداد فقط</button></div>
  ${sess.mode === 'roll' ? `<div class="row"><label>بحث في السجل<input id="sq" value="${esc(sess.q)}"></label><span class="small">المحدد: <b id="sel-n">${sess.att.size}</b> — ${a ? `فئة النشاط ${a.ageMin ?? '؟'}–${a.ageMax ?? '؟'} سنة` : ''}</span><button class="sec" data-act="quickBnf">+ مستفيد جديد سريع</button></div>
    <div class="roll">${list.map((b) => { const age = ageAt(b, sess.date || today), off = a && age != null && a.ageMin != null && (age < a.ageMin || age > a.ageMax); return `<label><input type="checkbox" data-att="${b.id}" ${sess.att.has(b.id) ? 'checked' : ''}> ${esc(b.name)} <span class="small">${age ?? '؟'}${off ? ' ⚠' : ''}</span></label>`; }).join('') || '<span class="small">السجل فارغ</span>'}</div>`
  : `<div class="row">${[['M', 'ذكور'], ['F', 'إناث'], ['MWD', 'ذكور (إعاقة)'], ['FWD', 'إناث (إعاقة)']].map(([k, t]) => `<label>${t}<input type="number" min="0" id="n-${k}" style="width:100px" value="${sess.counts?.[k] ?? ''}"></label>`).join('')}
    <label style="flex-direction:row;align-items:center"><input type="checkbox" id="bandsOn" ${sess.bands ? 'checked' : ''} data-act="toggleBands"> توزيع الفئات العمرية</label></div>
    ${sess.bands ? `<table><tr><th></th>${AGE_BANDS.map((b) => `<th>${b.key}</th>`).join('')}</tr>${[['M', 'ذكور'], ['F', 'إناث'], ['MWD', 'ذكور (إعاقة)'], ['FWD', 'إناث (إعاقة)']].map(([k, t]) => `<tr><td>${t}</td>${AGE_BANDS.map((b, i) => `<td><input type="number" min="0" style="width:60px" id="bd-${k}-${i}" value="${sess.bandCounts?.[k]?.[i] ?? ''}"></td>`).join('')}</tr>`).join('')}</table>` : '<p class="small">بدون توزيع عمري لن تظهر هذه الجلسة في جدول الفئات العمرية (يظهر تنبيه).</p>'}`}
  <div class="row" style="margin-top:10px"><label>ملاحظات<input id="sn" style="width:320px" value="${esc(sess.notes || '')}"></label><button data-act="saveSession">${sess.editId ? 'حفظ التعديل' : 'حفظ الجلسة'}</button>${sess.editId ? '<button class="sec" data-act="cancelEditSess">إلغاء التعديل</button>' : ''}<span id="sres"></span></div></div>
  <div class="card"><h2>آخر الجلسات</h2>${sfBar()}<div id="sesslog">${sessLog()}</div></div>`;
  const rd = () => { sess.center = $('#sc')?.value; sess.date = $('#sd')?.value; sess.educator = $('#se')?.value; sess.notes = $('#sn')?.value; sess.act = $('#sa')?.value; if (sess.mode === 'counts') { sess.counts = Object.fromEntries(['M', 'F', 'MWD', 'FWD'].map((k) => [k, +$('#n-' + k)?.value || 0])); if (sess.bands) sess.bandCounts = Object.fromEntries(['M', 'F', 'MWD', 'FWD'].map((k) => [k, AGE_BANDS.map((_, i) => +$(`#bd-${k}-${i}`)?.value || 0)])); } };
  sess.rd = rd;
  { let ft; const draw = () => { const e = $('#sesslog'); if (e) e.innerHTML = sessLog(); };
    const read = () => { for (const el of document.querySelectorAll('#sfbar [data-sf]')) sf[el.dataset.sf] = el.value; };
    $('#sfbar').addEventListener('input', (e) => { if (!e.target.dataset.sf) return; clearTimeout(ft); ft = setTimeout(() => { read(); draw(); }, e.target.tagName === 'INPUT' && e.target.type !== 'date' ? 250 : 0); });
    $('#sf-reset').onclick = () => { sf = emptyF(); vSessions(); };
    $('#sf-xl').onclick = async () => { const L = sfList(), wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('الجلسات', { views: [{ rightToLeft: true }] });
      ws.addRow(['التاريخ', 'النشاط', 'المركز', 'المنشّط', 'النمط', 'ذكور', 'إناث', 'ذكور (إعاقة)', 'إناث (إعاقة)', 'المجموع', 'التحقق']); ws.getRow(1).font = { bold: true };
      for (const s of L) { const c = sessionCats(s, cx); ws.addRow([s.date, cx.act.get(s.activityId)?.name || '', cx.ctr.get(s.centerId)?.name || '', s.educator || '', s.mode === 'roll' ? 'أسماء' : 'أعداد', c.M, c.F, c.CWD_M, c.CWD_F, sumCats(c), { ok: 'سليمة', warn: 'تحذير', error: 'خطأ' }[levelOf(s)]]); }
      [12, 34, 24, 20, 10, 8, 8, 12, 12, 9, 10].forEach((w, i) => (ws.getColumn(i + 1).width = w));
      await dl(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'الجلسات-المفلترة.xlsx'); };
  }
  $('#sa').onchange = () => { rd(); vSessions(); };
  $('#sd').onchange = () => { rd(); vSessions(); };
  const sq = $('#sq'); if (sq) sq.oninput = () => { rd(); sess.q = sq.value; clearTimeout(sess.t); sess.t = setTimeout(() => { vSessions(); const e = $('#sq'); e.focus(); e.setSelectionRange(e.value.length, e.value.length); }, 300); };
  document.querySelectorAll('[data-att]').forEach((cb) => (cb.onchange = () => { cb.checked ? sess.att.add(cb.dataset.att) : sess.att.delete(cb.dataset.att); $('#sel-n').textContent = sess.att.size; }));
}

// ======================= التحقق =======================
let ckf = 'all';
function vCheck() {
  const v = validateEntry(db), r = reconcile(db), L = { error: 'خطأ', warn: 'تحذير', info: 'للعلم' };
  const all = [...r.map((i) => ({ ...i, src: 'r' })), ...v.map((i) => ({ ...i, src: 'v' }))];
  const cnt = (l) => all.filter((i) => i.level === l).length;
  const grp = (arr) => { const m = new Map(); for (const i of arr) { if (ckf !== 'all' && i.level !== ckf) continue; const k = i.level + i.code + i.msg; const e = m.get(k) || { ...i, n: 0, items: [] }; e.n++; e.items.push(i); m.set(k, e); } arr = [...m.values()].sort((a, b) => ['error', 'warn', 'info'].indexOf(a.level) - ['error', 'warn', 'info'].indexOf(b.level));
    return arr.length ? `<table><tr><th>المستوى</th><th>الرمز</th><th>الملاحظة / ما المطلوب</th><th>التكرار</th><th>الإجراء</th></tr>${arr.slice(0, 500).map((i, k) => `<tr><td><span class="badge b-${i.level}">${L[i.level]}</span></td><td>${i.code}</td><td>${esc(i.msg)}<div class="small">${esc(HOW[i.code] || '')}</div></td><td>${i.n}</td><td><button data-act="fixOne" data-s="${i.src}" data-k="${k}">${esc(fixResolve(i, db).label)}</button>${i.n > 1 ? ` <button class="sec" data-act="fixGroup" data-s="${i.src}" data-k="${k}">معالجة الكل (${i.n})</button>` : ''}</td></tr>`).join('')}</table>` : '<span class="badge b-ok">لا ملاحظات ✔</span>'; };
  const tabs = `<div class="row"><button class="${ckf === 'all' ? '' : 'sec'}" data-act="ckf" data-f="all">الكل (${all.length})</button><button class="${ckf === 'error' ? '' : 'sec'}" data-act="ckf" data-f="error">أخطاء (${cnt('error')})</button><button class="${ckf === 'warn' ? '' : 'sec'}" data-act="ckf" data-f="warn">تحذيرات (${cnt('warn')})</button><button class="${ckf === 'info' ? '' : 'sec'}" data-act="ckf" data-f="info">للعلم (${cnt('info')})</button>${cnt('error') + cnt('warn') ? `<button class="gold" data-act="fixAll">ابدأ المعالجة المتتابعة (${cnt('error') + cnt('warn')})</button>` : ''}</div>`;
  view().innerHTML = `<div class="card"><h2>معالجة الملاحظات</h2><p class="small">لكل ملاحظة زر يفتح السجل المعنيّ مباشرة لتعديله. «المعالجة المتتابعة» تمرّ بك على الأخطاء والتحذيرات واحدة واحدة، وتعيد الفحص بعد كل تعديل فلا تتراكم.</p>${tabs}</div>
  <div class="card"><h2>فحص التكامل بين الأدوات الثلاث</h2><p class="small">يتأكد أن STT = BTT = PTT = لوحة القيادة (الحضور، المؤشرات، الفئات العمرية، خطة العمل، المستفيد المباشر).</p>${grp(all.filter((i) => i.src === 'r'))}</div>
  <div class="card"><h2>التحقق من الإدخال</h2>${grp(all.filter((i) => i.src === 'v'))}</div>`;
}
// ======================= التصدير =======================
function vExport() {
  const p = project();
  view().innerHTML = `<div class="card"><h2>تصدير Excel</h2><div class="row">
   ${!me() || ['admin', 'meal'].includes(me().role) ? '<button data-act="xPTT">PTT — قالب Annex 5 معبأ</button>' : ''}<button data-act="xSTT" class="gold">STT — الجلسات</button><button data-act="xBTT" class="gold">BTT — المستفيدون</button><button data-act="xSum" class="sec">ملخص المشروع</button></div>
   <p class="small">PTT يُعبَّأ داخل القالب الأصلي (مع بقاء المخططات والمعادلات) وتُعاد حساباته عند فتحه في Excel.</p><div id="xw"></div></div>
  <div class="card"><h2>نسخة احتياطية</h2><div class="row"><button data-act="backup">حفظ نسخة JSON</button><label>استرجاع<input type="file" id="rf" accept=".json"></label><button class="sec" data-act="restore">استرجاع</button></div></div>${offlineCard()}`;
}
const IN_ARTIFACT = () => typeof window.claude?.use === 'function';
const dl = async (data, name, type = 'application/octet-stream') => {
  name = name.replace(/[\\/:*?"<>|]+/g, '-');
  if (IN_ARTIFACT()) { try { const d = await window.claude.use('downloads'); if (d) { await d.save({ filename: name, data: data instanceof Blob || typeof data === 'string' || data instanceof ArrayBuffer || ArrayBuffer.isView(data) ? data : new Blob([data], { type }) }); return; } } catch (e) { if (e?.code === 'declined') return; toast('تعذّر الحفظ: ' + (e?.message || e?.code || '')); return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
const XL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ======================= الاستبيانات =======================
function vSurveys() {
  const p = project(); if (!p) return empty(); const cnt = (id) => db.surveyResponses.filter((r) => r.formId === id);
  view().innerHTML = builderCard(p) + `<div class="card"><h2>كل النماذج (الجاهزة والمخصصة)</h2><p class="small">نزّل النموذج وارفعه في KoboToolbox (Deploy). كل نموذج يحوي رمز المستفيد ومرحلة القياس والمركز ودرجة كلية محسوبة، لربط الردّ بسجل المستفيدين.</p>
  <table><tr><th>النموذج</th><th>الفئة</th><th>الأسئلة</th><th>الردود</th><th></th></tr>${allForms(p).map((t) => `<tr><td>${esc(t.ar)}<div class="small">${esc(t.en)}</div></td><td>${{ child: 'أطفال', parent: 'أهالي', educator: 'منشّطون' }[t.audience]}</td><td>${(t.items || t.questions).length}</td><td>${cnt(t.id).length}</td><td><button data-act="dlForm" data-id="${t.id}">تنزيل XLSForm</button></td></tr>`).join('')}</table></div>
  <div class="card"><h2>استيراد الردود من KoBo</h2><p class="small">من KoBo: Data → Downloads → XLSX، بصيغة «قيم XML» (XML values and headers). يُتخطّى المكرر تلقائيًا.</p>
  <div class="row"><label>النموذج<select id="sf">${allForms(p).map((t) => `<option value="${t.id}">${esc(t.ar)}</option>`).join('')}</select></label><label>الملف<input type="file" id="sfile" accept=".xlsx"></label><button data-act="impResp">استيراد</button></div>
  <p id="smsg"></p></div>
  <div class="card"><h2>ملخص الردود</h2><table><tr><th>النموذج</th><th>المرحلة</th><th>عدد</th><th>متوسط الدرجة %</th></tr>${allForms(p).flatMap((t) => ['baseline', 'endline', 'followup', undefined].map((r) => [t, r])).map(([t, r]) => { const rs = cnt(t.id).filter((x) => (r ? x.round === r : false)); if (!rs.length) return ''; const sc = rs.filter((x) => x.score != null && x.max); return `<tr><td>${esc(t.ar)}</td><td>${r}</td><td>${rs.length}</td><td>${sc.length ? Math.round((100 * sc.reduce((a, x) => a + x.score / x.max, 0)) / sc.length) + '%' : '—'}</td></tr>`; }).join('')}</table></div>`;
}
// ======================= المستخدمون والصلاحيات =======================
const capi = async (path, method = 'GET', body) => { const hd = { 'content-type': 'application/json' }; if (!sync.cfg.access) hd.authorization = 'Bearer ' + sync.cfg.token; const r = await fetch(sync.cfg.url.replace(/\/$/, '') + path, { method, headers: hd, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined }); if (!r.ok) { const j = await r.json().catch(() => null); if (r.status === 401 && sync.cfg.access && j?.portal) location.href = j.portal; throw Object.assign(new Error(j?.error === 'managed' ? 'المستخدمون يُدارون من البوابة' : 'رفض الخادم ' + r.status), { status: r.status }); } return r.json(); };
// ======================= السحابة =======================
let syncing = false, syncMsg = '';
const engine = () => createSync({ db, meta: sync.meta, cfg: sync.cfg });
let fsync = null, fsyncFor = null;
const folderEngine = () => { if (!sync.handle) return null; if (!fsync || fsyncFor !== sync.handle) { fsync = createFolderSync({ db, meta: sync.fmeta, dir: dirFromHandle(sync.handle) }); fsyncFor = sync.handle; } return fsync; };
const isFolder = () => sync.cfg.mode === 'folder';
// لا نعيد رسم شاشة السحابة أثناء الكتابة فيها (رموز الأدوار/الفريق) وإلا ضاع ما كُتب؛ نحدّث سطر الحالة فقط
const cloudBusy = () => { const v = $('#view'); if (!v) return false; if (document.activeElement?.closest?.('#view input,#view select,#view textarea')) return true; return [...v.querySelectorAll('input:not([type=checkbox]):not([type=file]),textarea')].some((i) => i.value && i.value.trim()); };
function cloudRefresh() { if (route !== 'cloud') return; if (cloudBusy()) { const m = $('#cmsg'); if (m) m.textContent = syncMsg; return; } vCloud(); }
let fstate = '';   // granted | prompt | none
async function folderPerm(ask) { if (!sync.handle) return (fstate = 'none'); try { let p = await sync.handle.queryPermission({ mode: 'readwrite' }); if (p !== 'granted' && ask) p = await sync.handle.requestPermission({ mode: 'readwrite' }); return (fstate = p); } catch { return (fstate = 'none'); } }
const prepFolders = () => { if (assignFolders(db.centers)) save(); setFolderMap(db.centers); };
async function doSyncFolder(opts, ask) {
  prepFolders();
  if (syncing || !sync.handle) return; if ((await folderPerm(ask)) !== 'granted') { syncMsg = 'يلزم تفعيل صلاحية المجلد (اضغط «مزامنة الآن»)'; setSyncBadge(); return; }
  syncing = true; setSyncBadge('⟳ مزامنة…');
  try { const r = await folderEngine().sync(opts); if (!project()) ui.projectId = db.projects[0]?.id || null; save(); revalidate(); syncMsg = `تمت المزامنة: كُتب ${r.wrote} ملف وطُبّق ${r.applied} سجل${r.deleted ? ` وحُذف ${r.deleted}` : ''} (${new Date().toLocaleTimeString('ar')})${r.errors.length ? ' — ⚠ ' + r.errors.join(' | ') : ''}`; if ((r.applied || r.deleted) && ['dash', 'sessions', 'bnf', 'check'].includes(route) && !document.activeElement?.closest('#view input,#view select')) rerender(); }
  catch (e) { syncMsg = 'تعذّرت المزامنة: ' + e.message; }
  syncing = false; setSyncBadge(); cloudRefresh();
}
async function doSync(opts) {
  if (isFolder()) return doSyncFolder(opts);
  if (syncing || !sync.cfg.url || !sync.cfg.token) return; syncing = true; setSyncBadge('⟳ مزامنة…');
  try { try { sync.cfg.me = await engine().me(); } catch (e) { if (/رمز/.test(e.message)) throw e; } const r = await engine().sync(opts); if (!project()) ui.projectId = db.projects[0]?.id || null; save(); syncMsg = `تمت المزامنة: دُفع ${r.pushed} وسُحب ${r.pulled} (${new Date().toLocaleTimeString('ar')})`; if (r.pulled && ['dash', 'sessions', 'bnf', 'check'].includes(route) && !document.activeElement?.closest('#view input,#view select')) rerender(); }
  catch (e) { syncMsg = 'تعذّرت المزامنة: ' + e.message + ' — البيانات محفوظة محليًا وستُرسل لاحقًا'; if (/رمز/.test(e.message)) { sync.cfg.token = ''; sync.cfg.me = null; save(); nav(); showLogin({ msg: 'انتهت الجلسة أو أُلغي هذا الجهاز؛ سجّل الدخول من جديد', onDone: afterLogin }); } }
  syncing = false; nav(); setSyncBadge(); cloudRefresh();
}
function setSyncBadge(t) { const el = $('#sync'); if (!el) return; const pend = isFolder() ? (folderEngine()?.pending() || 0) : (sync.cfg.url ? engine().pending().length : 0); el.textContent = t || ((isFolder() ? !sync.handle : !sync.cfg.url) ? 'غير مرتبط بالسحابة' : syncMsg.startsWith('تعذّر') ? `⚠ غير متصل — ${pend} تغيير معلّق` : `☁ ${pend ? pend + ' تغيير معلّق' : 'متزامن'}`); }
async function afterLogin() { try { sync.cfg.me = await engine().me(); } catch { /* */ } save(); nav(); go(Object.keys(ROUTES).find(allowed) || 'dash'); await doSync({ firstMode: db.projects.length ? 'merge' : 'replace' }); nav(); }
// حساب Cloudflare Access صحيح لكنه غير مُضاف في النظام: شاشة حجب كاملة، بلا قوائم ولا أزرار إنشاء، ولا يكتب شيئًا محليًا
function blockNotAdded() {
  const en = document.documentElement.lang === 'en', d = document.createElement('div');
  d.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;background:#faf6f4;color:#2a2323;font-family:inherit';
  d.dir = en ? 'ltr' : 'rtl';
  d.innerHTML = `<div style="max-width:460px;text-align:center;background:#fff;border:1px solid #eadfdf;border-top:4px solid #A21008;border-radius:12px;padding:28px 22px;box-shadow:0 4px 14px rgba(80,20,15,.08)"><img src="${document.querySelector('.logo')?.src || ''}" alt="" style="width:84px;height:84px;object-fit:contain"><h2 style="margin:10px 0 6px;color:#A21008">${en ? 'Your account is not added yet' : 'حسابك غير مُضاف إلى النظام بعد'}</h2><p style="margin:0 0 16px;line-height:1.8">${en ? 'You signed in successfully, but this email has no role in Naseej. Please ask the IT department of Nawa to add you.' : 'سجّلت الدخول بنجاح، لكن هذا البريد ليس له دور في «نَسيج». تواصل مع قسم تقنية المعلومات في جمعية نوى ليضيفك.'}</p><button id="nb-r" style="margin:4px;padding:8px 18px;border-radius:8px;border:0;background:#A21008;color:#fff;font:inherit;cursor:pointer">${en ? 'Try again' : 'إعادة المحاولة'}</button><a href="/cdn-cgi/access/logout" style="display:inline-block;margin:4px;padding:8px 18px;border-radius:8px;border:1px solid #A21008;color:#A21008;text-decoration:none">${en ? 'Sign out' : 'تسجيل الخروج'}</a></div>`;
  document.body.append(d); d.querySelector('#nb-r').onclick = () => location.reload();
  return new Promise(() => { /* لا يُكمل الإقلاع أبدًا */ });
}
async function startAuth() {
  if (IN_ARTIFACT()) return;
  if (!sync.cfg.url && document.querySelector('meta[name=nawa-server]')) { sync.cfg.url = location.origin; sync.cfg.mode = 'server'; sync.cfg.auto = true; save(); }
  if (document.querySelector('meta[name=nawa-access]')) { // الدخول عبر Cloudflare Access: الهوية من البوابة، بلا شاشة دخول ولا رموز
    Object.assign(sync.cfg, { url: location.origin, mode: 'server', auto: true, access: true, token: 'access' });
    try { sync.cfg.me = await engine().me(); save(); await afterLogin(); } catch (e) { sync.cfg.me = null; syncMsg = e.message; if (/غير مُضاف/.test(e.message)) { await blockNotAdded(); } else toast(e.message); } return;
  }
  if (!sync.cfg.url || isFolder()) return;
  if (sync.cfg.token) { try { sync.cfg.me = await engine().me(); save(); return; } catch (e) { if (!/رمز/.test(e.message)) return; sync.cfg.token = ''; sync.cfg.me = null; save(); } }
  await new Promise((res) => showLogin({ msg: sync.cfg.user ? 'انتهت الجلسة؛ سجّل الدخول من جديد' : '', onDone: async () => { await afterLogin(); res(); } }));
}
const authActions = {
  cloudLogin() { sync.cfg.url = ($('#cu')?.value || sync.cfg.url).trim(); sync.cfg.mode = 'server'; save(); showLogin({ onDone: async () => { await afterLogin(); vCloud(); } }); },
  async cloudLogout() { if (sync.cfg.url && engine().pending().length && !(await ask('توجد تغييرات لم تُرفع بعد. اتصل بالإنترنت وزامن أولًا، أو تابع الخروج وستبقى على الجهاز. متابعة الخروج؟'))) return; try { await capi('/api/logout', 'POST'); } catch { /* دون اتصال */ } sync.cfg.token = ''; sync.cfg.me = null; save(); nav(); vCloud(); showLogin({ onDone: afterLogin }); },
  async cloudLogoutWipe() { if (!(await ask('سيُحذف كل ما على هذا الجهاز من بيانات ويُسجَّل خروجك. التغييرات غير المرفوعة تضيع. متابعة؟'))) return; try { await capi('/api/logout', 'POST'); } catch { /* */ } sync.cfg.token = ''; wipeLocal(); ui.projectId = null; save(); nav(); go('cloud'); showLogin({ onDone: afterLogin }); },
  entryTog(t) { try { t.checked ? localStorage.setItem('nawa.entry', '1') : localStorage.removeItem('nawa.entry'); } catch { /* */ } nav(); go(allowed(route) ? route : 'sheets'); },
};
async function vCloud() {
  if (IN_ARTIFACT()) { view().innerHTML = '<div class="card"><h2>السحابة والمزامنة</h2><p>أنت تستخدم نسخة الرابط: البيانات تُحفظ داخل هذا المتصفح فقط، والمزامنة مع مجلد OneDrive أو الخادم غير متاحة هنا.</p><p class="small">لنقل بياناتك بين الأجهزة أو المتصفحات: من «التصدير والنسخ» اختر «حفظ نسخة JSON» ثم «استرجاع» في الجهاز الآخر. وللمزامنة التلقائية استخدم نسخة الملف (Nawa_System.html).</p></div>'; return; }
  const f = isFolder();
  const tabs = `<div class="tabs"><button data-act="setMode" data-m="folder" class="${f ? 'on' : ''}">مجلد OneDrive (موصى به)</button><button data-act="setMode" data-m="server" class="${!f ? 'on' : ''}">خادم مزامنة</button></div>`;
  if (f) {
    prepFolders(); await loadTeam(); const perm = await folderPerm(false); let chs = []; if (perm === 'granted') { try { chs = await dirFromHandle(sync.handle).channels(); } catch {} }
    view().innerHTML = `${tabs}<div class="card"><h2>المزامنة عبر مجلد OneDrive</h2>
    ${!folderSupported() ? '<p><span class="badge b-error">غير مدعوم</span> افتح النظام في Microsoft Edge أو Google Chrome على الحاسوب.</p>' : ''}
    <p class="small">يتولى برنامج OneDrive نقل الملفات بين الأجهزة، والنظام يدمجها دون تعارض ويعمل دون إنترنت. اختر المجلد المتزامن مرة واحدة على كل جهاز.</p>
    <div class="row"><button data-act="pickFolder" ${folderSupported() ? '' : 'disabled'}>اختيار مجلد المزامنة</button><button class="gold" data-act="cloudSync" ${sync.handle ? '' : 'disabled'}>مزامنة الآن</button><button class="sec" data-act="mkCenterDirs" ${sync.handle ? '' : 'disabled'} title="ينشئ مجلد c-<رمز المركز> لكل مركز غير موجود مجلده في مجلد المزامنة">إنشاء مجلدات المراكز</button>
    <label style="flex-direction:row;align-items:center"><input type="checkbox" id="ca" data-act="autoTog" ${sync.cfg.auto ? 'checked' : ''}> مزامنة تلقائية</label></div>
    <p>${sync.handle ? `المجلد: <b>${esc(sync.handle.name)}</b> — الصلاحية: ${perm === 'granted' ? '<span class="badge b-ok">مفعّلة</span>' : '<span class="badge b-warn">تحتاج تفعيلًا (اضغط مزامنة الآن)</span>'}` : '<span class="badge b-warn">لم يُختَر مجلد</span>'}</p>
    <p>القنوات المتزامنة إلى هذا الجهاز: ${chs.length ? chs.map((c) => `<span class="badge b-info">${esc(c === 'core' ? 'core (البيانات الأساسية)' : c === 'pii' ? 'pii (حقول حساسة)' : c.startsWith('c-') ? 'مركز: ' + (db.centers.find((x) => (x.folder || x.id) === c.slice(2))?.name || c.slice(2)) : c)}</span>`).join(' ') : '—'}</p>
    <p id="cmsg">${esc(syncMsg)}</p><p class="small">آخر مزامنة: ${sync.fmeta.lastSync ? new Date(sync.fmeta.lastSync).toLocaleString('ar') : '—'} · تغييرات معلّقة: ${folderEngine()?.pending() ?? 0} · معرّف الجهاز: ${esc(sync.fmeta.deviceId)}</p></div>
    <div class="card"><h2>إعداد المجلدات والصلاحيات (مرة واحدة، من حساب OneDrive للمؤسسة)</h2>
    <ol class="small"><li>أنشئ مجلدًا باسم <code>NawaSync</code> وداخله مجلدات: <code>core</code> و<code>pii</code> و<code>c-&lt;رمز المركز&gt;</code> لكل مركز (الرمز يظهر أعلاه بعد أول مزامنة، أو اتركه ينشئها النظام على جهازك ثم شاركها).</li>
    <li><b>core</b>: شاركه (تحرير) مع كل من يستخدم النظام. <b>pii</b> (الهواتف ونوع الإعاقة): مع المكتب الرئيسي وMEAL فقط. <b>c-المركز</b>: مع منسق ذلك المركز ومع المكتب الرئيسي فقط.</li>
    <li>على جهاز المنسق: أضف المجلدات المشاركة إلى OneDrive («إضافة اختصار إلى ملفاتي»)، ثم اختر مجلد <code>NawaSync</code> الذي يحويها.</li>
    <li>الصلاحيات تُفرض بمشاركة OneDrive نفسها: الجهاز لا يستلم إلا المجلدات المشاركة معه.</li></ol></div>${canManage() ? teamCard() + pinsCard() : ''}`;
    return;
  }
  if (sync.cfg.access) { // الدخول عبر Cloudflare Access: بلا عنوان خادم ولا رموز
    view().innerHTML = `${tabs}<div class="card"><h2>الحساب والمزامنة</h2><p class="small">دخولك عبر بوابة Cloudflare Access ببريدك المؤسسي؛ صلاحياتك يحددها المدير.</p>
    <div class="row"><span>الحساب: <b dir="ltr">${esc(me()?.email || '')}</b> ${me()?.role ? '(' + esc(ROLE_AR[me().role] || me().role) + ')' : ''}</span><button class="gold" data-act="cloudSync">مزامنة الآن</button></div>
    <label style="flex-direction:row;align-items:center;margin-top:8px"><input type="checkbox" data-act="entryTog" ${localStorage.getItem('nawa.entry') === '1' ? 'checked' : ''}> وضع الإدخال السريع (واجهة مبسّطة للموبايل: كشوف الحضور والجلسات والاستبيانات فقط)</label>
    <p id="cmsg">${esc(syncMsg)}</p><p class="small">آخر مزامنة: ${sync.meta.lastSync ? new Date(sync.meta.lastSync).toLocaleString('ar') : '—'} · تغييرات معلّقة: ${engine().pending().length}</p></div>${await backupCard()}`; return;
  }
  view().innerHTML = `${tabs}<div class="card"><h2>الاتصال بخادم مزامنة</h2><p class="small">خيار متقدّم يتطلب تشغيل خادم (انظر README).</p>
  <div class="row"><label>عنوان الخادم<input id="cu" style="width:300px" placeholder="https://sync.example.org" value="${esc(sync.cfg.url)}"></label>
  <details style="width:100%"><summary class="small">متقدم: الدخول برمز مزامنة بدل كلمة المرور</summary><label>رمز الدخول<input id="ct" type="password" style="width:300px" value="${esc(sync.cfg.token)}"></label></details>
  <label style="flex-direction:row;align-items:center"><input type="checkbox" id="ca" ${sync.cfg.auto ? 'checked' : ''}> مزامنة تلقائية</label></div>
  <div class="row" style="margin-top:10px">${sync.cfg.token ? `<span>مسجّل الدخول: <b>${esc(me()?.name || sync.cfg.user || '')}</b> ${me()?.role ? '(' + esc(ROLE_AR[me().role] || me().role) + ')' : ''}</span><button class="gold" data-act="cloudSync">مزامنة الآن</button><button class="sec" data-act="cloudLogout">تسجيل الخروج</button><button class="x" data-act="cloudLogoutWipe">خروج ومسح بيانات هذا الجهاز</button>` : '<button data-act="cloudLogin">تسجيل الدخول</button>'}<button class="sec" data-act="cloudSave">حفظ واختبار الاتصال</button></div>
  <label style="flex-direction:row;align-items:center;margin-top:8px"><input type="checkbox" data-act="entryTog" ${localStorage.getItem('nawa.entry') === '1' ? 'checked' : ''}> وضع الإدخال السريع (واجهة مبسّطة للموبايل: كشوف الحضور والجلسات والاستبيانات فقط)</label>
  <p id="cmsg">${esc(syncMsg)}</p><p class="small">آخر مزامنة: ${sync.meta.lastSync ? new Date(sync.meta.lastSync).toLocaleString('ar') : '—'} · تغييرات معلّقة: ${sync.cfg.url ? engine().pending().length : 0}</p></div>`;
}
// ======================= الإجراءات =======================
const actions = {
  addOutc() { const p = project(); (p.outcomeIndicators ||= []).push({ id: uid('x'), row: 7, name: 'مؤشر نتيجة جديد', formId: TEMPLATES[0].id, kind: 'threshold', valuePct: 70, round: 'endline' }); save(); rerender(); },
  delOutc(t) { project().outcomeIndicators.splice(+t.dataset.i, 1); save(); rerender(); },
  async dlForm(t) { const tpl = allForms(project()).find((x) => x.id === t.dataset.id); dl(await xlsformBuffer(buildForm(tpl, { projectId: ui.projectId, centers: db.centers })), `${tpl.id}.xlsx`, XL); },
  async impResp() {
    const f = $('#sfile').files[0]; if (!f) return toast('اختر ملف KoBo'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await f.arrayBuffer()); const ws = wb.worksheets[0];
    const head = ws.getRow(1).values.map((v) => String(v?.result ?? v ?? '')); const rows = []; ws.eachRow((r, i) => { if (i === 1) return; const o = {}; head.forEach((h, c) => { if (h) { const v = r.getCell(c).value; o[h] = v?.result ?? v?.text ?? v; } }); rows.push(o); });
    const r = importResponses(db, rows, $('#sf').value); save(); $('#smsg').innerHTML = `<span class="badge b-ok">أُضيف ${r.added}</span> مكرر ${r.dup} · بلا رمز مستفيد ${r.noId}`; setTimeout(vSurveys, 1500);
  },
  async cloudSave() {
    sync.cfg.url = $('#cu').value.trim(); sync.cfg.token = $('#ct').value.trim(); sync.cfg.auto = $('#ca').checked; save();
    try { const me = await engine().me(); sync.cfg.me = me; syncMsg = `متصل كـ «${me.name}» (${me.role})`; const first = sync.meta.cursor == null && (me.seq > 0) && db.projects.length; if (first) { const rep = await ask('الخادم يحوي بيانات وهذا الجهاز يحوي بيانات أيضًا.\nموافق = استبدال بيانات هذا الجهاز بنسخة الخادم\nإلغاء = دمج الاثنين'); await doSync({ firstMode: rep ? 'replace' : 'merge' }); } else await doSync(); }
    catch (e) { syncMsg = 'فشل الاتصال: ' + e.message; } vCloud(); setSyncBadge();
  },
  async mkCenterDirs() {
    prepFolders();
    if (!sync.handle || (await folderPerm(true)) !== 'granted') return toast('فعّل صلاحية المجلد أولًا');
    const d = dirFromHandle(sync.handle), have = new Set(await d.channels()), want = ['core', 'pii', ...db.centers.map(folderOf)].filter((c) => !have.has(c));
    for (const c of want) await d.ensure(c);
    toast(want.length ? `أُنشئ ${want.length} مجلد: ${want.join('، ')}` : 'كل المجلدات موجودة'); vCloud();
  },
  async cloudSync() { if (isFolder()) await doSyncFolder({}, true); else await doSync(); vCloud(); },
  setMode(t) { sync.cfg.mode = t.dataset.m; save(); nav(); setSyncBadge(); vCloud(); },
  autoTog(t) { sync.cfg.auto = t.checked; save(); },
  async pickFolder() {
    const h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'nawasync' }); sync.handle = h; fsync = null; await saveHandle(h);
    const first = !sync.fmeta.lastSync && db.projects.length; let mode = 'merge';
    if (first) { const chs = await dirFromHandle(h).channels(); const has = chs.length && (await Promise.all(chs.map(async (c) => (await dirFromHandle(h).list(c)).length))).some((n) => n > 0); if (has) mode = await ask('المجلد يحوي بيانات وهذا الجهاز يحوي بيانات أيضًا.\nموافق = استبدال بيانات هذا الجهاز بما في المجلد\nإلغاء = دمج الاثنين') ? 'replace' : 'merge'; }
    await doSyncFolder({ firstMode: mode }, true); vCloud();
  },
  newProject() { const p = { id: uid('p'), name: 'مشروع جديد', donor: '', start: iso(new Date()).slice(0, 4) + '-01-01', end: iso(new Date()).slice(0, 4) + '-12-31', directRule: { mode: 'once' }, interventions: [], activities: [], outputIndicators: [] }; db.projects.push(p); ui.projectId = p.id; save(); go('projects'); },
  bell() { const ns = notes(), top = ns.slice(0, 8); openPanel(`<h3>الإشعارات</h3>${ns.length ? `<ul>${top.map((i) => `<li><span class="badge ${i.level === 'error' ? 'b-error' : 'b-warn'}">${i.level === 'error' ? 'خطأ' : 'تنبيه'}</span> ${esc(i.msg)}${i.n > 1 ? ` (×${i.n})` : ''}</li>`).join('')}</ul>${ns.length > 8 ? `<p class="small">+ ${ns.length - 8}</p>` : ''}<p><button data-act="gocheck">فتح شاشة التحقق</button></p>` : '<p class="small">لا إشعارات: كل شيء سليم.</p>'}`); },
  gocheck() { document.getElementById('panel').style.display = 'none'; go('check'); },
  hints() { openPanel(hintsHtml(view())); },
  theme() { toggleTheme(); chartTheme(); nav(); go(route); },
  side() { document.body.classList.toggle('nonav'); try { localStorage.setItem('nawa.nonav', document.body.classList.contains('nonav') ? '1' : '0'); } catch { /* خاص */ } },
  cardset(el) {
    const id = el.dataset.c; openPanel(cardPanel(id)); const pn = $('#panel');
    const h = (e) => { const t = e.target, k = t.dataset.cs; if (!k) return; const v = t.type === 'checkbox' ? t.checked : k === 'log' ? t.value === '1' : t.type === 'range' ? +t.value : t.value;
      csSet(id, { [k]: v }); if (k === 'alpha') { const card = document.querySelector(`[data-cid=${id}]`); card?.style.setProperty('--ca', v); const n = $('#cav'); if (n) n.textContent = v; if (e.type === 'input') return; }
      if (e.type === 'input' && t.type !== 'checkbox' && t.tagName !== 'SELECT' && k !== 'alpha') return; vDash(); if (k === 'y2') openPanel(cardPanel(id)); };
    pn.oninput = h; pn.onchange = h;
  },
  cardReset(el) { const id = el.dataset.c, a = csAll(); delete a[id]; try { localStorage.setItem('nawa.cards', JSON.stringify(a)); } catch { /* خاص */ } vDash(); openPanel(cardPanel(id)); },
  lang() { toggleLang(); nav(); go(route); setSyncBadge(); showSplash(); },
  demo() { if (db.projects.some((x) => x.id === 'p_fr')) { toast('المشروع التجريبي محمّل مسبقًا'); ui.projectId = 'p_fr'; save(); return go('dash'); } const d = france(); for (const k of Object.keys(d)) db[k].push(...d[k]); ui.projectId = 'p_fr'; save(); toast('تم تحميل المشروع التجريبي (بيانات محاكاة)'); go('dash'); },
  demoGiz() { if (db.projects.some((x) => x.id === GIZ_ID)) { const n = gizExtras(db); toast(n ? `أُضيف ${n} كشوف تجريبية جديدة (تربويون/نشاط/رحلة)` : 'مشروع GIZ النموذجي محمّل مسبقًا'); ui.projectId = GIZ_ID; save(); return go(n ? 'sheets' : 'dash'); } const d = giz(); for (const k of Object.keys(d)) db[k].push(...d[k]); gizExtras(db); ui.projectId = GIZ_ID; save(); toast('تم تحميل مشروع GIZ النموذجي (بيانات تجريبية)'); go('projects'); },
  async purgeDemo() { if (!(await ask('سيُحذف المشروع التجريبي وكل بياناته (جلسات، مستفيدون، مراكز، ردود استبيان) نهائيًا. بياناتك الحقيقية لا تتأثر. متابعة؟'))) return; const r = purgeDemo(db); ui.projectId = db.projects[0]?.id || null; save(); toast(`تم مسح المحاكاة: ${r.sessions} جلسة، ${r.beneficiaries} مستفيد`); go('projects'); },
  async delProject() { if (!(await ask('حذف المشروع وكل جلساته؟'))) return; const id = ui.projectId; db.projects = db.projects.filter((p) => p.id !== id); db.sessions = db.sessions.filter((s) => s.projectId !== id); ui.projectId = db.projects[0]?.id; save(); rerender(); },
  addIv() { project().interventions.push({ id: uid('i'), result: 'R1', name: 'بند جديد', group: 'child' }); save(); rerender(); },
  delIv(t) { const p = project(), i = p.interventions[+t.dataset.i]; if (p.activities.some((a) => a.interventionId === i.id)) return toast('البند مرتبط بأنشطة'); p.interventions.splice(+t.dataset.i, 1); save(); rerender(); },
  addAct() { const p = project(); p.activities.push({ id: uid('a'), name: 'نشاط جديد', type: '', interventionId: p.interventions[0].id, group: p.interventions[0].group, ageMin: 4, ageMax: 15, plannedSessions: 0 }); save(); rerender(); },
  delAct(t) { const p = project(), a = p.activities[+t.dataset.i]; if (db.sessions.some((s) => s.activityId === a.id)) return toast('للنشاط جلسات مسجّلة'); p.activities.splice(+t.dataset.i, 1); p.outputIndicators.forEach((o) => (o.activityIds = o.activityIds.filter((x) => x !== a.id))); save(); rerender(); },
  addOut() { project().outputIndicators.push({ id: uid('o'), output: 'output 1', name: 'مؤشر جديد', activityIds: [], measure: 'unique' }); save(); rerender(); },
  delOut(t) { project().outputIndicators.splice(+t.dataset.i, 1); save(); rerender(); },
  addCenter() { if (me()?.managed) return toast('المراكز تُضاف من البوابة'); const v = $('#cn')?.value.trim(); if (!v) return; db.centers.push({ id: uid('c'), name: v }); save(); rerender(); },
  delCenter(t) { if (db.sessions.some((s) => s.centerId === t.dataset.id)) return toast('للمركز جلسات مسجّلة'); db.centers = db.centers.filter((c) => c.id !== t.dataset.id); save(); rerender(); },
  async quickBnf() { const n = await askText('الاسم الرباعي؟'); if (!n) return; const age = await askText('العمر؟'); const sx = await ask('هل هو ذكر؟ (إلغاء = أنثى)') ? 'M' : 'F'; const b = { id: uid('b'), name: n.trim(), sex: sx, age: +age || null, disability: await ask('هل لديه إعاقة؟'), disabilityType: '' }; db.beneficiaries.push(b); sess.att.add(b.id); save(); sess.rd?.(); vSessions(); },
  mode(t) { sess.rd?.(); sess.mode = t.dataset.m; vSessions(); },
  toggleBands(t) { sess.rd?.(); sess.bands = t.checked; vSessions(); },
  async saveSession() {
    sess.rd(); const p = project(); const s = { id: sess.editId || uid('s'), projectId: p.id, activityId: sess.act, centerId: sess.center || myCenters()[0]?.id, date: sess.date, educator: (sess.educator || '').trim(), ...(sess.grp?.trim() ? { grp: sess.grp.trim() } : {}), mode: sess.mode, units: 1, notes: sess.notes || '' };
    if (s.mode === 'roll') s.attendance = [...sess.att]; else { s.counts = sess.counts; if (sess.bands) s.bandCounts = sess.bandCounts; }
    const v = validateEntry({ ...db, sessions: [s] }).filter((i) => i.ref === s.id || i.ref === s.activityId || i.ref === sess.act);
    const errs = v.filter((i) => i.level === 'error');
    if (errs.length) { $('#sres').innerHTML = errs.map((i) => `<span class="badge b-error">${esc(i.msg)}</span>`).join(' '); return; }
    const warn = v.filter((i) => i.level === 'warn' && !i.code.startsWith('B'));
    if (warn.length && !(await ask('تحذيرات:\n' + warn.map((i) => '• ' + i.msg).join('\n') + '\nحفظ رغم ذلك؟'))) return;
    const ix = db.sessions.findIndex((x) => x.id === s.id); if (ix >= 0) db.sessions[ix] = s; else db.sessions.push(s); const was = sess.editId; if (sess.draftId) delDraft(sess.draftId); sess.draftId = null; sess.editId = null; sess.att = new Set(); sess.counts = null; sess.bandCounts = null; sess.bands = false; save(); toast(was ? 'تم حفظ التعديل' : 'تم حفظ الجلسة'); vSessions(); window.dispatchEvent(new CustomEvent('nawa:saved'));
  },
  saveSessDraft() { if (!sessDirty()) { sess.rd?.(); if (!sessDirty()) return toast('لا يوجد ما يُحفظ بعد — اختر الحاضرين أو اكتب بيانات الجلسة'); } if (sessAuto(true)) { toast('حُفظت الجلسة كمسودة — تجدها أعلى هذه الشاشة'); vSessions(); } },
  draftResume(t) { const d = getDraft(t.dataset.id); if (!d) return; autoAll(false); if (d.projectId !== ui.projectId) { ui.projectId = d.projectId; save(); } if (d.type === 'sheet') restoreSheet(d.data); else if (d.type === 'session') { restoreSess(d.data); sess.draftId = d.id; } else if (d.type === 'op') restoreOp(d.data, d.id); else if (d.type === 'bnf') restoreBnf(d.data, d.id); closePanel(); go(DTYPES_D[d.type][1]); scrollTo({ top: 0 }); toast('تم فتح المسودة — أكملها ثم احفظ نهائيًا'); },
  async draftDel(t) { if (!(await ask('حذف هذه المسودة نهائيًا؟'))) return; const d = getDraft(t.dataset.id); delDraft(t.dataset.id); if (d?.type === 'session' && sess.draftId === d.id) sess.draftId = null; closePanel(); rerender(); },
  drafts() { const l = draftsOf(ui.projectId); openPanel(`<h3>المسودات (${l.length})</h3>${l.length ? draftRows(l, true) : '<p class="small">لا توجد مسودات. من أي نموذج اضغط «حفظ كمسودة» لحفظ عملك غير المكتمل، كما تُحفظ تلقائيًا عند الانتقال إلى شاشة أخرى.</p>'}`); },
  ckf(t) { ckf = t.dataset.f; vCheck(); },
  fixOne(t) { const it = grpOf(t); if (it) fixStart([it.items[0]]); },
  fixGroup(t) { const it = grpOf(t); if (it) fixStart(it.items); },
  fixAll() { const seen = new Set(), items = [...reconcile(db), ...validateEntry(db)].filter((i) => (i.level === 'error' || i.level === 'warn') && !seen.has(i.code + '|' + i.ref) && seen.add(i.code + '|' + i.ref)).sort((a, b) => (a.level === 'error' ? 0 : 1) - (b.level === 'error' ? 0 : 1)); fixStart(items); },
  editSess(t) { const x = db.sessions.find((r) => r.id === t.dataset.id); if (x) openSession(x.id); },
  cancelEditSess() { sess.editId = null; sess.att = new Set(); sess.counts = null; sess.bandCounts = null; sess.bands = false; vSessions(); },
  openSheetOf(t) { go('sheets'); openSheet(t.dataset.id); },
  async delSess(t) { if (db.sessions.find((x) => x.id === t.dataset.id)?.sheetId) return toast('هذه الجلسة من كشف حضور؛ عدّلها أو احذفها من شاشة «كشوفات الحضور»'); if (!(await ask('حذف الجلسة؟'))) return; db.sessions = db.sessions.filter((s) => s.id !== t.dataset.id); save(); rerender(); },
  async xPTT() {
    const p = project(), tpl = await (await fetch(pttTemplate)).arrayBuffer(); const { data, warnings } = await exportPTT(tpl, p, db, DOMParser, XMLSerializer);
    dl(data, `PTT_${p.name}.xlsx`, XL); $('#xw').innerHTML = warnings.length ? `<h3>ملاحظات على الملف المصدَّر</h3>${warnings.map((w) => `<p><span class="badge b-warn">!</span> ${esc(w)}</p>`).join('')}` : '<span class="badge b-ok">لا ملاحظات</span>';
  },
  async xSTT() { dl(await exportSTT(db, ui.projectId), `STT_${project().name}.xlsx`, XL); },
  async xBTT() { dl(await exportBTT(db, ui.projectId), `BTT_${project().name}.xlsx`, XL); },
  async xSum() { dl(await exportSummary(db, project()), `ملخص_${project().name}.xlsx`, XL); },
  backup() { dl(backupJSON(), `nawa-backup-${iso(new Date())}.json`, 'application/json'); },
  async restore() { const f = $('#rf').files[0]; if (!f) return toast('اختر ملفًا'); if (!(await ask('سيُستبدل كل ما في النظام بالنسخة. متابعة؟'))) return; restoreJSON(await f.text()); toast('تم الاسترجاع'); go('dash'); },
};

$('.logo').src = logoUrl; { const sl = $('#sp-logo'); if (sl) sl.src = logoUrl; } { const l = document.createElement('link'); l.rel = 'icon'; l.href = logoUrl; document.head.append(l); }
initPlan({ project, save, rerender, view, empty }); initSheets({ db, project, save, view, empty, ask, toast, myCenters, route: () => route }); initOps({ db, project, save, view, empty, ask, toast, myCenters }); initBuilder({ project, save, rerender }); initGloss({ view, ask }); initFix({ db, ui, go, toast, openSession, openOp, route: () => route }); Object.assign(actions, fixActions); initSettings({ view, db, ask, askText }); initUsers({ db, sync, save, view, toast, ask, ROUTES, capi, me }); wireUsers(); initMobileUx(); initIdentity({ me, db, sync, ROLE_AR, DEV_ROLES, nav, toast, ask, actions, pending: () => (sync.cfg.url ? engine().pending().length : 0) }); initUsage({ me, sync, capi, toast }); initBackup({ me, sync, capi, toast, dl, go, ask, db, doSync }); wireBackup(); Object.assign(actions, backupActions(), usageActions(), identityActions(), usersActions(), authActions, teamActions(), roleActions()); initTeam({ db, toast, dl, rerender }); initBnf({ view, db, ask, ui, openSess: (s) => { ui.projectId = s.projectId; save(); if (s.sheetId) { go('sheets'); openSheet(s.sheetId); } else { go('sessions'); openSession(s.id); } } }); Object.assign(actions, offlineActions, bnfActions({ toast, ask, save, rerender, dl }), glossActions({ toast, dl }), settingsActions({ toast, dl, go, save, rerender, ui, ask })); loadConfig(await kvGet('config'), DTYPES); setPrintCfg(await kvGet('printcfg')); await load(); { const bf = () => { if (backfillEnrollments(db)) save(); }; bf(); let bt; window.addEventListener('nawa:dbsave', () => { clearTimeout(bt); bt = setTimeout(bf, 1500); }); } await loadGlossary(); await loadDrafts(); try { const pref = localStorage.getItem('nawa.nonav'); if (pref === '1' || (pref === null && innerWidth > 800 && innerWidth <= 1100)) document.body.classList.add('nonav'); } catch { /* خاص */ } initTheme(); applyDoc(); initUx(); await startAuth(); initDevRole({ sync, db, kvGet, kvSet, toast, nav, go, route: () => route, isFolder, inArtifact: IN_ARTIFACT }); await ensureRole(); nav(); go('dash'); initHints(view); initCopy({ toast }); initOffline(); initPlaceholders(); if (isFolder()) { await folderPerm(false); if (fstate === 'granted' && sync.cfg.auto) doSyncFolder({}); } setSyncBadge();
setInterval(() => { if (sync.cfg.auto) doSync(); else setSyncBadge(); }, 60000);
window.addEventListener('online', () => sync.cfg.auto && doSync());
window.addEventListener('nawa:drafts', () => nav());
document.addEventListener('visibilitychange', () => { if (document.hidden) autoAll(false); }); window.addEventListener('pagehide', () => autoAll(false));
let st; document.addEventListener('change', () => { clearTimeout(st); st = setTimeout(() => sync.cfg.auto && doSync(), 4000); });
window.__nawa = { db, ui, go, sync, save, charts: () => charts, useHandle: async (h) => { sync.handle = h; fsync = null; await saveHandle(h); } };
