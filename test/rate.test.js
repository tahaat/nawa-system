import test from 'node:test'; import assert from 'node:assert/strict';
import { newDb } from '../core/model.js';
import { childRates, allRates, period, activityDetail, monthShift, periodLabel } from '../core/attendance-rate.js';

const S = (id, date, att, o = {}) => ({ id, projectId: 'p1', activityId: 'ar', centerId: 'c1', mode: 'roll', date, attendance: att, ...o });

test('نُفِّذ/حضر/غاب حسب مركزه ومن تاريخ انتسابه، مع فلتر المدة', () => {
  const db = newDb();
  db.projects = [{ id: 'p1', name: 'م', activities: [{ id: 'ar', name: 'العربي' }, { id: 'ma', name: 'الرياضيات' }, { id: 'xx', name: 'لفئة أخرى' }] }];
  db.beneficiaries = [{ id: 'salma', name: 'سلمى' }];
  db.enrollments = [{ beneficiaryId: 'salma', projectId: 'p1', centerId: 'c1', status: 'active', start: '2026-10-01', end: '' }];
  db.sessions = [
    S('a0', '2026-09-20', []), // قبل انتسابها — لا تُحسب
    S('a1', '2026-10-02', ['salma']), S('a2', '2026-10-09', []), S('a3', '2026-10-16', ['salma']),
    S('a4', '2026-11-03', ['salma'], { units: 2 }), S('a5', '2026-11-10', []),
    S('c2', '2026-10-10', [], { centerId: 'c2' }), // مركز آخر — لا تُحسب
    S('m1', '2026-10-05', ['salma'], { activityId: 'ma' }),
    S('x1', '2026-10-05', [], { activityId: 'xx' }), // نشاط لم تحضره قط — لا يظهر
    S('n1', '2026-10-06', ['salma'], { mode: 'count' }),
  ];
  const all = childRates(db, 'salma');
  const ar = all.rows.find((r) => r.activityId === 'ar');
  assert.deepEqual([ar.executed, ar.attended, ar.absent, ar.pct], [6, 4, 2, 67]);
  assert.equal(all.rows.length, 2); assert.ok(!all.rows.some((r) => r.activityId === 'xx'));
  assert.deepEqual(all.total, { executed: 7, attended: 5, absent: 2, pct: 71 });
  const oct = childRates(db, 'salma', { from: '2026-10-01', to: '2026-10-31' }).rows.find((r) => r.activityId === 'ar');
  assert.deepEqual([oct.executed, oct.attended, oct.absent], [3, 2, 1]);
  assert.equal(allRates(db).get('salma').total.executed, 7);
});

test('الانتساب المستنتج متأخرًا لا يُسقط حضورًا سابقًا، والمجموعات تُحترم، والمنتهي يتوقف', () => {
  const db = newDb(); db.projects = [{ id: 'p1', name: 'م', activities: [{ id: 'ar', name: 'ع' }] }];
  db.enrollments = [{ beneficiaryId: 'b', projectId: 'p1', centerId: 'c1', status: 'ended', start: '2026-12-01', end: '2026-10-20' }];
  db.sessions = [S('1', '2026-10-01', ['b'], { grp: 'أ' }), S('2', '2026-10-02', [], { grp: 'ب' }), S('3', '2026-10-08', [], { grp: 'أ' }), S('4', '2026-10-30', [], { grp: 'أ' })];
  const r = childRates(db, 'b').rows[0];
  assert.deepEqual([r.executed, r.attended, r.absent], [2, 1, 1]);
});

test('الفترات السريعة', () => {
  assert.deepEqual(period('month', new Date(2026, 9, 15)), { from: '2026-10-01', to: '2026-10-31' });
  assert.deepEqual(period('prev', new Date(2026, 0, 15)), { from: '2025-12-01', to: '2025-12-31' });
});

test('تصدير BTT: الورقة الأولى كما هي + ورقة «الحضور والغياب»', async () => {
  const { exportBTT } = await import('../core/xlsx-export.js'); const ExcelJS = (await import('exceljs')).default;
  const db = newDb(); db.centers = [{ id: 'c1', name: 'زيتونة' }];
  db.projects = [{ id: 'p1', name: 'م', activities: [{ id: 'ar', name: 'العربي' }] }]; db.beneficiaries = [{ id: 'salma', name: 'سلمى', sex: 'F' }];
  db.sessions = [S('1', '2026-10-01', ['salma']), S('2', '2026-10-02', [])];
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await exportBTT(db, 'p1'));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['المستفيدون', 'شهري - زيتونة', 'الحضور والغياب']);
  assert.equal(wb.worksheets[0].getRow(1).getCell(1).value, 'الرمز');
  const r = wb.worksheets[2].getRow(2).values.slice(1);
  assert.deepEqual(r.slice(0, 6), ['salma', 'سلمى', 'زيتونة', 'العربي', 2, 1]);
  assert.equal(r[7].result, 0.5);
});

test('تفاصيل النشاط والتنقل بالأشهر', () => {
  const db = newDb(); db.projects = [{ id: 'p1', name: 'م', activities: [{ id: 'ar', name: 'العربي', plannedSessions: 10 }] }];
  db.beneficiaries = [{ id: 'a', name: 'أ', sex: 'F' }, { id: 'b', name: 'ب', sex: 'M' }];
  db.sessions = [S('1', '2026-10-01', ['a', 'b']), S('2', '2026-10-08', ['a']), S('3', '2026-11-01', ['b'], { centerId: 'c2' })];
  const d = activityDetail(db, 'p1', 'ar');
  assert.equal(d.sessions.length, 3); assert.equal(d.kpi.unique, 2); assert.equal(d.kpi.planned, 10);
  const ka = d.kids.find((k) => k.id === 'a'); assert.deepEqual([ka.executed, ka.attended, ka.pct], [2, 2, 100]); assert.equal(d.kids.length, 2);
  const c1 = activityDetail(db, 'p1', 'ar', { center: 'c1', from: '2026-10-01', to: '2026-10-31' });
  assert.equal(c1.sessions.length, 2); assert.ok(c1.kids.some((k) => k.id === 'a'));
  assert.deepEqual(monthShift('2026-10-01', 1), { from: '2026-11-01', to: '2026-11-30' });
  assert.equal(periodLabel('2026-10-01', '2026-10-31'), 'أكتوبر 2026'); assert.equal(periodLabel('', ''), 'كامل المدة'); assert.equal(periodLabel('2026-10-03', '2026-10-31'), '');
});
