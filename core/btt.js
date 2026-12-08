// أداة BTT الشهرية بالنموذج المعتمد من الجمعية: لكل شهر أعمدة الأنشطة المنفذة فيه، وفوق كل عمود:
// التصنيف، الطبيعة (نشاط/دورة)، إجمالي المنفَّذ في الشهر، المادة (تجمع المستويات)، اسم النشاط؛ والخلية = لقاءات حضرها الطفل.
// الحساب لمركز واحد (قرار الإدارة): رقم «المنفَّذ» لا يصدق إلا داخل المركز.
export const DEF_CATS = ['دعم نفسي', 'تعليم', 'ثقافة'];
export const catsOf = (p) => (p?.categories?.length ? p.categories : DEF_CATS);
export const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const monthName = (ym) => AR_MONTHS[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
const u = (s) => s.units || 1;

// المراكز التي لها جلسات في المشروع (للاختيار)
export const projectCenters = (db, projectId) => [...new Set(db.sessions.filter((s) => s.projectId === projectId).map((s) => s.centerId))].filter(Boolean);

export function bttMonthly(db, projectId, { center = '', from = '', to = '' } = {}) {
  const p = db.projects.find((x) => x.id === projectId); if (!p) return null;
  const acts = p.activities.filter((a) => !a.ops), order = new Map(acts.map((a, i) => [a.id, i])), cats = catsOf(p);
  const ss = db.sessions.filter((s) => s.projectId === projectId && order.has(s.activityId) && s.date && (!center || s.centerId === center) && (!from || s.date >= from) && (!to || s.date <= to));
  // الأعمدة: (شهر، نشاط) له جلسة واحدة على الأقل
  const colMap = new Map();
  for (const s of ss) {
    const m = s.date.slice(0, 7), k = m + '|' + s.activityId;
    const c = colMap.get(k) || colMap.set(k, { key: k, month: m, activityId: s.activityId, executed: 0, groups: new Map() }).get(k);
    c.executed += u(s); if (s.grp) c.groups.set(s.grp, (c.groups.get(s.grp) || 0) + u(s));
  }
  const A = new Map(acts.map((a) => [a.id, a]));
  const catRank = (a) => { const i = cats.indexOf(a.cat); return i < 0 ? cats.length : i; };
  // المادة تتبع أول ظهور لها حتى تتجاور مستوياتها
  const subjFirst = new Map(); for (const a of acts) if (a.subject && !subjFirst.has(a.subject)) subjFirst.set(a.subject, order.get(a.id));
  const rank = (a) => [catRank(a), a.subject ? subjFirst.get(a.subject) : order.get(a.id), order.get(a.id)];
  const cols = [...colMap.values()].map((c) => { const a = A.get(c.activityId); return { ...c, name: a.name, cat: a.cat || '', nature: a.nature || '', subject: a.subject || '', groups: [...c.groups] }; })
    .sort((x, y) => { if (x.month !== y.month) return x.month < y.month ? -1 : 1; const rx = rank(A.get(x.activityId)), ry = rank(A.get(y.activityId)); for (let i = 0; i < 3; i++) if (rx[i] !== ry[i]) return rx[i] - ry[i]; return 0; });
  const months = [...new Set(cols.map((c) => c.month))];
  const idx = new Map(cols.map((c, i) => [c.key, i]));
  // الأطفال: من حضر بكشف الأسماء ضمن النطاق
  const per = new Map();
  for (const s of ss) {
    if (s.mode !== 'roll') continue; const i = idx.get(s.date.slice(0, 7) + '|' + s.activityId);
    for (const id of new Set(s.attendance || [])) { const r = per.get(id) || per.set(id, new Array(cols.length).fill(0)).get(id); r[i] += u(s); }
  }
  // مقام الطفل لكل عمود: إن قُسّم النشاط لمجموعات فجلسات مجموعاته فقط (+ الجلسات بلا مجموعة)، وإلا كل المنفَّذ
  const myGrp = new Map(); // id → Map(activityId → Set(grp))
  for (const s of ss) if (s.mode === 'roll' && s.grp) for (const id of s.attendance || []) { const m = myGrp.get(id) || myGrp.set(id, new Map()).get(id); (m.get(s.activityId) || m.set(s.activityId, new Set()).get(s.activityId)).add(s.grp); }
  const noGrp = new Map(); for (const s of ss) if (!s.grp) { const k = s.date.slice(0, 7) + '|' + s.activityId; noGrp.set(k, (noGrp.get(k) || 0) + u(s)); }
  const den = (id) => cols.map((c) => { if (c.groups.size < 2 && !(c.groups.size === 1 && noGrp.get(c.key))) return c.executed; const g = myGrp.get(id)?.get(c.activityId);
    if (!g) return c.executed; let n = noGrp.get(c.key) || 0; for (const [k, v] of c.groups) if (g.has(k)) n += v; return n || c.executed; });
  const byId = new Map(db.beneficiaries.map((b) => [b.id, b]));
  const rows = [...per].filter(([id]) => byId.has(id)).map(([id, cells]) => ({ b: byId.get(id), cells, den: den(id), months: months.map((m) => cols.reduce((x, c, i) => x + (c.month === m ? cells[i] : 0), 0)) }))
    .sort((x, y) => x.b.name.localeCompare(y.b.name, 'ar'));
  return { project: p, center, months, cols, rows };
}
