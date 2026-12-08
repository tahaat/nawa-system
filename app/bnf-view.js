// شاشة «المستفيدون (BTT)»: إضافة/تعديل بتحقق لحظي (توهج)، نوع إعاقة مشروط، معلومات إضافية، مرفقات (ملف/رابط)، استيراد Excel بقالب
import ExcelJS from 'exceljs';
import { ageAt, bandOf, iso, uid, AGE_BANDS } from '../core/model.js';
import { DTYPES, commitSheet } from '../core/sheets.js';
import { nameState, phoneState, idState, emailState, normPhone, phoneOkStrict, digits, emailOk, ATT_TYPES, ATT_MAX, urlOk, nameNeed, words, toLatin } from '../core/bnf.js';
import { putFile, getFile, delFile, fileIds } from './store.js';
import { pager } from './pager.js';
import { context, sumCats } from '../core/aggregate.js';
import { uniqueReach } from '../core/sessquery.js';
import { ensureEnrollment, endEnrollment, reactivate, findEnrollment } from '../core/enroll.js';
import { bttMonthly, projectCenters, monthName, catsOf } from '../core/btt.js';
import { childRates, allRates, activityDetail, monthShift, periodLabel } from '../core/attendance-rate.js';
import { putDraft, delDraft, draftsCard, newDraftId } from './drafts.js';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (s, r = document) => r.querySelector(s);
let ctx; const uq = { projectId: '', center: '', act: '', from: '', to: '', by: 'act', byRule: true };
const st = { sel: new Set(), all: [], f: {}, q: '', edit: null, keep: [], pend: [], gone: [], have: new Set() };
export const initBnf = (c) => { ctx = c; };
export const BST = ['نازح', 'مقيم'];
const TYPE = Object.fromEntries(ATT_TYPES);
const CHK = { name: nameState, phone: phoneState, ephone: phoneState, nid: idState, email: emailState };
const fmtSize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

function paint(t) {
  const f = CHK[t.dataset.chk]; if (!f) return; const r = f(t.value), lab = t.closest('label'), h = lab?.querySelector('.fh');
  t.classList.remove('fld-bad', 'fld-ok', 'fld-warn'); if (r.s !== 'empty') t.classList.add(r.s === 'bad' ? 'fld-bad' : r.s === 'warn' ? 'fld-warn' : 'fld-ok');
  if (h) { h.textContent = r.msg || ''; h.className = 'fh ' + (r.s === 'bad' ? 'bad' : r.s === 'warn' ? 'warn' : 'ok'); }
}
const cur = () => (st.edit ? ctx.db.beneficiaries.find((b) => b.id === st.edit) : null);
const attList = () => [...st.keep, ...st.pend];

function attHtml() {
  const rows = attList().map((a) => { const miss = a.kind === 'file' && !st.pend.includes(a) && !st.have.has(a.id);
    return `<tr><td>${esc(a.title || a.name || a.url)}${miss ? ' <span class="badge b-warn">الملف غير موجود على هذا الجهاز</span>' : ''}</td><td>${esc(TYPE[a.type] || a.type)}</td><td>${a.kind === 'link' ? 'رابط' : 'ملف ' + (a.size ? '· ' + fmtSize(a.size) : '')}</td><td>${miss ? '' : `<button type="button" class="sec" data-act="bAttOpen" data-id="${a.id}">فتح</button>`} <button type="button" class="x" data-act="bAttDel" data-id="${a.id}">حذف</button></td></tr>`; }).join('');
  return `<h3>المرفقات والمستندات الداعمة</h3>${rows ? `<table><tr><th>العنوان</th><th>النوع</th><th>الصيغة</th><th></th></tr>${rows}</table>` : '<p class="small">لا مرفقات بعد.</p>'}
  <div class="row"><label>نوع المرفق<select id="at-type">${ATT_TYPES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
  <label>الصيغة<select id="at-kind"><option value="file">ملف من الجهاز</option><option value="link">رابط</option></select></label>
  <label>العنوان (اختياري)<input id="at-title" placeholder="مثال: صورة الهوية — الوجه الأمامي"></label>
  <label id="at-fw">الملف<input type="file" id="at-file" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"></label>
  <label id="at-uw" hidden>الرابط<input id="at-url" dir="ltr" placeholder="https://drive.google.com/..."></label><button type="button" class="sec" data-act="bAttAdd">+ إرفاق</button></div>
  <p class="small">الملفات تُحفظ على هذا الجهاز فقط (حتى 5 ميغابايت للملف، والصور تُضغط تلقائيًا) ولا تدخل في النسخة الاحتياطية JSON ولا المزامنة؛ استعمل «رابط» لما يجب أن يصل لباقي الفريق.</p>`;
}
function formHtml(b) {
  const v = b || {}, dis = !!v.disability, nw = nameNeed();
  return `<div class="card" id="bnform"><div class="row-h"><h2>${b ? 'تعديل مستفيد' : 'إضافة مستفيد'}</h2>${b ? '' : '<button type="button" class="sec" data-act="bDraft" title="احفظ ما كتبته كمسودة وأكمله لاحقًا">حفظ كمسودة</button>'}</div><div class="row">
    <label>الاسم الرباعي<input id="bn" data-chk="name" autocomplete="off" placeholder="مثال: محمد أحمد علي سالم" value="${esc(v.name)}" style="width:280px"><span class="fh"></span></label>
    <label>الجنس<select id="bs"><option value="M" ${v.sex === 'M' ? 'selected' : ''}>ذكر</option><option value="F" ${v.sex === 'F' ? 'selected' : ''}>أنثى</option></select></label>
    <label>العمر<input id="ba" type="number" min="0" max="120" placeholder="مثال: 12" value="${v.age ?? ''}" style="width:90px"></label>
    <label>أو تاريخ الميلاد<input id="bd" type="date" value="${esc(v.dob || '')}"></label>
    <label>الإعاقة<select id="bdis"><option value="0">لا</option><option value="1" ${dis ? 'selected' : ''}>نعم</option></select></label>
    <label id="bdtw" ${dis ? '' : 'hidden'}>نوع الإعاقة<select id="bdt"><option value="">— اختر النوع —</option>${DTYPES.map((d) => `<option ${v.disabilityType === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}${v.disabilityType && !DTYPES.includes(v.disabilityType) ? `<option selected>${esc(v.disabilityType)}</option>` : ''}</select></label>
    <label id="bdow" ${dis && v.disabilityType === 'أخرى' ? '' : 'hidden'}>حدّد نوع الإعاقة (أخرى) *<input id="bdo" placeholder="اكتب نوع الإعاقة" value="${esc(v.disabilityOther || '')}" style="width:200px"></label>
    ${b ? '' : `<label>المشروع<select id="bproj"><option value="">— بلا مشروع —</option>${ctx.db.projects.map((p) => `<option value="${esc(p.id)}" ${p.id === ctx.ui?.projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>`}
    <label>الحالة<select id="bst"><option value="">—</option>${BST.map((x) => `<option ${v.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <label>مشارك سابق في النوى<select id="bprev"><option value="">—</option>${['نعم', 'لا'].map((x) => `<option ${v.previous === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <label>رقم الجوال<input id="bp" data-chk="phone" inputmode="numeric" dir="ltr" placeholder="0591234567" value="${esc(v.phone || '')}" style="width:150px"><span class="fh"></span></label></div>
    <p class="small" id="bhint">الاسم يُعدّ مكتملًا عند ${nw} مقاطع فأكثر (يتوهج الحقل بالأحمر ثم بالأخضر)، والجوال 10 أرقام يبدأ بـ 059 أو 056.</p>
    <details ${b && (v.nationalId || v.email || v.emergencyPhone || (v.attachments || []).length) ? 'open' : ''}><summary>معلومات إضافية ومرفقات (اختيارية)</summary><div class="row">
    <label>رقم الهوية<input id="bnid" data-chk="nid" inputmode="numeric" dir="ltr" placeholder="123456789" value="${esc(v.nationalId || '')}" style="width:150px"><span class="fh"></span></label>
    <label>البريد الإلكتروني<input id="bem" data-chk="email" type="email" dir="ltr" placeholder="example@gmail.com" value="${esc(v.email || '')}" style="width:230px"><span class="fh"></span></label>
    <label>اسم جهة اتصال الطوارئ<input id="ben" placeholder="مثال: والد/ة أو قريب" value="${esc(v.emergencyName || '')}" style="width:200px"></label>
    <label>هاتف الطوارئ<input id="bep" data-chk="ephone" inputmode="numeric" dir="ltr" placeholder="0561234567" value="${esc(v.emergencyPhone || '')}" style="width:150px"><span class="fh"></span></label></div>
    <div id="batt">${attHtml()}</div></details>
    <div class="row" style="margin-top:10px"><button type="button" data-act="bSave">${b ? 'حفظ التعديل' : '+ إضافة'}</button>${b ? '<button type="button" class="sec" data-act="bCancel">إلغاء</button>' : ''}</div></div>`;
}
// مسودة مستفيد جديد: الحقول النصية فقط (المرفقات الجديدة لا تُحفظ في المسودة)
const FIELDS = ['bn', 'bs', 'ba', 'bd', 'bdis', 'bdt', 'bdo', 'bp', 'bem', 'bnid', 'ben', 'bep'];
const showOther = () => { const w = $('#bdow'); if (w) w.hidden = !($('#bdis')?.value === '1' && $('#bdt')?.value === 'أخرى'); };
const snap = () => Object.fromEntries(FIELDS.map((i) => [i, $('#' + i)?.value ?? '']));
const snapDirty = (d) => !!(d.bn.trim() || (d.bdo || '').trim() || d.ba || d.bd || d.bp.trim() || d.bem.trim() || d.bnid.trim() || d.ben.trim() || d.bep.trim());
export function bnfAuto(clear = false) {
  if (!$('#bnform') || st.edit) return false; const d = snap(); if (!snapDirty(d)) return false; st.draftId ||= newDraftId('bnf');
  putDraft({ id: st.draftId, type: 'bnf', projectId: ctx.ui?.projectId, title: `مستفيد — ${d.bn.trim() || 'بلا اسم بعد'}`, data: d });
  if (clear) { st.draftId = null; st.fill = null; } return true;
}
export function restoreBnf(d, id) { st.edit = null; st.keep = []; st.pend = []; st.gone = []; st.fill = d; st.draftId = id; }
export async function openBnf(id) { if (!ctx.db.beneficiaries.some((b) => b.id === id)) return false; st.edit = id; await loadAtt(cur()); vBnf(); scrollTo({ top: 0 }); return true; }
const tabs = () => `<div class="vtabs" role="tablist"><button role="tab" class="${st.tab === 'm' ? 'sec' : ''}" data-act="bTab" data-t="">قائمة المستفيدين</button><button role="tab" class="${st.tab === 'm' ? '' : 'sec'}" data-act="bTab" data-t="m">BTT الشهري</button></div>`;
export function vBnf() {
  const q = st.q.trim();
  if (st.tab === 'm') { ctx.view().innerHTML = tabs() + monthlyCard(); bindScope(); paintMonthly(); return; }
  ctx.view().innerHTML = tabs() + (st.edit ? '' : draftsCard(null, 'bnf')) + formHtml(cur()) + `
  <div class="card"><h2>استيراد من Excel</h2><p class="small">الأعمدة المدعومة: الاسم، الجنس، العمر، تاريخ الميلاد، الإعاقة، نوع الإعاقة، الجوال، الهوية، البريد، اسم الطوارئ، هاتف الطوارئ. تُتجاهل القيم غير الصحيحة (جوال/هوية/بريد) وتُعدّ في التقرير.</p>
  <div class="row"><label>الملف<input type="file" id="bimp" accept=".xlsx"></label><button class="sec" data-act="bImp">استيراد</button><button class="sec" data-act="bTpl">تنزيل قالب الاستيراد</button></div><p id="bimsg" class="small"></p></div>
  ${uqCard()}
  <div class="card"><div class="row"><label>بحث<input id="bq" placeholder="اسم أو جوال أو هوية" value="${esc(q)}"></label>
    <label>الجنس<select id="bf-sex" data-bf="sex"><option value="">الكل</option><option value="M">ذكر</option><option value="F">أنثى</option></select></label>
    <label>الفئة العمرية<select id="bf-band" data-bf="band"><option value="">الكل</option>${AGE_BANDS.map((x) => `<option>${x.key}</option>`).join('')}<option value="?">بلا عمر</option></select></label>
    <label>الإعاقة<select id="bf-dis" data-bf="dis"><option value="">الكل</option><option value="1">ذوو إعاقة</option><option value="0">بلا إعاقة</option>${DTYPES.map((d) => `<option value="t:${esc(d)}">نوع: ${esc(d)}</option>`).join('')}</select></label>
    <label>المرفقات<select id="bf-att" data-bf="att"><option value="">الكل</option><option value="1">لديه مرفقات</option><option value="0">بلا مرفقات</option></select></label>
    <label>الاسم<select id="bf-name" data-bf="name"><option value="">الكل</option><option value="short">منقوص المقاطع</option></select></label>
    <label>المشروع<select id="bf-proj" data-bf="proj"><option value="">الكل</option><option value="-">بلا مشروع</option>${ctx.db.projects.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
    <label>الحضور<select id="bf-att2" data-bf="att2"><option value="">الكل</option><option value="1">له حضور</option><option value="0">بلا حضور</option></select></label>
    <label>الحالة<select id="bf-st" data-bf="st"><option value="">الكل</option>${BST.map((x) => `<option>${x}</option>`).join('')}<option value="-">غير محددة</option></select></label>
    <label>مشارك سابق<select id="bf-prev" data-bf="prev"><option value="">الكل</option><option>نعم</option><option>لا</option><option value="-">غير محدد</option></select></label>
    <label>نسبة الحضور<select id="bf-rate" data-bf="rate"><option value="">الكل</option><option value="50">أقل من 50%</option><option value="75">أقل من 75%</option><option value="90">أقل من 90%</option></select></label>
    <button class="sec" data-act="bfReset">مسح الفلاتر</button></div><div id="bnres"></div></div>`;
  paintList(); paintUq(); document.querySelectorAll('[data-uq]').forEach((e) => (e.onchange = () => { uq[e.dataset.uq] = e.type === 'checkbox' ? e.checked : e.value; if (e.dataset.uq === 'projectId') { const ok = new Set(uqActs().map((a) => a.id)); if (uq.act && !ok.has(uq.act)) uq.act = ''; vBnf(); return; } paintUq(); }));
  const bf = { ...st.f }; for (const [k, v] of Object.entries(bf)) { const e = $('#bf-' + k); if (e) e.value = v; }
  document.querySelectorAll('[data-bf]').forEach((e) => (e.onchange = () => { st.f[e.dataset.bf] = e.value; paintList(); }));
  $('#bq').addEventListener('input', (e) => { st.q = e.target.value; clearTimeout(vBnf.t); vBnf.t = setTimeout(paintList, 200); });
  if (st.fill && !st.edit) { for (const [i, v] of Object.entries(st.fill)) { const e = $('#' + i); if (e) e.value = v; } if ($('#bdtw')) $('#bdtw').hidden = $('#bdis')?.value !== '1'; showOther(); st.fill = null; }
  document.querySelectorAll('#bnform [data-chk]').forEach((t) => t.value && paint(t));
}
// ---- عدد المستفيدين بلا تكرار لكل نشاط/مركز/مشروع ضمن فترة ----
const uqActs = () => ctx.db.projects.filter((p) => !uq.projectId || p.id === uq.projectId).flatMap((p) => p.activities.filter((a) => !a.ops).map((a) => ({ id: a.id, name: a.name, p: p.name })));
function uqCard() {
  const db = ctx.db, sel = (k, v, t) => `<option value="${esc(v)}" ${uq[k] === v ? 'selected' : ''}>${esc(t)}</option>`;
  return `<div class="card" id="uqcard"><h2>المستفيدون بلا تكرار (حسب النشاط / المركز / المشروع)</h2>
  <p class="small">يُحسب الشخص <b>مرة واحدة</b> داخل كل صف مهما تكرر حضوره في الفترة، ومرة واحدة في الإجمالي إن حضر أكثر من نشاط. الجلسات المسجلة «بالأعداد» لا هوية فيها فلا يمكن حذف تكرارها، وتظهر في عمود منفصل. عند تفعيل «حسب تعريف المستفيد المباشر» يُحسب فقط من يبلغ حدّ التعريف المضبوط في المشروع (شاشة PTT)؛ وبتعطيله يُحسب كل من حضر ولو مرة. اترك التاريخ فارغًا لكل الفترة.</p>
  <div class="row uqf"><label>المشروع<select data-uq="projectId"><option value="">الكل</option>${db.projects.map((p) => sel('projectId', p.id, p.name)).join('')}</select></label>
  <label>المركز<select data-uq="center"><option value="">الكل</option>${db.centers.map((c) => sel('center', c.id, c.name)).join('')}</select></label>
  <label>النشاط<select data-uq="act"><option value="">الكل</option>${uqActs().map((a) => sel('act', a.id, uq.projectId ? a.name : `${a.name} — ${a.p}`)).join('')}</select></label>
  <label>من<input type="date" data-uq="from" value="${esc(uq.from)}"></label><label>إلى<input type="date" data-uq="to" value="${esc(uq.to)}"></label>
  <label>عرض حسب<select data-uq="by">${[['act', 'النشاط'], ['center', 'المركز'], ['project', 'المشروع']].map(([k, t]) => sel('by', k, t)).join('')}</select></label>
  <label style="flex-direction:row;align-items:center;gap:6px;color:inherit"><input type="checkbox" data-uq="byRule" ${uq.byRule ? 'checked' : ''}> حسب تعريف «المستفيد المباشر» لكل مشروع</label>
  <button class="sec" data-act="uqXl">تصدير (Excel)</button></div><div id="uqres"></div></div>`;
}
const uqRun = () => { const db = ctx.db, cx = context(db); return { cx, r: uniqueReach(db, cx, uq, uq.by) }; };
function paintUq() {
  const e = $('#uqres'); if (!e) return; const { r } = uqRun(), lab = { act: 'النشاط', center: 'المركز', project: 'المشروع' }[uq.by];
  const row = (x, b = false) => `<tr${b ? ' style="font-weight:700;background:var(--soft,#f6efe9)"' : ''}><td>${esc(x.name)}${uq.by === 'act' && !b && ctx.db.projects.length > 1 ? `<div class="small">${esc(x.project)}</div>` : ''}</td><td>${x.sessions}</td><td>${x.instances}</td><td><b>${x.unique}</b></td><td>${x.cats.M}</td><td>${x.cats.F}</td><td>${x.cats.CWD_M}</td><td>${x.cats.CWD_F}</td><td>${x.blind || '—'}</td></tr>`;
  e.innerHTML = r.rows.length ? `<div class="tw uq"><table><tr><th>${lab}</th><th>الجلسات</th><th>مرات الحضور (بتكرار)</th><th>مستفيدون بلا تكرار</th><th>ذكور</th><th>إناث</th><th>ذكور (إعاقة)</th><th>إناث (إعاقة)</th><th>حضور بالأعداد (بلا هوية)</th></tr>${r.rows.map((x) => row(x)).join('')}${row(r.total, true)}</table></div>` : '<p class="small">لا جلسات ضمن هذه المعايير.</p>';
}
function paintList() {
  const e = $('#bnres'); if (!e) return; const db = ctx.db, q = st.q.trim(), f = st.f, need = nameNeed(), today = iso(new Date());
  const att = new Map(); for (const x of db.sessions) if (x.mode === 'roll') for (const id of x.attendance || []) att.set(id, (att.get(id) || 0) + 1);
  const enr = new Map(), pn = new Map(db.projects.map((p) => [p.id, p.name])); for (const e of db.enrollments) (enr.get(e.beneficiaryId) || enr.set(e.beneficiaryId, []).get(e.beneficiaryId)).push(e);
  const rates = allRates(db), rp = (id) => rates.get(id)?.total.pct;
  const all = db.beneficiaries.filter((b) => {
    if (q && !(b.name.includes(q) || (b.phone || '').includes(q) || (b.nationalId || '').includes(q))) return false;
    const age = ageAt(b, today);
    if (f.sex && b.sex !== f.sex) return false;
    if (f.band && (f.band === '?' ? age != null : bandOf(age)?.key !== f.band)) return false;
    if (f.dis === '1' && !b.disability) return false; if (f.dis === '0' && b.disability) return false; if (f.dis?.startsWith('t:') && !(b.disability && b.disabilityType === f.dis.slice(2))) return false;
    if (f.att === '1' && !(b.attachments || []).length) return false; if (f.att === '0' && (b.attachments || []).length) return false;
    if (f.name === 'short' && words(b.name) >= need) return false;
    if (f.proj) { const ps = (enr.get(b.id) || []).filter((e) => e.status !== 'ended'); if (f.proj === '-' ? ps.length : !ps.some((e) => e.projectId === f.proj)) return false; }
    if (f.att2 === '1' && !att.get(b.id)) return false; if (f.att2 === '0' && att.get(b.id)) return false;
    if (f.st && (f.st === '-' ? b.status : b.status !== f.st)) return false;
    if (f.prev && (f.prev === '-' ? b.previous : b.previous !== f.prev)) return false;
    if (f.rate && !(rp(b.id) != null && rp(b.id) < +f.rate)) return false;
    return true;
  }), P = pager('bnf', all.length, paintList, JSON.stringify([q, f])), list = P.slice(all);
  st.all = all.map((b) => b.id); for (const id of [...st.sel]) if (!db.beneficiaries.some((b) => b.id === id)) st.sel.delete(id);
  const allOn = all.length > 0 && all.every((b) => st.sel.has(b.id)), sl = (id, opts) => `<select id="${id}"><option value="">— بلا تغيير —</option>${opts.map((x) => `<option>${x}</option>`).join('')}<option value="-">مسح القيمة</option></select>`;
  const bulk = st.sel.size ? `<div class="bulkbar"><b>محدد: ${st.sel.size}</b><label>الحالة${sl('bk-st', BST)}</label><label>مشارك سابق${sl('bk-prev', ['نعم', 'لا'])}</label><button data-act="bBulk">تطبيق على المحددين</button><button class="sec" data-act="bSelNone">إلغاء التحديد</button></div>` : '';
  e.innerHTML = `<p class="small">${all.length === db.beneficiaries.length ? `${all.length} مستفيد` : `النتيجة: <b>${all.length}</b> من ${db.beneficiaries.length} مستفيد`}</p>
  ${bulk}${P.html()}<div class="tw"><table><tr><th class="ck"><input type="checkbox" data-act="bSelAll" ${allOn ? 'checked' : ''} title="تحديد كل النتائج المطابقة (كل الصفحات)" aria-label="تحديد الكل"></th><th>الاسم</th><th>الجنس</th><th>العمر</th><th>الفئة</th><th>إعاقة</th><th>الجوال</th><th>المشاريع</th><th>مرفقات</th><th>جلسات حضور</th><th title="حضوره من مجموع ما نُفِّذ في أنشطته بمركزه منذ انتسابه">نسبة الحضور</th><th></th></tr>${list.map((b) => { const age = ageAt(b, today), n = att.get(b.id) || 0, short = words(b.name) < need;
    const r = rates.get(b.id)?.total;
    return `<tr class="${st.sel.has(b.id) ? 'selr' : ''}"><td class="ck"><input type="checkbox" data-act="bSel" data-id="${b.id}" ${st.sel.has(b.id) ? 'checked' : ''} aria-label="تحديد"></td><td><button class="lnk" data-act="bRate" data-id="${b.id}" title="تقرير الحضور والغياب">${esc(b.name)}</button>${short ? ' <span class="badge b-warn">منقوص</span>' : ''}</td><td>${b.sex === 'M' ? 'ذكر' : 'أنثى'}</td><td>${age ?? '؟'}</td><td>${bandOf(age)?.key || '—'}</td><td>${b.disability ? esc(b.disabilityType ? b.disabilityType + (b.disabilityOther ? ': ' + b.disabilityOther : '') : 'نعم') : ''}</td><td dir="ltr">${esc(b.phone || '')}</td><td>${(enr.get(b.id) || []).map((e) => `<span class="badge ${e.status === 'ended' ? '' : 'b-ok'}" title="${e.status === 'ended' ? 'انتهى' : 'نشط'}" ${e.status === 'ended' ? 'style="text-decoration:line-through;opacity:.7"' : ''}>${esc(pn.get(e.projectId) || e.projectId)}</span>`).join(' ') || '<span class="small">—</span>'} <button class="sec attb" data-act="bEnr" data-id="${b.id}" title="إدارة المشاريع">⚙</button></td><td>${(b.attachments || []).length ? `<button class="sec attb" data-act="bAtts" data-id="${b.id}" title="عرض المرفقات">📎 ${b.attachments.length}</button>` : '<span class="small">—</span>'}</td><td>${n}</td><td>${r ? `<button class="lnk rt ${r.pct < 75 ? 'low' : ''}" data-act="bRate" data-id="${b.id}" title="نُفِّذ ${r.executed} · حضر ${r.attended} · غاب ${r.absent}">${r.pct}%</button>` : '<span class="small">—</span>'}</td><td><button class="sec" data-act="bEdit" data-id="${b.id}">تعديل</button> <button class="x" data-act="bDel" data-id="${b.id}">حذف</button></td></tr>`; }).join('') || '<tr><td colspan="12" class="small">لا نتائج مطابقة.</td></tr>'}</table></div>${P.html()}`;
}
function enrModal(id) {
  const b = ctx.db.beneficiaries.find((x) => x.id === id); if (!b) return;
  const rows = ctx.db.projects.map((p) => { const e = findEnrollment(ctx.db, id, p.id), on = e && e.status !== 'ended';
    return `<tr><td>${esc(p.name)}</td><td>${on ? '<span class="badge b-ok">نشط</span>' : e ? `<span class="badge">انتهى ${esc(e.end || '')}</span>` : '<span class="small">غير مسجَّل</span>'}</td><td>${on ? `<button class="sec" data-act="bEnrSet" data-id="${id}" data-p="${esc(p.id)}" data-do="end">إنهاء الانتماء</button>` : `<button data-act="bEnrSet" data-id="${id}" data-p="${esc(p.id)}" data-do="${e ? 'on' : 'add'}">${e ? 'إعادة تفعيل' : 'تسجيل في المشروع'}</button>`}</td></tr>`; }).join('');
  openAtts(`<div class="modal-h"><h3>مشاريع: ${esc(b.name)}</h3><button class="sec" data-act="bAttsClose">إغلاق</button></div><p class="small">يمكن للمستفيد أن يكون في أكثر من مشروع بنفس الوقت. إنهاء الانتماء يُبقي سجل حضوره السابق ولا يحذف شيئًا.</p><div class="tw"><table><tr><th>المشروع</th><th>الحالة</th><th></th></tr>${rows || '<tr><td colspan="3">لا مشاريع</td></tr>'}</table></div>`);
}
// ---- BTT الشهري (النموذج المعتمد): أشهر × أنشطة، لمركز واحد ----
const mo = { p: '', c: '', from: '', to: '', cat: '', f: {}, d: null, hide: null };
const HKEY = 'nawa.btt.hide';
const hidden = () => { if (!mo.hide) { try { mo.hide = new Set(JSON.parse(localStorage.getItem(HKEY) || '[]')); } catch { mo.hide = new Set(); } } return mo.hide; };
const saveHide = () => { try { localStorage.setItem(HKEY, JSON.stringify([...mo.hide])); } catch { /* تفضيل عرض فقط */ } };
const BASE = [['num', '#'], ['name', 'الاسم'], ['age', 'العمر'], ['sex', 'الجنس'], ['dis', 'إعاقة'], ['dtype', 'نوع الإعاقة'], ['st', 'الحالة'], ['prev', 'مشارك سابق']];
const HROWS = [['cat', 'التصنيف'], ['nat', 'النوع'], ['sub', 'المادة']];
function monthlyCard() {
  const db = ctx.db; if (!mo.p || !db.projects.some((p) => p.id === mo.p)) mo.p = ctx.ui?.projectId && db.projects.some((p) => p.id === ctx.ui.projectId) ? ctx.ui.projectId : db.projects[0]?.id || '';
  const p = db.projects.find((x) => x.id === mo.p), cs = p ? projectCenters(db, p.id) : [], cn = new Map(db.centers.map((c) => [c.id, c.name]));
  if (!cs.includes(mo.c)) mo.c = cs[0] || '';
  const o = (v, t, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(t)}</option>`;
  return `<div class="card mcard"><h2>BTT الشهري — حضور كل طفل لكل نشاط في كل شهر</h2>
  <p class="small">بنفس النموذج المعتمد، لكل مركز على حدة. الخلية = لقاءات حضرها الطفل من «إجمالي المنفَّذ» فوقها. اضغط أي خانة لتقرير الطفل في ذلك الشهر.</p>
  <div class="row mscope"><label>المشروع<select id="mo-p">${db.projects.map((x) => o(x.id, x.name, x.id === mo.p)).join('')}</select></label>
  <label>المركز<select id="mo-c">${cs.map((c) => o(c, cn.get(c) || c, c === mo.c)).join('') || '<option value="">لا جلسات</option>'}</select></label>
  <label>من شهر<input type="month" id="mo-from" value="${mo.from}"></label><label>إلى شهر<input type="month" id="mo-to" value="${mo.to}"></label>
  <label>التصنيف<select id="mo-cat">${o('', 'الكل', !mo.cat)}${(p ? catsOf(p) : []).map((x) => o(x, x, x === mo.cat)).join('')}${o('-', 'بلا تصنيف', mo.cat === '-')}</select></label>
  <button class="sec" data-act="bMoX" title="نفس ملف BTT الحالي كما هو + ورقة شهرية لكل مركز بالنموذج المعتمد">تصدير BTT (Excel)</button></div><div id="mores"></div></div>`;
}
const lastDay = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
// تُربط مرة واحدة لكل رسم للبطاقة (كانت تُربط مع كل إعادة حساب فتتضاعف المستمعات ويتجمد المتصفح)
function bindScope() {
  for (const [id, k] of [['mo-p', 'p'], ['mo-c', 'c'], ['mo-from', 'from'], ['mo-to', 'to'], ['mo-cat', 'cat']]) $('#' + id)?.addEventListener('change', (ev) => { mo[k] = ev.target.value; if (k === 'p') { mo.c = ''; if (ctx.ui) ctx.ui.projectId = mo.p; } k === 'p' || k === 'cat' ? vBnf() : paintMonthly(); });
}
function paintMonthly() {
  const e = $('#mores'); if (!e) return; const db = ctx.db;
  if (!mo.p || !mo.c) { e.innerHTML = '<p class="small">لا جلسات مسجلة لهذا المشروع بعد.</p>'; return; }
  mo.d = bttMonthly(db, mo.p, { center: mo.c, from: mo.from ? mo.from + '-01' : '', to: mo.to ? lastDay(mo.to) : '' });
  const f = mo.f;
  const sel = (k, opts) => `<select data-mf="${k}">${opts.map(([v, t]) => `<option value="${v}" ${(f[k] || '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const H = hidden(), ck = (k, t) => `<label class="mck"><input type="checkbox" data-mh="${k}" ${H.has(k) ? '' : 'checked'}> ${esc(t)}</label>`;
  e.innerHTML = `<div class="mtools">
    <input type="search" data-mf="q" placeholder="بحث بالاسم…" value="${esc(f.q || '')}" aria-label="بحث بالاسم">
    ${sel('sex', [['', 'الجنس: الكل'], ['F', 'أنثى'], ['M', 'ذكر']])}
    ${sel('st', [['', 'الحالة: الكل'], ...BST.map((x) => [x, x]), ['-', 'غير محددة']])}
    ${sel('prev', [['', 'مشارك سابق: الكل'], ['نعم', 'مشارك سابق: نعم'], ['لا', 'مشارك سابق: لا'], ['-', 'غير محدد']])}
    ${sel('dis', [['', 'الإعاقة: الكل'], ['1', 'ذوو إعاقة'], ['0', 'بلا إعاقة']])}
    ${sel('att', [['', 'الحضور: الكل'], ['gap', 'غاب شهرًا كاملًا'], ['50', 'التزام أقل من 50%'], ['75', 'التزام أقل من 75%'], ['full', 'التزام كامل 100%']])}
    <details class="mcols"><summary class="sec">الأعمدة${H.size ? ` <span class="mhc">${H.size} مخفي</span>` : ''}</summary><div class="mpop">
      <b>البيانات الأساسية</b>${BASE.filter(([k]) => k !== 'name').map(([k, t]) => ck(k, t)).join('')}
      <b>صفوف الرأس</b>${HROWS.map(([k, t]) => ck(k, t)).join('')}
      <b>الأشهر</b>${mo.d.months.map((m) => ck('m:' + m, monthName(m))).join('')}${ck('tot', 'مجموع حضور الطفل بالشهر')}
      <button type="button" class="sec" data-act="bMoShowAll">إظهار الكل</button></div></details>
    <button type="button" class="sec" data-act="bMoClear" title="مسح البحث والفلاتر">مسح</button></div><div id="motab"></div>`;
  e.querySelectorAll('[data-mf]').forEach((x) => x.addEventListener(x.type === 'search' ? 'input' : 'change', () => { f[x.dataset.mf] = x.value; clearTimeout(paintTable.t); paintTable.t = setTimeout(paintTable, x.type === 'search' ? 180 : 0); }));
  e.querySelectorAll('[data-mh]').forEach((x) => x.addEventListener('change', () => { x.checked ? H.delete(x.dataset.mh) : H.add(x.dataset.mh); saveHide(); paintTable(); }));
  paintTable();
}
function paintTable() {
  const e = $('#motab'), d = mo.d; if (!e || !d) return; const H = hidden(), f = mo.f;
  const keep = d.cols.map((c, i) => [c, i]).filter(([c]) => (!mo.cat || (mo.cat === '-' ? !c.cat : c.cat === mo.cat)) && !H.has('m:' + c.month));
  if (!keep.length) { e.innerHTML = '<div class="small">لا أنشطة ظاهرة ضمن هذه المعايير (تحقق من فلتر التصنيف أو الأشهر المخفية).</div>'; return; }
  const months = d.months.filter((m) => keep.some(([c]) => c.month === m)), base = BASE.filter(([k]) => k === 'name' || !H.has(k)), hr = HROWS.filter(([k]) => !H.has(k)).map(([k]) => k), tot = !H.has('tot');
  const span = (arr, fn) => { const out = []; for (const x of arr) { const k = fn(x); const l = out[out.length - 1]; if (l && l.k === k) l.n++; else out.push({ k, n: 1, x }); } return out; };
  // التزام الطفل ضمن الأعمدة الظاهرة: أنشطته فقط (التي حضرها مرة على الأقل في الجدول)
  const stat = (r) => { const mine = new Set(d.cols.map((c, i) => (r.cells[i] ? c.activityId : null)).filter(Boolean)); let a = 0, x = 0;
    for (const [c, i] of keep) if (mine.has(c.activityId)) { a += r.cells[i]; x += r.den[i]; }
    const mt = months.map((m) => keep.reduce((s, [c, i]) => s + (c.month === m ? r.cells[i] : 0), 0)); return { pct: x ? a / x : null, mt }; };
  const q = (f.q || '').trim();
  const rows = d.rows.map((r) => ({ r, s: stat(r) })).filter(({ r, s }) => { const b = r.b;
    if (q && !b.name.includes(q)) return false; if (f.sex && b.sex !== f.sex) return false;
    if (f.st && (f.st === '-' ? b.status : b.status !== f.st)) return false; if (f.prev && (f.prev === '-' ? b.previous : b.previous !== f.prev)) return false;
    if (f.dis && !!b.disability !== (f.dis === '1')) return false;
    if (f.att === 'gap' && !s.mt.some((v) => v === 0)) return false; if (f.att === 'full' && s.pct !== 1) return false;
    if (/^\d+$/.test(f.att || '') && !(s.pct != null && s.pct < +f.att / 100)) return false; return true; });
  const noCat = keep.filter(([c]) => !c.cat || !c.nature).length, noSt = d.rows.filter((r) => !r.b.status || !r.b.previous).length;
  const R = 1 + hr.length + 1; // الشهر + صفوف الرأس الظاهرة + المنفَّذ
  const X = (k, t) => `<button type="button" class="mx-x" data-act="bMoHide" data-k="${k}" title="إخفاء «${esc(t)}» (تُعاد من قائمة الأعمدة)" aria-label="إخفاء ${esc(t)}">×</button>`;
  const lab = (t, k) => `<th class="ml">${t}${k ? X(k, t) : ''}</th>`;
  const head = [`<tr>${base.length ? `<th colspan="${base.length}" rowspan="${R}" class="mb">البيانات الأساسية</th>` : ''}${lab('الشهر')}${span(keep, ([c]) => c.month).map((g) => `<th colspan="${g.n}" class="mm">${monthName(g.k)}${X('m:' + g.k, monthName(g.k))}</th>`).join('')}${tot ? `<th colspan="${months.length}" rowspan="${R}" class="mm mtot">مجموع الطفل بالشهر${X('tot', 'مجموع الطفل بالشهر')}</th>` : ''}</tr>`];
  if (hr.includes('cat')) head.push(`<tr>${lab('التصنيف', 'cat')}${span(keep, ([c]) => c.month + '|' + c.cat).map((g) => `<th colspan="${g.n}" class="${g.x[0].cat ? '' : 'miss'}">${esc(g.x[0].cat || '؟')}</th>`).join('')}</tr>`);
  if (hr.includes('nat')) head.push(`<tr>${lab('النوع', 'nat')}${keep.map(([c]) => `<th class="${c.nature ? '' : 'miss'}">${esc(c.nature || '؟')}</th>`).join('')}</tr>`);
  head.push(`<tr>${lab('المنفَّذ')}${keep.map(([c]) => `<th class="mx" ${c.groups.length > 1 ? `title="${esc(c.groups.map(([g, n]) => `مجموعة ${g}: ${n}`).join(' · '))}"` : ''}>${c.executed}${c.groups.length > 1 ? '<sup>*</sup>' : ''}</th>`).join('')}</tr>`);
  if (hr.includes('sub')) head.splice(head.length - 1, 0, `<tr>${lab('المادة', 'sub')}${span(keep, ([c]) => c.month + '|' + (c.subject || '#' + c.activityId)).map((g) => `<th colspan="${g.n}">${esc(g.x[0].subject)}</th>`).join('')}</tr>`);
  head.push(`<tr class="mh">${base.map(([k, t]) => `<th class="b-${k}">${t}${k === 'name' ? '' : X(k, t)}</th>`).join('')}${lab('النشاط')}${keep.map(([c]) => `<th class="ma" title="${esc(c.name)}">${esc(c.name)}</th>`).join('')}${tot ? months.map((m) => `<th class="mt">${esc(monthName(m).split(' ')[0])}</th>`).join('') : ''}</tr>`);
  const today = iso(new Date());
  const cell = { num: (b, n) => n + 1, name: (b) => `<button class="lnk" data-act="bMoKid" data-id="${b.id}" title="${esc(b.name)}">${esc(b.name)}</button>`, age: (b) => ageAt(b, today) ?? '', sex: (b) => (b.sex === 'M' ? 'ذكر' : 'أنثى'),
    dis: (b) => (b.disability ? 'نعم' : 'لا'), dtype: (b) => esc(b.disabilityType || ''), st: (b) => esc(b.status || '—'), prev: (b) => esc(b.previous || '—') };
  const miss = (k, b) => (k === 'st' && !b.status) || (k === 'prev' && !b.previous);
  const body = rows.map(({ r, s }, n) => `<tr>${base.map(([k]) => `<td class="b-${k}${miss(k, r.b) ? ' miss' : ''}">${cell[k](r.b, n)}</td>`).join('')}<td class="ml">${s.pct == null ? '' : `<span class="${s.pct < 0.75 ? 'lowt' : 'okt'}">${Math.round(s.pct * 100)}%</span>`}</td>`
    + keep.map(([c, i]) => { const v = r.cells[i], n = r.den[i]; return `<td class="mc ${v ? (v / n < 0.5 ? 'low' : 'ok') : 'z'}" data-act="bMoCell" data-id="${r.b.id}" data-m="${c.month}" title="${esc(c.name)} — ${monthName(c.month)}: حضر ${v} من ${n}${n !== c.executed ? ' (جلسات مجموعته)' : ''}">${v || ''}</td>`; }).join('')
    + (tot ? s.mt.map((v) => `<td class="mt${v ? '' : ' zt'}">${v}</td>`).join('') : '') + '</tr>').join('');
  e.innerHTML = `<div class="small mcount">يظهر <b>${rows.length}</b> من ${d.rows.length} طفل · ${keep.length} عمود نشاط في ${months.length} شهر${noCat ? ` · <b class="warnt">${noCat} عمود بلا تصنيف أو نوع</b>` : ''}${noSt ? ` · <b class="warnt">${noSt} طفل بلا «الحالة» أو «مشارك سابق»</b>` : ''}</div>
  <div class="tw mtw"><table class="mtab"><thead>${head.join('')}</thead><tbody>${body || `<tr><td colspan="${base.length + 1 + keep.length + (tot ? months.length : 0)}" class="small">لا أطفال مطابقون للفلاتر.</td></tr>`}</tbody></table></div>
  <div class="small mnote">عمود «النشاط» في صف الطفل = نسبة التزامه في الأنشطة الظاهرة التي يحضرها. <sup>*</sup> نُفِّذ بأكثر من مجموعة؛ مرّر المؤشر لترى كل مجموعة.</div>`;
  stick(e.querySelector('.mtab'));
}
// تثبيت صفوف الرأس وعمودي # والاسم بقياس فعلي (ارتفاعات الصفوف تتغير مع الإخفاء والالتفاف)
function stick(t) {
  if (!t) return; let top = 0;
  for (const tr of t.tHead.rows) { for (const th of tr.cells) th.style.top = top + 'px'; top += tr.getBoundingClientRect().height; }
  const num = t.querySelector('.mh .b-num'), w = num ? num.getBoundingClientRect().width : 0;
  t.querySelectorAll('.b-num').forEach((x) => { x.classList.add('sx'); x.style.insetInlineStart = '0px'; });
  t.querySelectorAll('.b-name').forEach((x) => { x.classList.add('sx'); x.style.insetInlineStart = w + 'px'; });
}
// ---- تقرير حضور مستفيد واحد ← تفاصيل النشاط (نافذة منبثقة بطبقتين مع رجوع) ----
const rt = { id: '', projectId: '', from: '', to: '', view: 'child', act: '', actP: '', center: '' };
const nm = (m, id) => esc(m.get(id) || id || '');
function rateBar(extra) {
  const lab = periodLabel(rt.from, rt.to), all = !rt.from && !rt.to;
  return `<div class="rate-bar">${extra}<label>من<input type="date" id="rt-from" value="${rt.from}"></label><label>إلى<input type="date" id="rt-to" value="${rt.to}"></label>
  <span class="mnav"><button type="button" class="sec" data-act="bRateM" data-d="-1" title="الشهر السابق">السابق</button><button type="button" class="${lab && !all ? '' : 'sec'} mcur" data-act="bRateM" data-d="0" title="هذا الشهر">${lab && !all ? lab : 'هذا الشهر'}</button><button type="button" class="sec" data-act="bRateM" data-d="1" title="الشهر التالي">التالي</button></span>
  <button type="button" class="${all ? '' : 'sec'}" data-act="bRateAll">كامل المدة</button></div>`;
}
function rateModal() { return rt.view === 'act' ? actModal() : childModal(); }
function childModal() {
  const db = ctx.db, b = db.beneficiaries.find((x) => x.id === rt.id); if (!b) return;
  const pids = [...new Set(db.sessions.filter((s) => s.mode === 'roll' && (s.attendance || []).includes(b.id)).map((s) => s.projectId))];
  const ps = db.projects.filter((p) => pids.includes(p.id)); if (rt.projectId && !pids.includes(rt.projectId)) rt.projectId = '';
  const r = childRates(db, b.id, rt), multi = !rt.projectId && ps.length > 1, pn = new Map(db.projects.map((p) => [p.id, p.name]));
  const bar = (x) => x == null ? '—' : `<span class="rbar ${x < 75 ? 'low' : ''}"><i style="width:${x}%"></i></span> <b>${x}%</b>`;
  const row = (x, tot) => `<tr${tot ? ' class="tot"' : ''}><td>${tot ? 'الإجمالي' : `<button class="lnk act" data-act="bRateAct" data-a="${esc(x.activityId)}" data-p="${esc(x.projectId)}" data-c="${esc(x.centerId || '')}" title="تفاصيل النشاط: لقاءاته والأطفال المنتسبون له">${esc(x.name)} ←</button>` + (multi ? ` <span class="small">· ${nm(pn, x.projectId)}</span>` : '')}</td><td>${x.executed}</td><td>${x.attended}</td><td>${x.absent}</td><td>${bar(x.pct)}</td></tr>`;
  const sel = ps.length > 1 ? `<label>المشروع<select id="rt-p"><option value="">كل مشاريعه</option>${ps.map((p) => `<option value="${esc(p.id)}" ${p.id === rt.projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : '';
  openAtts(`<div class="modal-h"><h3>الحضور والغياب: ${esc(b.name)}</h3><button class="sec" data-act="bAttsClose">إغلاق</button></div>${rateBar(sel)}
  ${r.rows.length ? `<div class="tw"><table class="rate-t"><tr><th>النشاط</th><th>نُفِّذ</th><th>حضر</th><th>غاب</th><th>النسبة</th></tr>${r.rows.map((x) => row(x)).join('')}${r.rows.length > 1 ? row(r.total, true) : ''}</table></div>` : '<p class="small">لا جلسات منفذة لأنشطته ضمن هذه الفترة.</p>'}
  <p class="small">«نُفِّذ» = جلسات كشف الأسماء للنشاط في مركزه منذ انتسابه (ولمجموعته إن قُسّم النشاط لمجموعات). تظهر الأنشطة التي حضرها مرة على الأقل فقط، والجلسات المسجلة بالأعداد لا تدخل لأنها بلا أسماء. اضغط اسم النشاط لتفاصيله.</p>`, 'wide');
  $('#rt-p')?.addEventListener('change', (e) => { rt.projectId = e.target.value; rateModal(); });
  wireDates();
}
function actModal() {
  const db = ctx.db, d = activityDetail(db, rt.actP, rt.act, rt); if (!d) { rt.view = 'child'; return rateModal(); }
  const b = db.beneficiaries.find((x) => x.id === rt.id), a = d.activity, k = d.kpi, ctr = new Map(db.centers.map((c) => [c.id, c.name]));
  const cs = [...new Set(db.sessions.filter((s) => s.projectId === rt.actP && s.activityId === rt.act).map((s) => s.centerId))];
  const sel = `<label>المركز<select id="rt-c"><option value="">كل المراكز</option>${cs.map((c) => `<option value="${esc(c)}" ${c === rt.center ? 'selected' : ''}>${nm(ctr, c)}</option>`).join('')}</select></label>`;
  const info = [a.type && ['النوع', a.type], a.group && ['الفئة', a.group], a.ageMin != null && a.ageMax != null && ['العمر', `${a.ageMin}–${a.ageMax}`], ['المشروع', d.project.name], d.project.donor && ['المانح', d.project.donor]].filter(Boolean);
  const kp = (v, t, c = '') => `<div class="rk ${c}"><b>${v}</b><span>${t}</span></div>`;
  const ses = d.sessions.map((s) => `<tr><td>${s.date}</td>${rt.center ? '' : `<td>${nm(ctr, s.centerId)}</td>`}<td>${esc(s.educator)}${s.grp ? ` <span class="small">· م ${esc(s.grp)}</span>` : ''}</td><td>${s.present}${s.mode === 'roll' ? '' : ' <span class="small">(أعداد)</span>'}</td><td><button class="sec mini" data-act="bRateSess" data-id="${s.id}" title="${s.sheetId ? 'فتح كشف الحضور' : 'فتح الجلسة'}">فتح</button></td></tr>`).join('');
  const kids = d.kids.map((x) => `<tr class="${x.id === rt.id ? 'me' : ''}"><td><button class="lnk" data-act="bRateKid" data-id="${x.id}" title="تقرير حضوره">${esc(x.name)}</button></td><td>${x.executed}</td><td>${x.attended}</td><td>${x.absent}</td><td class="${x.pct < 75 ? 'lowt' : 'okt'}"><b>${x.pct}%</b></td></tr>`).join('');
  openAtts(`<div class="modal-h"><div class="rh"><button class="sec" data-act="bRateBack" title="رجوع">→ ${b ? esc(b.name) : 'رجوع'}</button><h3>${esc(a.name)}</h3></div><button class="sec" data-act="bAttsClose">إغلاق</button></div>
  <p class="rinfo">${info.map(([t, v]) => `<span><span class="small">${t}:</span> ${esc(v)}</span>`).join('')}</p>${rateBar(sel)}
  <div class="rkpi">${kp(k.done + (k.planned ? ` <small>/ ${k.planned}</small>` : ''), 'جلسات منفذة' + (k.planned ? ' / مخططة' : ''))}${kp(k.unique, 'طفل حضر (بلا تكرار)')}${kp(k.attendance, 'مرات الحضور')}${kp(k.avg, 'متوسط الحضور للجلسة')}${k.avgPct == null ? '' : kp(k.avgPct + '%', 'متوسط نسبة الالتزام', k.avgPct < 75 ? 'low' : '')}</div>
  <div class="rgrid"><section><h4>اللقاءات (${d.sessions.length})</h4>${ses ? `<div class="tw"><table class="rate-t"><tr><th>التاريخ</th>${rt.center ? '' : '<th>المركز</th>'}<th>المنشط</th><th>الحضور</th><th></th></tr>${ses}</table></div>` : '<p class="small">لا لقاءات ضمن الفترة.</p>'}</section>
  <section><h4>الأطفال المنتسبون (${d.kids.length})</h4>${kids ? `<div class="tw"><table class="rate-t"><tr><th>الاسم</th><th>نُفِّذ</th><th>حضر</th><th>غاب</th><th>النسبة</th></tr>${kids}</table></div>` : '<p class="small">لا أطفال بكشف أسماء لهذا النشاط ضمن الفترة.</p>'}</section></div>
  <p class="small">الأطفال مرتبون من الأقل التزامًا. اضغط اسم طفل لتقريره، أو «فتح» للانتقال إلى اللقاء نفسه.</p>`, 'wide');
  $('#rt-c').addEventListener('change', (e) => { rt.center = e.target.value; rateModal(); });
  wireDates();
}
function wireDates() { for (const k of ['from', 'to']) $('#rt-' + k).addEventListener('change', (e) => { rt[k] = e.target.value; rateModal(); }); }
function openAtts(html, cls = '') {
  $('#attmodal')?.remove(); const m = document.createElement('div'); m.id = 'attmodal'; m.innerHTML = `<div class="modal-box ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  m.addEventListener('mousedown', (e) => { if (e.target === m) m.remove(); }); document.body.append(m);
}
async function loadAtt(b) { st.keep = (b?.attachments || []).map((a) => ({ ...a })); st.pend = []; st.gone = []; st.have = await fileIds(); }
async function shrink(file) {
  if (!/^image\/(jpe?g|png|webp|bmp)$/i.test(file.type)) return file;
  try { const bm = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bm.width, bm.height)), c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
    const bl = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8)); return bl && bl.size < file.size ? new File([bl], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file; } catch { return file; }
}
const read = () => {
  const g = (i) => ($(i)?.value ?? '').trim(), dis = g('#bdis') === '1';
  return { name: g('#bn').replace(/\s+/g, ' '), sex: g('#bs'), age: g('#ba') === '' ? null : +g('#ba'), dob: g('#bd') || null, disability: dis, disabilityType: dis ? g('#bdt') : '', disabilityOther: dis && g('#bdt') === 'أخرى' ? g('#bdo') : '', phone: normPhone(g('#bp')), nationalId: digits(g('#bnid')), email: g('#bem').toLowerCase(), emergencyName: g('#ben'), emergencyPhone: normPhone(g('#bep')), status: g('#bst'), previous: g('#bprev') };
};
async function delBnfFull(id) {
  const db = ctx.db; db.sessions.forEach((s) => s.attendance && (s.attendance = s.attendance.filter((x) => x !== id)));
  db.sheets.forEach((sh) => { const had = [sh.roster, sh.rosterP].some((a) => a?.includes(id)); if (!had) return; sh.roster = (sh.roster || []).filter((x) => x !== id); sh.rosterP = (sh.rosterP || []).filter((x) => x !== id); sh.meetings.forEach((m) => (m.present = m.present.filter((x) => x !== id))); commitSheet(db, sh); });
  const b = db.beneficiaries.find((x) => x.id === id); for (const a of b?.attachments || []) if (a.kind === 'file') await delFile(a.id);
  db.beneficiaries = db.beneficiaries.filter((x) => x.id !== id);
}
export function bnfActions({ toast, ask, save, rerender, dl }) {
  document.addEventListener('input', (e) => { if (e.target.dataset?.chk && $('#bnform')?.contains(e.target)) paint(e.target); });
  document.addEventListener('change', (e) => {
    const t = e.target; if (!$('#bnform')?.contains(t)) return;
    if (t.id === 'bdis') { $('#bdtw').hidden = t.value !== '1'; if (t.value !== '1') { $('#bdt').value = ''; $('#bdo').value = ''; } showOther(); }
    else if (t.id === 'bdt') { if (t.value !== 'أخرى') $('#bdo').value = ''; showOther(); if (t.value === 'أخرى') $('#bdo').focus(); }
    else if (t.id === 'at-kind') { $('#at-fw').hidden = t.value !== 'file'; $('#at-uw').hidden = t.value !== 'link'; }
  });
  const X = {
    async bEdit(t) { st.edit = t.dataset.id; await loadAtt(cur()); vBnf(); scrollTo({ top: 0, behavior: 'smooth' }); },
    bDraft() { if (!bnfAuto(true)) return toast('اكتب بعض البيانات أولاً'); toast('حُفظ كمسودة'); vBnf(); },
    async bAtts(t) {
      const b = ctx.db.beneficiaries.find((x) => x.id === t.dataset.id); if (!b) return; const have = await fileIds();
      const rows = (b.attachments || []).map((a) => { const miss = a.kind === 'file' && !have.has(a.id);
        return `<tr><td>${esc(a.title || a.name || a.url)}</td><td>${esc(TYPE[a.type] || a.type)}</td><td>${a.kind === 'link' ? 'رابط' : 'ملف'}</td><td>${miss ? '<span class="badge b-warn">غير موجود على هذا الجهاز</span>' : `<button data-act="bAttOpen" data-bid="${b.id}" data-id="${a.id}">فتح</button>`}</td></tr>`; }).join('');
      openAtts(`<div class="modal-h"><h3>مرفقات: ${esc(b.name)}</h3><button class="sec" data-act="bAttsClose">إغلاق</button></div><div class="tw"><table><tr><th>العنوان</th><th>النوع</th><th>الصيغة</th><th></th></tr>${rows}</table></div>`);
    },
    bEnr(t) { enrModal(t.dataset.id); },
    bEnrSet(t) {
      const { id, p, do: a } = t.dataset; if (a === 'end') endEnrollment(ctx.db, id, p); else if (a === 'on') reactivate(ctx.db, id, p); else ensureEnrollment(ctx.db, id, p);
      save(); enrModal(id); paintList();
    },
    bAttsClose() { $('#attmodal')?.remove(); },
    bTab(t) { st.tab = t.dataset.t; vBnf(); },
    bMoHide(t) { hidden().add(t.dataset.k); saveHide(); paintMonthly(); },
    bMoClear() { mo.f = {}; paintMonthly(); },
    bMoShowAll() { hidden().clear(); saveHide(); paintMonthly(); },
    async bMoX() { const p = ctx.db.projects.find((x) => x.id === mo.p); if (!p) return; const { exportBTT } = await import('../core/xlsx-export.js'); dl(await exportBTT(ctx.db, p.id), `BTT_${p.name}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); },
    bMoCell(t) { const m = t.dataset.m; Object.assign(rt, { id: t.dataset.id, projectId: mo.p, from: m + '-01', to: lastDay(m), view: 'child' }); rateModal(); },
    bMoKid(t) { Object.assign(rt, { id: t.dataset.id, projectId: mo.p, from: mo.from ? mo.from + '-01' : '', to: mo.to ? lastDay(mo.to) : '', view: 'child' }); rateModal(); },
    bSel(t) { t.checked ? st.sel.add(t.dataset.id) : st.sel.delete(t.dataset.id); paintList(); },
    bSelAll(t) { if (t.checked) st.all.forEach((id) => st.sel.add(id)); else st.all.forEach((id) => st.sel.delete(id)); paintList(); },
    bSelNone() { st.sel.clear(); paintList(); },
    async bBulk() {
      const a = $('#bk-st').value, b = $('#bk-prev').value; if (!a && !b) return toast('اختر قيمة للتطبيق');
      if (!(await ask(`تطبيق على ${st.sel.size} مستفيد؟`))) return;
      let n = 0; for (const x of ctx.db.beneficiaries) { if (!st.sel.has(x.id)) continue; if (a) x.status = a === '-' ? '' : a; if (b) x.previous = b === '-' ? '' : b; n++; }
      save(); st.sel.clear(); paintList(); toast(`حُدِّث ${n} مستفيد`);
    },
    bRate(t) { Object.assign(rt, { id: t.dataset.id, projectId: '', from: '', to: '', view: 'child' }); rateModal(); },
    bRateM(t) { const d = +t.dataset.d; Object.assign(rt, monthShift(d ? rt.from : '', d)); rateModal(); },
    bRateAll() { rt.from = rt.to = ''; rateModal(); },
    bRateAct(t) { Object.assign(rt, { view: 'act', act: t.dataset.a, actP: t.dataset.p, center: t.dataset.c || '' }); rateModal(); },
    bRateBack() { rt.view = 'child'; rateModal(); },
    bRateKid(t) { Object.assign(rt, { id: t.dataset.id, view: 'child', projectId: rt.actP }); rateModal(); },
    bRateSess(t) { const s = ctx.db.sessions.find((x) => x.id === t.dataset.id); if (!s) return; $('#attmodal')?.remove(); ctx.openSess?.(s); },
    bfReset() { st.f = {}; st.q = ''; vBnf(); },
    async uqXl() {
      const { r } = uqRun(), wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('بلا تكرار', { views: [{ rightToLeft: true }] }), lab = { act: 'النشاط', center: 'المركز', project: 'المشروع' }[uq.by];
      ws.addRow(['الفترة', `${uq.from || 'البداية'} → ${uq.to || 'النهاية'}`]); ws.addRow([]); ws.addRow([lab, 'المشروع', 'الجلسات', 'مرات الحضور (بتكرار)', 'مستفيدون بلا تكرار', 'ذكور', 'إناث', 'ذكور (إعاقة)', 'إناث (إعاقة)', 'حضور بالأعداد (بلا هوية)']); ws.getRow(3).font = { bold: true };
      for (const x of [...r.rows, r.total]) ws.addRow([x.name, uq.by === 'act' && x !== r.total ? x.project : '', x.sessions, x.instances, x.unique, x.cats.M, x.cats.F, x.cats.CWD_M, x.cats.CWD_F, x.blind]);
      ws.getRow(ws.rowCount).font = { bold: true }; [38, 28, 10, 18, 18, 9, 9, 13, 13, 20].forEach((w, i) => (ws.getColumn(i + 1).width = w));
      await dl(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'المستفيدون-بلا-تكرار.xlsx');
    },
    bCancel() { st.edit = null; st.keep = []; st.pend = []; vBnf(); },
    async bSave() {
      const b0 = cur(), r = read(); if (!r.name) { $('#bn').focus(); return toast('الاسم مطلوب'); }
      if (r.phone && !phoneOkStrict(r.phone)) { $('#bp').focus(); return toast('رقم الجوال غير صحيح: 10 أرقام تبدأ بـ 059 أو 056'); }
      if (r.emergencyPhone && !phoneOkStrict(r.emergencyPhone)) { $('#bep').focus(); return toast('هاتف الطوارئ غير صحيح'); }
      if (r.email && !emailOk(r.email)) { $('#bem').focus(); return toast('البريد الإلكتروني غير صحيح'); }
      if (r.nationalId && idState(r.nationalId).s === 'bad') { $('#bnid').focus(); return toast('رقم الهوية 9 أرقام'); }
      if (r.disability && !r.disabilityType) { $('#bdt').focus(); return toast('اختر نوع الإعاقة'); }
      if (r.disabilityType === 'أخرى' && !r.disabilityOther) { showOther(); $('#bdo').focus(); return toast('اكتب نوع الإعاقة (أخرى)'); }
      if (!r.disabilityOther) delete r.disabilityOther;
      if (r.age != null && (!Number.isInteger(r.age) || r.age < 0 || r.age > 120)) return toast('العمر غير صحيح');
      if (nameState(r.name).s === 'bad' && !(await ctx.ask(`الاسم أقل من ${nameNeed()} مقاطع. حفظ رغم ذلك؟`))) return;
      const dup = ctx.db.beneficiaries.find((x) => x.id !== b0?.id && x.name.trim() === r.name && x.sex === r.sex); if (dup && !(await ctx.ask('يوجد مستفيد بنفس الاسم والجنس. حفظ رغم ذلك؟'))) return;
      if (r.dob) r.age = null;
      // المرفقات: نكتب الملفات الجديدة ونحذف المحذوفة
      for (const a of st.pend) if (a.kind === 'file') await putFile(a.id, a.blob);
      for (const id of st.gone) await delFile(id);
      const att = [...st.keep, ...st.pend].map(({ blob, ...m }) => m), now = new Date().toISOString();
      if (b0) Object.assign(b0, r, { attachments: att, updatedAt: now }); else { const nb = { id: uid('b'), ...r, attachments: att, createdAt: now }; ctx.db.beneficiaries.push(nb); const pj = $('#bproj')?.value; if (pj) ensureEnrollment(ctx.db, nb.id, pj); }
      if (!att.length) { const x = b0 || ctx.db.beneficiaries.at(-1); delete x.attachments; }
      if (st.draftId) delDraft(st.draftId); st.draftId = null; st.edit = null; st.keep = []; st.pend = []; st.gone = []; save(); toast(b0 ? 'حُفظ التعديل' : 'أُضيف المستفيد'); vBnf();
    },
    async bDel(t) { const b = ctx.db.beneficiaries.find((x) => x.id === t.dataset.id); if (ctx.db.sessions.some((s) => s.attendance?.includes(b.id)) && !(await ask('للمستفيد حضور مسجّل؛ سيُحذف من الجلسات أيضًا. متابعة؟'))) return; if ((b.attachments || []).length && !(await ask('ستُحذف مرفقاته أيضًا. متابعة؟'))) return; await delBnfFull(b.id); if (st.edit === b.id) st.edit = null; save(); vBnf(); },
    async bAttAdd() {
      const type = $('#at-type').value, kind = $('#at-kind').value, title = $('#at-title').value.trim();
      if (kind === 'link') { const u = $('#at-url').value.trim(); if (!urlOk(u)) return toast('أدخل رابطًا صحيحًا يبدأ بـ https://'); st.pend.push({ id: uid('a'), kind, type, title, url: u }); }
      else { let f = $('#at-file').files[0]; if (!f) return toast('اختر ملفًا'); f = await shrink(f); if (f.size > ATT_MAX) return toast(`الملف أكبر من ${fmtSize(ATT_MAX)}`); st.pend.push({ id: uid('a'), kind, type, title, name: f.name, mime: f.type, size: f.size, blob: f }); }
      $('#batt').innerHTML = attHtml();
    },
    bAttDel(t) { const id = t.dataset.id, k = st.keep.findIndex((a) => a.id === id); if (k >= 0) { const [a] = st.keep.splice(k, 1); if (a.kind === 'file') st.gone.push(a.id); } else st.pend = st.pend.filter((a) => a.id !== id); $('#batt').innerHTML = attHtml(); },
    async bAttOpen(t) {
      const a = (t.dataset.bid ? ctx.db.beneficiaries.find((x) => x.id === t.dataset.bid)?.attachments || [] : attList()).find((x) => x.id === t.dataset.id); if (!a) return; if (a.kind === 'link') return window.open(a.url, '_blank', 'noopener');
      const bl = a.blob || (await getFile(a.id)); if (!bl) return toast('الملف غير موجود على هذا الجهاز'); const u = URL.createObjectURL(bl);
      if (/^image\/|pdf$/.test(bl.type)) window.open(u, '_blank'); else Object.assign(document.createElement('a'), { href: u, download: a.name || 'file' }).click(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    },
    async bTpl() {
      const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('المستفيدون', { views: [{ rightToLeft: true }] }), H = ['الاسم', 'الجنس', 'العمر', 'تاريخ الميلاد', 'الإعاقة', 'نوع الإعاقة', 'الحالة (نازح/مقيم)', 'مشارك سابق في النوى', 'الجوال', 'الهوية', 'البريد', 'اسم الطوارئ', 'هاتف الطوارئ'];
      ws.addRow(H); ws.addRow(['محمد أحمد علي سالم', 'ذكر', 12, '', 'لا', '', 'نازح', 'لا', '0591234567', '123456789', 'example@gmail.com', 'أحمد سالم (الأب)', '0561234567']); ws.addRow(['سلمى خالد محمود عطية', 'أنثى', '', '2014-05-20', 'نعم', 'حركية', 'مقيم', 'نعم', '0561112233', '', '', '', '']);
      ws.columns.forEach((c) => (c.width = 22)); ws.eachRow((r, i) => r.eachCell((c) => { c.font = { name: 'Sakkal Majalla', size: 13, bold: i === 1, color: i === 1 ? { argb: 'FFFFFFFF' } : undefined }; if (i === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFA21008' } }; }));
      const n = wb.addWorksheet('تعليمات'); n.addRows([['الاسم والجنس مطلوبان؛ الجنس: ذكر/أنثى.'], ['الجوال: 10 أرقام تبدأ بـ 059 أو 056. الهوية: 9 أرقام.'], ['الإعاقة: نعم/لا، ونوعها من القائمة المعرّفة في البرنامج.'], ['احذف صفّي المثال قبل الاستيراد.']]); n.getColumn(1).width = 70; n.eachRow((r) => (r.getCell(1).font = { name: 'Sakkal Majalla', size: 13 }));
      dl(await wb.xlsx.writeBuffer(), 'nawa-beneficiaries-template.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    },
    async bImp() {
      const f = $('#bimp').files[0]; if (!f) return toast('اختر ملفًا'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await f.arrayBuffer()); const ws = wb.worksheets[0];
      const head = ws.getRow(1).values.map((v) => String(v?.result ?? v ?? '').trim()), col = (re, not) => head.findIndex((h) => h && re.test(h) && !(not && not.test(h)));
      const C = { n: col(/اسم|name/i, /طوارئ|emergency/i), a: col(/عمر|age/i), s: col(/جنس|sex|gender/i), dob: col(/ميلاد|dob|birth/i), dt: col(/نوع.*[إا]عاقة|disab.*type|type.*disab/i), d: col(/[إا]عاقة|disab/i, /نوع|type/i), p: col(/هاتف|جوال|phone|mobile/i, /طوارئ|emergency/i), id: col(/هوية|national|\bid\b/i), em: col(/بريد|e-?mail/i), en: col(/(طوارئ.*اسم|اسم.*طوارئ)|emergency.*name/i), st: col(/الحالة|نازح|مقيم|status/i), pv: col(/سابق|previous/i), ep: col(/(طوارئ.*(هاتف|جوال))|((هاتف|جوال).*طوارئ)|emergency.*(phone|mobile)/i) };
      if (C.n < 1) return toast('لم أجد عمود الاسم'); const db = ctx.db, seen = new Set(db.beneficiaries.map((b) => b.name.trim() + '|' + b.sex));
      const R = { n: 0, upd: 0, noSex: 0, dup: 0, bp: 0, bi: 0, be: 0, short: 0, bt: 0 }, cell = (r, c) => { if (c < 1) return ''; const v = r.getCell(c).value; return v instanceof Date ? iso(v) : String(v?.result ?? v?.text ?? v ?? '').trim(); };
      ws.eachRow((r, i) => {
        if (i === 1) return; const name = cell(r, C.n).replace(/\s+/g, ' '); if (!name) return; const sx = cell(r, C.s);
        const sex = /^(ذكر|m|male)$/i.test(sx) ? 'M' : /^(أنثى|انثى|f|female)$/i.test(sx) ? 'F' : null; if (!sex) { R.noSex++; return; }
        const stv = cell(r, C.st).replace(/\s+/g, ''), st = /^نازح/.test(stv) ? 'نازح' : /^مقيم/.test(stv) ? 'مقيم' : '', pvv = cell(r, C.pv), pv = /^(نعم|yes|1|true)$/i.test(pvv) ? 'نعم' : /^(لا|no|0|false)$/i.test(pvv) ? 'لا' : '';
        if (seen.has(name + '|' + sex)) { const o = db.beneficiaries.find((x) => x.name.trim() === name && x.sex === sex); let ch = false; if (o && st && o.status !== st) { o.status = st; ch = true; } if (o && pv && o.previous !== pv) { o.previous = pv; ch = true; } ch ? R.upd++ : R.dup++; return; }
        const b = { id: uid('b'), name, sex, age: null, dob: null, disability: /^(نعم|yes|1|true)$/i.test(cell(r, C.d)) || !!cell(r, C.dt), disabilityType: '', ...(st ? { status: st } : {}), ...(pv ? { previous: pv } : {}) };
        const dob = cell(r, C.dob); if (/^\d{4}-\d{2}-\d{2}$/.test(toLatin(dob))) b.dob = toLatin(dob); else { const a = parseInt(toLatin(cell(r, C.a)), 10); b.age = Number.isFinite(a) ? a : null; }
        const dt = cell(r, C.dt); if (b.disability) { if (DTYPES.includes(dt)) b.disabilityType = dt; else if (dt) { b.disabilityType = 'أخرى'; b.disabilityOther = dt; R.bt++; } }
        const ph = normPhone(cell(r, C.p)); if (ph) { if (phoneOkStrict(ph)) b.phone = ph; else R.bp++; } const ep = normPhone(cell(r, C.ep)); if (ep) { if (phoneOkStrict(ep)) b.emergencyPhone = ep; else R.bp++; }
        const id = digits(cell(r, C.id)); if (id) { if (/^\d{9}$/.test(id)) b.nationalId = id; else R.bi++; } const em = cell(r, C.em).toLowerCase(); if (em) { if (emailOk(em)) b.email = em; else R.be++; } const en = cell(r, C.en); if (en) b.emergencyName = en;
        if (words(name) < nameNeed()) R.short++; db.beneficiaries.push(b); seen.add(name + '|' + sex); R.n++;
      });
      save(); vBnf(); const m = `استُورد ${R.n}` + [R.upd && `حُدِّثت الحالة/المشاركة السابقة لـ ${R.upd} موجودين`, R.noSex && `تخطّي ${R.noSex} بلا جنس واضح`, R.dup && `تخطّي ${R.dup} مكررًا`, R.bp && `${R.bp} هاتفًا غير صالح أُهمل`, R.bi && `${R.bi} هوية غير صالحة أُهملت`, R.be && `${R.be} بريدًا غير صالح أُهمل`, R.short && `${R.short} اسمًا منقوصًا (مستورد)`, R.bt && `${R.bt} نوع إعاقة خارج القائمة`].filter(Boolean).map((x) => ' — ' + x).join('');
      const e = $('#bimsg'); if (e) e.textContent = m; toast(m);
    },
  };
  return X;
}
