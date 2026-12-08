import test from 'node:test'; import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { newDb } from '../core/model.js';
import { bttMonthly, catsOf, DEF_CATS } from '../core/btt.js';
import { exportBTT } from '../core/xlsx-export.js';
import { validateEntry } from '../core/validate.js';

const S = (id, date, act, att, o = {}) => ({ id, projectId: 'p1', activityId: act, centerId: 'c1', mode: 'roll', date, attendance: att, ...o });
const mk = () => { const db = newDb(); db.centers = [{ id: 'c1', name: 'الزيتونة' }, { id: 'c2', name: 'الخضر' }];
  db.projects = [{ id: 'p1', name: 'بروت', interventions: [{ id: 'i' }], activities: [
    { id: 'art', name: 'فنون', cat: 'دعم نفسي', nature: 'نشاط', interventionId: 'i' },
    { id: 'm1', name: 'مستوى أول', cat: 'تعليم', nature: 'دورة', subject: 'رياضيات', interventionId: 'i' },
    { id: 'a1', name: 'مستوى أول', cat: 'تعليم', nature: 'دورة', subject: 'لغة عربية', interventionId: 'i' },
    { id: 'm2', name: 'مستوى ثاني', cat: 'تعليم', nature: 'دورة', subject: 'رياضيات', interventionId: 'i' },
    { id: 'dr', name: 'دراما', interventionId: 'i' }] }];
  db.beneficiaries = [{ id: 'k1', name: 'سلمى', sex: 'F', age: 9, status: 'نازح', previous: 'لا' }, { id: 'k2', name: 'إبراهيم', sex: 'M', age: 8 }];
  db.sessions = [S('1', '2026-10-02', 'm1', ['k1']), S('2', '2026-10-05', 'm1', ['k1', 'k2']), S('3', '2026-10-06', 'art', ['k2']), S('4', '2026-10-07', 'a1', []), S('5', '2026-10-08', 'm2', ['k1'], { grp: 'أ' }), S('6', '2026-10-09', 'm2', [], { grp: 'ب' }),
    S('7', '2026-11-03', 'm1', ['k1']), S('8', '2026-11-04', 'dr', ['k2'], { units: 2 }), S('9', '2026-10-02', 'm1', ['k2'], { centerId: 'c2' })];
  return db; };

test('الأعمدة: شهر ← تصنيف ← مادة متجاورة، والمنفَّذ لكل مركز', () => {
  const d = bttMonthly(mk(), 'p1', { center: 'c1' });
  assert.deepEqual(d.months, ['2026-10', '2026-11']);
  assert.deepEqual(d.cols.map((c) => c.month.slice(5) + ':' + c.activityId), ['10:art', '10:m1', '10:m2', '10:a1', '11:m1', '11:dr']);
  const m1 = d.cols[1]; assert.equal(m1.executed, 2); // جلسة المركز الثاني لا تُحسب
  assert.equal(d.cols[2].executed, 2); assert.equal(d.cols[2].groups.length, 2);
  const s = d.rows.find((r) => r.b.id === 'k1'); assert.deepEqual(s.cells, [0, 2, 1, 0, 1, 0]); assert.deepEqual(s.months, [3, 1]);
  assert.deepEqual(d.rows.find((r) => r.b.id === 'k2').months, [2, 2]);
  assert.deepEqual(bttMonthly(mk(), 'p1', { center: 'c1', from: '2026-11-01', to: '2026-11-30' }).months, ['2026-11']);
  assert.deepEqual(catsOf({}), DEF_CATS);
});

test('التصدير: الورقة الأولى كما هي، ثم ورقة شهرية لكل مركز بالنموذج، ثم الحضور والغياب', async () => {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await exportBTT(mk(), 'p1'));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['المستفيدون', 'شهري - الزيتونة', 'شهري - الخضر', 'الحضور والغياب']);
  assert.equal(wb.worksheets[0].getRow(1).getCell(1).value, 'الرمز');
  const ws = wb.worksheets[1];
  assert.equal(ws.getCell('A1').value, 'البيانات الأساسية'); assert.equal(ws.getCell('J1').value, 'أكتوبر 2026');
  assert.equal(ws.getCell('J2').value, 'دعم نفسي'); assert.equal(ws.getCell('K3').value, 'دورة'); assert.equal(ws.getCell('K4').value, 2);
  assert.equal(ws.getCell('K5').value, 'رياضيات'); assert.ok(ws.getCell('L5').isMerged);
  assert.equal(ws.getCell('B6').value, 'الاسم'); assert.equal(ws.getCell('G6').value, 'الحالة (نازح/ مقيم)');
  const row = [7, 8].find((r) => ws.getCell(r, 2).value === 'سلمى'); assert.equal(ws.getCell(row, 7).value, 'نازح');
  assert.equal(ws.getCell(row, 11).value, 2); assert.equal(ws.getCell(row, 16).value.result, 3); assert.match(ws.getCell(row, 16).value.formula, /^SUM\(J\d+:M\d+\)$/);
  assert.equal(ws.getCell('B7').font.name, 'Sakkal Majalla');
});

test('تنبيهات التحقق: نشاط بلا تصنيف/نوع، وطفل بلا الحالة', () => {
  const v = validateEntry(mk());
  assert.ok(v.some((i) => i.code === 'P04' && i.ref === 'dr')); assert.ok(!v.some((i) => i.code === 'P04' && i.ref === 'm1'));
  assert.ok(v.some((i) => i.code === 'B09' && i.ref === 'k2')); assert.ok(!v.some((i) => i.code === 'B09' && i.ref === 'k1'));
});

test('مقام الطفل في النشاط المقسوم لمجموعات = جلسات مجموعته', () => {
  const d = bttMonthly(mk(), 'p1', { center: 'c1' }), r = d.rows.find((x) => x.b.id === 'k1'), i = d.cols.findIndex((c) => c.activityId === 'm2');
  assert.equal(d.cols[i].executed, 2); assert.equal(r.den[i], 1); assert.equal(r.den[d.cols.findIndex((c) => c.activityId === 'm1')], 2);
});
