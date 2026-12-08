import ExcelJS from 'exceljs';
import { sttRows, bttRows, dashboard } from './aggregate.js';
import { ageAt, bandOf } from './model.js';
import { allRates } from './attendance-rate.js';
import { bttMonthly, projectCenters, monthName } from './btt.js';

export const BRAND = { red: 'FFA21008', gold: 'FFE6A901', pink: 'FFFF9798', tint: 'FFFFF1F1', font: 'Sakkal Majalla' };
const hdr = (ws, row) => { row.eachCell((c) => { c.font = { name: BRAND.font, bold: true, size: 13, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.red } }; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = { bottom: { style: 'medium', color: { argb: BRAND.gold } } }; }); row.height = 28; };
const body = (ws) => ws.eachRow((r, i) => { if (i > 1) r.eachCell((c) => { c.font = { name: BRAND.font, size: 12 }; c.alignment = { vertical: 'middle', horizontal: typeof c.value === 'number' ? 'center' : 'right' }; c.border = { bottom: { style: 'hair', color: { argb: 'FFD9D9D9' } } }; }); });
const book = () => { const wb = new ExcelJS.Workbook(); wb.creator = 'جمعية نوى للثقافة والفنون'; return wb; };
const sheet = (wb, name) => wb.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }], properties: { tabColor: { argb: BRAND.red } } });

export async function exportSTT(db, projectId) {
  const wb = book(), ws = sheet(wb, 'SO 1'), rows = sttRows(db, projectId);
  const cols = [['Start date', 'date', 13], ['End date', 'date', 13], ['Year', 'year', 8], ['Center', 'center', 18], ['Project', 'project', 26], ['Donor', 'donor', 14], ['Activity', 'activity', 26], ['Type', 'type', 14], ['Target Group', 'group', 14],
    ['# of Sessions', 'sessions', 10], ['Unit', 'unit', 8], ['Implemented', 'impl', 11], ['Male', 'male', 8], ['Female', 'female', 8], ['MWD', 'mwd', 8], ['FWD', 'fwd', 8], ['Total', 'total', 8], ['Animator', 'educator', 18], ['Comments', 'notes', 24]];
  ws.addRow(cols.map((c) => c[0])); hdr(ws, ws.getRow(1)); cols.forEach((c, i) => (ws.getColumn(i + 1).width = c[2]));
  for (const r of rows) { const n = ws.rowCount + 1;
    ws.addRow([new Date(r.date + 'T00:00:00Z'), new Date((r.endDate || r.date) + 'T00:00:00Z'), Number(r.year), r.center, r.project, r.donor, r.activity, r.type, r.group, r.sessions, 'Session', r.sessions, r.male, r.female, r.mwd, r.fwd, { formula: `SUM(M${n}:P${n})`, result: r.total }, r.educator, r.notes]);
    ws.getCell(`A${n}`).numFmt = ws.getCell(`B${n}`).numFmt = 'dd/mm/yyyy'; }
  body(ws); ws.autoFilter = { from: 'A1', to: `S1` };
  return wb.xlsx.writeBuffer();
}

export async function exportBTT(db, projectId) {
  const wb = book(), ws = sheet(wb, 'المستفيدون'), rows = bttRows(db, projectId);
  const acts = db.projects.filter((p) => !projectId || p.id === projectId).flatMap((p) => p.activities);
  const head = ['الرمز', 'الاسم', 'العمر', 'الفئة العمرية', 'الجنس', 'إعاقة', 'نوع الإعاقة', 'تاريخ الميلاد', 'الهاتف', 'الحالة', 'مشاركة سابقة', ...acts.map((a) => a.name), 'إجمالي الجلسات'];
  ws.addRow(head); hdr(ws, ws.getRow(1)); ws.getColumn(2).width = 30; [1, 3, 4, 5, 6, 7, 8, 9, 10, 11].forEach((i) => (ws.getColumn(i).width = 13));
  const a0 = 12;
  for (const b of rows) { const age = ageAt(b, new Date().toISOString().slice(0, 10)), n = ws.rowCount + 1;
    ws.addRow([b.id, b.name, age, bandOf(age)?.key || '', b.sex === 'M' ? 'ذكر' : 'أنثى', b.disability ? 'نعم' : 'لا', (b.disabilityType || '') + (b.disabilityOther ? ': ' + b.disabilityOther : ''), b.dob ? new Date(b.dob + 'T00:00:00Z') : null, b.phone || '', b.status || '', b.previous || '', ...acts.map((a) => b.attendance[a.id] || null),
      { formula: `SUM(${colL(a0)}${n}:${colL(a0 + acts.length - 1)}${n})`, result: b.totalSessions }]); }
  body(ws); if (projectId) monthlySheets(wb, db, projectId); rateSheet(wb, db, projectId); return wb.xlsx.writeBuffer();
}
// أوراق BTT الشهرية بالنموذج المعتمد (ورقة لكل مركز) — تُضاف بعد الورقة الأولى دون المساس بها
function monthlySheets(wb, db, projectId) {
  const cn = new Map(db.centers.map((c) => [c.id, c.name])), used = new Set();
  for (const c of projectCenters(db, projectId)) {
    const d = bttMonthly(db, projectId, { center: c }); if (!d.cols.length) continue;
    let nm = ('شهري - ' + (cn.get(c) || c)).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31); while (used.has(nm)) nm = nm.slice(0, 29) + '_' + used.size; used.add(nm);
    const ws = wb.addWorksheet(nm, { views: [{ rightToLeft: true, state: 'frozen', xSplit: 2, ySplit: 6 }], properties: { tabColor: { argb: BRAND.gold } } });
    const B = 8, F = B + 2, L = F + d.cols.length - 1, T = L + 1; // أعمدة: 1..8 أساسية، 9 توضيح، ثم الأنشطة، ثم مجاميع الأشهر
    const set = (r, col, v) => (ws.getCell(r, col).value = v);
    ws.mergeCells(1, 1, 4, B); set(1, 1, 'البيانات الأساسية');
    ['', 'التصنيف', 'النوع', 'اجمالي عدد الانشطة/ الدورات المنفذة', ''].forEach((t, i) => t && set(i + 1, B + 1, t)); set(1, B + 1, 'توضيح الانشطة'); set(6, B + 1, 'اسم النشاط/ الدورة');
    let i0 = 0; d.cols.forEach((c, i) => { const col = F + i;
      set(2, col, c.cat || ''); set(3, col, c.nature || ''); set(4, col, c.executed); set(6, col, c.name);
      if (c.groups.length > 1) ws.getCell(4, col).note = c.groups.map(([g, n]) => `مجموعة ${g}: ${n}`).join('\n');
      if (i === d.cols.length - 1 || d.cols[i + 1].month !== c.month) { if (i > i0) ws.mergeCells(1, F + i0, 1, col); set(1, F + i0, monthName(c.month)); i0 = i + 1; } });
    // المادة: دمج المستويات المتجاورة داخل الشهر
    for (let i = 0; i < d.cols.length;) { const c = d.cols[i]; let j = i; while (j + 1 < d.cols.length && c.subject && d.cols[j + 1].subject === c.subject && d.cols[j + 1].month === c.month) j++; if (c.subject) { if (j > i) ws.mergeCells(5, F + i, 5, F + j); set(5, F + i, c.subject); } i = j + 1; }
    ['#', 'الاسم', 'العمر', 'الجنس', 'هل يوجد اعاقة', 'نوع الاعاقة', 'الحالة (نازح/ مقيم)', 'هل الطفل مشترك سابق في النوى'].forEach((t, i) => set(6, i + 1, t));
    d.months.forEach((m, k) => set(6, T + k, monthName(m).split(' ')[0]));
    const today = new Date().toISOString().slice(0, 10);
    d.rows.forEach((r, n) => { const row = 7 + n, b = r.b, age = ageAt(b, today);
      [n + 1, b.name, age ?? null, b.sex === 'M' ? 'ذكر' : 'أنثى', b.disability ? 'نعم' : 'لا', b.disability ? (b.disabilityType || '') + (b.disabilityOther ? ': ' + b.disabilityOther : '') : '', b.status || '', b.previous || ''].forEach((v, i) => set(row, i + 1, v));
      r.cells.forEach((v, i) => v && set(row, F + i, v));
      d.months.forEach((m, k) => { const a = d.cols.findIndex((c) => c.month === m), z = d.cols.length - 1 - [...d.cols].reverse().findIndex((c) => c.month === m);
        set(row, T + k, { formula: `SUM(${colL(F + a)}${row}:${colL(F + z)}${row})`, result: r.months[k] }); }); });
    const last = 6 + d.rows.length;
    // قوائم اختيار تعمل (بدل #REF! في النموذج الأصلي)
    if (d.rows.length) for (const [col, list] of [[4, '"ذكر,أنثى"'], [5, '"نعم,لا"'], [7, '"نازح,مقيم"'], [8, '"نعم,لا"']]) ws.dataValidations.add(`${colL(col)}7:${colL(col)}${last + 200}`, { type: 'list', allowBlank: true, formulae: [list] });
    // تنسيق
    const red = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.red } }, tint = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND.tint } }, gold = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF4CC' } };
    for (let r = 1; r <= last; r++) for (let c = 1; c <= T + d.months.length - 1; c++) { const x = ws.getCell(r, c);
      x.font = { name: BRAND.font, size: r <= 6 ? 13 : 12, bold: r <= 6 || c >= T, color: r === 1 || (r === 6 && c <= B) ? { argb: 'FFFFFFFF' } : undefined };
      x.alignment = { horizontal: c === 2 && r > 6 ? 'right' : 'center', vertical: 'middle', wrapText: r <= 6 };
      if (r === 1 || (r === 6 && c <= B)) x.fill = red; else if (r <= 6) x.fill = tint; else if (c >= T) x.fill = gold;
      x.border = { top: { style: 'thin', color: { argb: 'FFD9D9D9' } }, bottom: { style: 'thin', color: { argb: 'FFD9D9D9' } }, left: { style: 'thin', color: { argb: 'FFD9D9D9' } }, right: { style: 'thin', color: { argb: 'FFD9D9D9' } } }; }
    ws.getColumn(1).width = 5; ws.getColumn(2).width = 28; [3, 4, 5, 6, 7, 8].forEach((c) => (ws.getColumn(c).width = 11)); ws.getColumn(B + 1).width = 22;
    for (let c = F; c <= L; c++) ws.getColumn(c).width = 11; for (let k = 0; k < d.months.length; k++) ws.getColumn(T + k).width = 10;
    ws.getRow(6).height = 42; ws.getRow(4).height = 30;
    ws.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6, column: T + d.months.length - 1 } };
  }
}
// الورقة الثانية: نُفِّذ / حضر / غاب / النسبة لكل مستفيد ونشاط (الورقة الأولى المعتمدة لا تتغير)
function rateSheet(wb, db, projectId) {
  const ws = sheet(wb, 'الحضور والغياب'), rates = allRates(db, { projectId: projectId || '' }), ctr = new Map(db.centers.map((c) => [c.id, c.name])), pn = new Map(db.projects.map((p) => [p.id, p.name]));
  ws.addRow(['الرمز', 'الاسم', 'المركز', ...(projectId ? [] : ['المشروع']), 'النشاط', 'نُفِّذ', 'حضر', 'غاب', 'النسبة']); hdr(ws, ws.getRow(1));
  const off = projectId ? 0 : 1; [14, 30, 18, ...(off ? [24] : []), 26, 10, 10, 10, 10].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  for (const b of db.beneficiaries) { const r = rates.get(b.id); if (!r) continue;
    for (const x of r.rows) { const n = ws.rowCount + 1, E = colL(5 + off), A = colL(6 + off);
      ws.addRow([b.id, b.name, ctr.get(x.centerId) || '', ...(off ? [pn.get(x.projectId) || ''] : []), x.name, x.executed, x.attended, { formula: `${E}${n}-${A}${n}`, result: x.absent }, { formula: `IF(${E}${n}=0,"",${A}${n}/${E}${n})`, result: x.executed ? x.attended / x.executed : '' }]);
      ws.getCell(`${colL(9 + off)}${n}`).numFmt = '0%'; } }
  body(ws); ws.autoFilter = { from: 'A1', to: `${colL(9 + off)}1` };
}
const colL = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

// ملخص لوحة القيادة كملف Excel بتنسيق نوى
export async function exportSummary(db, project) {
  const d = dashboard(project, db), wb = book(), ws = wb.addWorksheet('ملخص', { views: [{ rightToLeft: true }] });
  ws.addRow([project.name]).font = { name: BRAND.font, size: 18, bold: true, color: { argb: BRAND.red } };
  ws.addRow(['الجلسات', d.sessions]); ws.addRow(['إجمالي الحضور', d.attendance]); ws.addRow(['المستفيدون المباشرون', d.directCount]); ws.addRow(['أفراد فريدون (بكشف الأسماء)', d.uniqueRolled]); ws.addRow([]);
  ws.addRow(['النشاط', 'جلسات منفذة', 'جلسات مخططة', 'الحضور']); hdr(ws, ws.getRow(ws.rowCount));
  for (const [k, v] of Object.entries(d.byAct)) ws.addRow([k, v.sessions, v.planned, v.att]);
  ws.getColumn(1).width = 34; for (const c of [2, 3, 4]) ws.getColumn(c).width = 16;
  ws.eachRow((r) => r.eachCell((c) => { c.font = { ...(c.font || {}), name: BRAND.font }; }));
  return wb.xlsx.writeBuffer();
}
