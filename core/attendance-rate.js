// نسبة حضور المستفيد لكل نشاط: نُفِّذ / حضر / غاب / النسبة، ضمن فترة اختيارية.
// القاعدة (قرار الإدارة): المقام = جلسات «كشف الأسماء» لهذا النشاط في مركز المستفيد فقط، من تاريخ انتسابه للمشروع (وحتى انتهائه إن انتهى).
// - تُحسب فقط الأنشطة التي حضرها المستفيد مرة على الأقل في المشروع، حتى لا يُعدّ غائبًا عن نشاط لفئة عمرية أو مجموعة ليست له.
// - إن كان النشاط مقسومًا لمجموعات (s.grp) تُحسب جلسات مجموعاته فقط.
// - بداية الانتساب = الأبكر بين تاريخ الانتساب المسجل وأول حضور فعلي (الانتسابات المستنتجة تلقائيًا تحمل تاريخ الاستنتاج لا تاريخ البدء الحقيقي).
// - كل جلسة حضرها تدخل المقام دائمًا، فلا يتجاوز الحضور المنفَّذ.
import { context, sessionCats, sumCats } from './aggregate.js';
const u = (s) => s.units || 1;
const pct = (a, n) => (n ? Math.round((a / n) * 100) : null);

// فهرس مرة واحدة لكل قاعدة بيانات: جلسات roll مجمعة حسب المشروع/النشاط
function index(db) {
  const by = new Map(), att = new Map();
  for (const s of db.sessions) {
    if (s.mode !== 'roll' || !s.date) continue;
    const k = s.projectId + '|' + s.activityId; (by.get(k) || by.set(k, []).get(k)).push(s);
    for (const id of new Set(s.attendance || [])) (att.get(id) || att.set(id, []).get(id)).push(s);
  }
  return { by, att };
}

function oneProject(db, ix, bId, projectId, from, to) {
  const mine = (ix.att.get(bId) || []).filter((s) => s.projectId === projectId);
  if (!mine.length) return [];
  const enr = db.enrollments.find((e) => e.beneficiaryId === bId && e.projectId === projectId);
  const first = mine.reduce((m, s) => (s.date < m ? s.date : m), mine[0].date);
  // مركزه: من الانتساب، وإلا المركز الذي حضر فيه أكثر
  let center = enr?.centerId;
  if (!center) { const c = new Map(); for (const s of mine) c.set(s.centerId, (c.get(s.centerId) || 0) + 1); center = [...c].sort((a, b) => b[1] - a[1])[0]?.[0]; }
  const start = [enr?.start, first].filter(Boolean).sort()[0];
  const end = enr?.status === 'ended' && enr.end ? enr.end : '';
  const lo = [start, from].filter(Boolean).sort().pop(), hi = [end, to].filter(Boolean).sort()[0] || '';
  const acts = new Map(); for (const s of mine) { const g = acts.get(s.activityId) || acts.set(s.activityId, { ids: new Set(), grp: new Set() }).get(s.activityId); g.ids.add(s.id); if (s.grp) g.grp.add(s.grp); }
  const p = db.projects.find((x) => x.id === projectId), names = new Map((p?.activities || []).map((a) => [a.id, a.name]));
  const rows = [];
  for (const [aid, g] of acts) {
    let executed = 0, attended = 0;
    for (const s of ix.by.get(projectId + '|' + aid) || []) {
      if (from && s.date < from || to && s.date > to) continue;
      const hit = g.ids.has(s.id);
      if (!hit) {
        if (s.centerId !== center) continue;
        if (s.date < lo || hi && s.date > hi) continue;
        if (g.grp.size && s.grp && !g.grp.has(s.grp)) continue;
      }
      executed += u(s); if (hit) attended += u(s);
    }
    if (executed) rows.push({ projectId, centerId: center, activityId: aid, name: names.get(aid) || aid, executed, attended, absent: executed - attended, pct: pct(attended, executed) });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}

const total = (rows) => { const executed = rows.reduce((x, r) => x + r.executed, 0), attended = rows.reduce((x, r) => x + r.attended, 0); return { executed, attended, absent: executed - attended, pct: pct(attended, executed) }; };

// تقرير مستفيد واحد. projectId فارغ = كل مشاريعه.
export function childRates(db, bId, { projectId = '', from = '', to = '' } = {}, ix = index(db)) {
  const pids = projectId ? [projectId] : [...new Set((ix.att.get(bId) || []).map((s) => s.projectId))];
  const rows = pids.flatMap((p) => oneProject(db, ix, bId, p, from, to));
  return { rows, total: total(rows) };
}

// لكل المستفيدين دفعة واحدة (لعمود القائمة والتصدير): Map(bId → {rows,total})
export function allRates(db, opts = {}) {
  const ix = index(db), out = new Map();
  for (const id of ix.att.keys()) { const r = childRates(db, id, opts, ix); if (r.rows.length) out.set(id, r); }
  return out;
}

// تفاصيل نشاط: لقاءاته ضمن الفترة/المركز + الأطفال الذين حضروه مع نُفِّذ/حضر/غاب لكل منهم
export function activityDetail(db, projectId, activityId, { center = '', from = '', to = '' } = {}) {
  const p = db.projects.find((x) => x.id === projectId), a = p?.activities.find((x) => x.id === activityId); if (!a) return null;
  const cx = context(db), ix = index(db), people = new Set();
  const sessions = db.sessions.filter((s) => s.projectId === projectId && s.activityId === activityId && (!center || s.centerId === center) && (!from || s.date >= from) && (!to || s.date <= to))
    .sort((x, y) => (y.date || '').localeCompare(x.date || '')).map((s) => { const c = sessionCats(s, cx), n = sumCats(c); if (s.mode === 'roll') for (const id of s.attendance || []) people.add(id);
      return { id: s.id, date: s.date, centerId: s.centerId, educator: s.educator || '', grp: s.grp || '', mode: s.mode, units: u(s), sheetId: s.sheetId || '', present: n, M: c.M + c.CWD_M, F: c.F + c.CWD_F }; });
  const kids = [];
  for (const id of new Set(db.sessions.filter((s) => s.projectId === projectId && s.activityId === activityId && s.mode === 'roll').flatMap((s) => s.attendance || []))) {
    const b = cx.bnf.get(id); if (!b) continue;
    const r = oneProject(db, ix, id, projectId, from, to).find((x) => x.activityId === activityId);
    if (!r || center && r.centerId !== center) continue;
    kids.push({ id, name: b.name, sex: b.sex, centerId: r.centerId, executed: r.executed, attended: r.attended, absent: r.absent, pct: r.pct });
  }
  kids.sort((x, y) => (x.pct ?? 101) - (y.pct ?? 101) || x.name.localeCompare(y.name, 'ar'));
  const done = sessions.reduce((x, s) => x + s.units, 0), att = sessions.reduce((x, s) => x + s.present, 0);
  return { activity: a, project: p, sessions, kids, kpi: { done, planned: a.plannedSessions || 0, attendance: att, unique: people.size, avg: sessions.length ? Math.round(att / sessions.length) : 0, avgPct: kids.length ? Math.round(kids.reduce((x, k) => x + (k.pct || 0), 0) / kids.length) : null } };
}

const AR_M = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
// شهر كامل بإزاحة عن شهر مرجعي (YYYY-MM-DD) أو الشهر الحالي
export function monthShift(base, delta, now = new Date()) {
  const [y, m] = base ? base.split('-').map(Number) : [now.getFullYear(), now.getMonth() + 1];
  const d = (yy, mm, dd) => new Date(Date.UTC(yy, mm, dd)).toISOString().slice(0, 10);
  return { from: d(y, m - 1 + delta, 1), to: d(y, m + delta, 0) };
}
// اسم الفترة إن كانت شهرًا كاملًا
export function periodLabel(from, to) {
  if (!from && !to) return 'كامل المدة';
  const m = from && monthShift(from, 0); if (m && m.from === from && m.to === to) return AR_M[+from.slice(5, 7) - 1] + ' ' + from.slice(0, 4);
  return '';
}

// حدود الفترات السريعة
export function period(kind, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth(), d = (yy, mm, dd) => new Date(Date.UTC(yy, mm, dd)).toISOString().slice(0, 10);
  if (kind === 'month') return { from: d(y, m, 1), to: d(y, m + 1, 0) };
  if (kind === 'prev') return { from: d(y, m - 1, 1), to: d(y, m, 0) };
  return { from: '', to: '' };
}
