/* Đợt 04/12/2026 — Bự chốt PHƯƠNG ÁN 1: khối "Chuyển đổi trong kỳ"
   đếm cả lead IMPORT theo trạng thái lúc nhập.
   - Phía ghi: mục tổng lô import lead mang statusById (map id ->
     status key lúc nhập) trên change __batch; vẫn ĐÚNG 1 mục tổng/lô.
   - Phía đọc: dashConversionsByStatusInPeriod sinh sự kiện vào trạng
     thái lúc nhập từ statusById, gán BD như sự kiện cá nhân
     (byMemberId của sự kiện/mục lô trước -> ownerId hiện tại của lead
     -> "__none__"); lead không còn trong tập đầu vào (gỡ lô/xoá) không
     đếm — nhất quán sự kiện cá nhân (hàm vốn bỏ sự kiện của lead
     không có trong leadById).
   - Lô cũ không có statusById: không đổi số. */
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const J = x => JSON.parse(JSON.stringify(x));
function loadShared() {
  const ctx = vm.createContext({ console, structuredClone, setTimeout, clearTimeout });
  ctx.window = ctx;
  vm.runInContext(read('shared.js'), ctx, { filename: 'shared.js' });
  return ctx.window.SavaDash;
}
const NOW = new Date('2026-11-26T12:00:00+07:00'); /* ngày của lô thật của Hoàng */
const AT = '2026-11-26T09:00:00+07:00';
/* Fixture lô trộn: 5 sent_connect + 2 first_message + 1 new.
   ownerId của lead = 'yen' CỐ Ý khác byMemberId của mục lô ('hoang')
   để ghim quy tắc gán: người thực hiện sự kiện thắng owner. */
const LEADS = [
  ...[1, 2, 3, 4, 5].map(i => ({ id: 's' + i, ownerId: 'yen', line: 'metaverse', status: 'sent_connect' })),
  ...[1, 2].map(i => ({ id: 'f' + i, ownerId: 'yen', line: 'metaverse', status: 'first_message' })),
  { id: 'n1', ownerId: 'yen', line: 'metaverse', status: 'new' },
];
const STATUS_BY_ID = { s1: 'sent_connect', s2: 'sent_connect', s3: 'sent_connect', s4: 'sent_connect', s5: 'sent_connect', f1: 'first_message', f2: 'first_message', n1: 'new' };
const batchEvent = (over) => Object.assign({
  entityType: 'lead', entityId: 'Tuần 3_ tháng 11 _ Metaverse', at: AT, byMemberId: 'hoang', action: 'create',
  changes: [{ field: '__batch', label: 'Lô import', batch: true, mode: 'import', importBatch: 'Tuần 3_ tháng 11 _ Metaverse', batchMarker: 'Tuần 3_ tháng 11 _ Metaverse', count: 8, ids: Object.keys(STATUS_BY_ID), from: '', to: 'Lô “Tuần 3_ tháng 11 _ Metaverse” — 8 bản ghi', statusById: { ...STATUS_BY_ID } }],
}, over || {});
const conv = (D, leads, events, scope) => D.dashConversionsByStatusInPeriod(leads, [], events, 7, NOW, null, scope || '');
const cell = (r, rowId, key) => { const row = r.rows.find(x => x.id === rowId); return row ? row.leadCells.find(c => c.key === key) : undefined; };
const totalOf = (r, key) => r.columnTotals.lead.find(c => c.key === key);

test('helper dashLeadBatchImportStatusesOf: đọc statusById (key + nhãn), bỏ mục lạ, lô gỡ/lô cũ -> []', () => {
  const D = loadShared();
  assert.equal(typeof D.dashLeadBatchImportStatusesOf, 'function');
  const out = D.dashLeadBatchImportStatusesOf(batchEvent());
  assert.equal(out.length, 8);
  assert.deepEqual(J(out.find(x => x.leadId === 's1')), { leadId: 's1', toKey: 'sent_connect' });
  const labelled = batchEvent(); labelled.changes[0].statusById = { a: 'Sent connect', b: 'nhãn lạ', c: '' };
  assert.deepEqual(J(D.dashLeadBatchImportStatusesOf(labelled)), [{ leadId: 'a', toKey: 'sent_connect' }], 'nhãn hiển thị cũng nhận; giá trị lạ bỏ, không lỗi');
  const old = batchEvent(); delete old.changes[0].statusById;
  assert.deepEqual(J(D.dashLeadBatchImportStatusesOf(old)), [], 'lô cũ không payload -> []');
  const rm = batchEvent({ action: 'delete' }); rm.changes[0].mode = 'remove';
  assert.deepEqual(J(D.dashLeadBatchImportStatusesOf(rm)), [], 'mục gỡ lô không phải sự kiện vào trạng thái');
  assert.deepEqual(J(D.dashLeadBatchImportStatusesOf(null)), []);
  assert.deepEqual(J(D.dashLeadBatchImportStatusesOf({ changes: [] })), []);
});

test('fixture lô trộn: đếm đúng từng ô BD × trạng thái; gán BD = byMemberId của mục lô (người import), KHÔNG phải owner của lead', () => {
  const D = loadShared();
  const r = conv(D, LEADS, [batchEvent()]);
  assert.equal(cell(r, 'hoang', 'sent_connect').count, 5);
  assert.deepEqual(J(cell(r, 'hoang', 'sent_connect').leadIds), ['s1', 's2', 's3', 's4', 's5'], 'click-through ô sent_connect = đúng tập ID lead import ở trạng thái đó');
  assert.equal(cell(r, 'hoang', 'first_message').count, 2);
  assert.deepEqual(J(cell(r, 'hoang', 'first_message').leadIds), ['f1', 'f2']);
  assert.equal(cell(r, 'hoang', 'new').count, 1);
  assert.deepEqual(J(cell(r, 'hoang', 'new').leadIds), ['n1']);
  assert.equal(r.rows.find(x => x.id === 'yen'), undefined, 'owner hiện tại (yen) không được gán khi sự kiện có byMemberId');
  /* Tổng cột + bất biến biểu đồ: donut/cột chồng đọc CÙNG columnTotals/rows này */
  assert.equal(totalOf(r, 'sent_connect').count, 5); assert.equal(totalOf(r, 'first_message').count, 2); assert.equal(totalOf(r, 'new').count, 1);
  const leadTurns = r.columnTotals.lead.reduce((a, c) => a + c.count, 0);
  const dealTurns = r.columnTotals.deal.reduce((a, c) => a + c.count, 0);
  assert.equal(leadTurns, 8, 'donut Lead (tổng lượt vào trạng thái Lead) phải khớp tổng bảng');
  assert.equal(dealTurns, 0);
  for (const col of r.leadColumns) {
    const sumRows = r.rows.reduce((a, row) => a + row.leadCells.find(c => c.key === col.key).count, 0);
    assert.equal(totalOf(r, col.key).count, sumRows, 'tổng cột ' + col.key + ' == tổng các ô hàng (nền của cột chồng)');
  }
  /* Trục Người áp trên kết quả gán như sự kiện cá nhân */
  assert.equal(conv(D, LEADS, [batchEvent()], 'hoang').columnTotals.lead.reduce((a, c) => a + c.count, 0), 8);
  assert.equal(conv(D, LEADS, [batchEvent()], 'yen').columnTotals.lead.reduce((a, c) => a + c.count, 0), 0);
});

test('gán BD fallback: mục lô thiếu byMemberId -> ownerId hiện tại của lead; cả hai thiếu -> Không rõ', () => {
  const D = loadShared();
  const e1 = batchEvent({ byMemberId: '' });
  const r1 = conv(D, LEADS, [e1]);
  assert.equal(cell(r1, 'yen', 'sent_connect').count, 5, 'fallback ownerId như sự kiện cá nhân');
  const noOwner = LEADS.map(l => ({ ...l, ownerId: '' }));
  const r2 = conv(D, noOwner, [e1]);
  assert.equal(cell(r2, '__none__', 'sent_connect').count, 5);
});

test('hồi quy sự kiện cá nhân: tạo tay thẳng ở sent_connect đếm 1; chuyển tay Mới -> Sent connect đếm 1', () => {
  const D = loadShared();
  const leads = [{ id: 'm1', ownerId: 'yen', line: 'metaverse' }, { id: 'm2', ownerId: 'yen', line: 'metaverse' }];
  const events = [
    { entityType: 'lead', entityId: 'm1', at: AT, byMemberId: 'yen', action: 'create', changes: [{ field: 'status', from: '', to: 'Sent connect' }] },
    { entityType: 'lead', entityId: 'm2', at: AT, byMemberId: 'yen', action: 'update', changes: [{ field: 'status', from: 'Mới', to: 'Sent connect' }] },
  ];
  const r = conv(D, leads, events);
  assert.equal(totalOf(r, 'sent_connect').count, 2);
  assert.deepEqual(J(totalOf(r, 'sent_connect').leadIds), ['m1', 'm2']);
});

test('dedup: lead import rồi có thêm sự kiện cá nhân vào CÙNG trạng thái trong kỳ vẫn đếm 1 (người của sự kiện sớm hơn thắng)', () => {
  const D = loadShared();
  const personal = { entityType: 'lead', entityId: 's1', at: '2026-11-26T10:00:00+07:00', byMemberId: 'yen', action: 'update', changes: [{ field: 'status', from: 'Mới', to: 'Sent connect' }] };
  const r = conv(D, LEADS, [batchEvent(), personal]);
  assert.equal(totalOf(r, 'sent_connect').count, 5, 's1 không đếm đôi');
  assert.equal(cell(r, 'hoang', 'sent_connect').count, 5, 'sự kiện lô 09:00 sớm hơn sự kiện cá nhân 10:00 nên vẫn gán hoang');
});

test('lô cũ không payload -> số không đổi (0 cho riêng lô đó); kỳ ngoài cửa sổ -> không đếm', () => {
  const D = loadShared();
  const old = batchEvent(); delete old.changes[0].statusById;
  assert.equal(conv(D, LEADS, [old]).columnTotals.lead.reduce((a, c) => a + c.count, 0), 0);
  const outWin = batchEvent({ at: '2026-11-01T09:00:00+07:00' });
  assert.equal(conv(D, LEADS, [outWin]).columnTotals.lead.reduce((a, c) => a + c.count, 0), 0, 'ngoài kỳ 7 ngày tính tới 26/11');
  const rng = D.dashConversionsByStatusInPeriod(LEADS, [], [batchEvent()], null, NOW, { from: '2026-11-20', to: '2026-11-25' }, '');
  assert.equal(rng.columnTotals.lead.reduce((a, c) => a + c.count, 0), 0, 'khoảng Tuỳ chỉnh chặn trên: lô 26/11 ngoài khoảng 20-25/11');
});

test('gỡ lô / lead đã xoá: lead không còn trong tập đầu vào KHÔNG đếm (nhất quán sự kiện cá nhân); mục gỡ lô tự nó không sinh số', () => {
  const D = loadShared();
  /* Sau gỡ lô: các lead bị xoá khỏi state -> tập leads đầu vào không còn chúng */
  assert.equal(conv(D, [], [batchEvent()]).columnTotals.lead.reduce((a, c) => a + c.count, 0), 0);
  const partial = LEADS.filter(l => l.id !== 's1');
  const rp = conv(D, partial, [batchEvent()]);
  assert.equal(totalOf(rp, 'sent_connect').count, 4, 'chỉ lead đã xoá bị loại, lead còn lại vẫn đếm');
  /* Đối chứng sự kiện cá nhân của lead đã xoá: cũng không đếm */
  const personalOfDeleted = { entityType: 'lead', entityId: 's1', at: AT, byMemberId: 'hoang', action: 'update', changes: [{ field: 'status', from: 'Mới', to: 'Sent connect' }] };
  assert.equal(conv(D, partial, [personalOfDeleted]).columnTotals.lead.reduce((a, c) => a + c.count, 0), 0);
  /* Mục tổng GỠ lô (action delete, mode remove, có records) không đếm kể cả khi lead còn tồn tại vì lý do khác */
  const rm = batchEvent({ action: 'delete' }); rm.changes[0].mode = 'remove'; rm.changes[0].records = LEADS.map(l => ({ ...l }));
  assert.equal(conv(D, LEADS, [rm]).columnTotals.lead.reduce((a, c) => a + c.count, 0), 0);
});

/* ---------- Ca NGHIỆM THU theo số thật (ảnh chụp của Bự, 04/12/2026) ----------
   Bộ lọc Kỳ 30 ngày · Mảng Metaverse. Số sự kiện TAY hiện tại (chụp thật):
   Mới 11 · Sent connect 253 · 1st message 42 · 1st email 77 · 1st FU 26 ·
   In-response 11 · Discovery meeting 1 · Not yet have demand 2 (các cột
   còn lại 0) — tổng donut 423 lượt. Lô của Hoàng 26/11 (trong cửa sổ):
   97 sent_connect + 18 first_message + 3 in_response, BD hoangdaden.
   Kỳ vọng cộng đúng, không trùng/không thiếu: Sent 350 · 1st message 60 ·
   In-response 14 · donut 541; chỉ số riêng "Đã chuyển đổi trong kỳ"
   (r.total = cột converted) GIỮ NGUYÊN 0 trước và sau. */
test('NGHIỆM THU số thật: tay 423 lượt + lô Hoàng 97/18/3 -> Sent 350, 1st message 60, In-response 14, donut 541, converted vẫn 0', () => {
  const D = loadShared();
  const LABEL = { new: 'Mới', sent_connect: 'Sent connect', first_message: '1st message', first_email: '1st email', first_fu: '1st FU', in_response: 'In-response', in_reply: 'In reply', discovery_meeting: 'Discovery meeting', contacted: 'Đã liên hệ', converted: 'Đã chuyển đổi', not_yet_have_demand: 'Not yet have demand' };
  const PERSONAL = { new: 11, sent_connect: 253, first_message: 42, first_email: 77, first_fu: 26, in_response: 11, discovery_meeting: 1, not_yet_have_demand: 2 };
  const leads = [], events = [];
  Object.entries(PERSONAL).forEach(([key, n]) => {
    for (let i = 1; i <= n; i++) {
      const id = 'p-' + key + '-' + i;
      leads.push({ id, ownerId: 'otherbd', line: 'metaverse', status: key });
      events.push({ entityType: 'lead', entityId: id, at: '2026-11-15T09:00:00+07:00', byMemberId: 'otherbd', action: 'update', changes: [{ field: 'status', from: '', to: LABEL[key] }] });
    }
  });
  assert.equal(leads.length, 423);
  const NOWA = new Date('2026-12-04T12:00:00+07:00'); /* kỳ 30 ngày: cửa sổ bắt đầu 05/11, lô 26/11 nằm trong */
  const run = evs => D.dashConversionsByStatusInPeriod(leads.concat(impLeads), [], evs, 30, NOWA, null, '');
  const impLeads = [], statusById = {};
  [['sent_connect', 97], ['first_message', 18], ['in_response', 3]].forEach(([key, n]) => {
    for (let i = 1; i <= n; i++) {
      const id = 'imp-' + key + '-' + i;
      impLeads.push({ id, ownerId: 'hoangdaden', line: 'metaverse', status: key });
      statusById[id] = key;
    }
  });
  assert.equal(impLeads.length, 118);
  const impEvent = { entityType: 'lead', entityId: 'Tuần 3_ tháng 11 _ Metaverse', at: '2026-11-26T09:00:00+07:00', byMemberId: 'hoangdaden', action: 'create', changes: [{ field: '__batch', label: 'Lô import', batch: true, mode: 'import', importBatch: 'Tuần 3_ tháng 11 _ Metaverse', batchMarker: 'Tuần 3_ tháng 11 _ Metaverse', count: 118, ids: Object.keys(statusById), from: '', to: 'Lô “Tuần 3_ tháng 11 _ Metaverse” — 118 bản ghi', statusById }] };
  const donutLead = r => r.columnTotals.lead.reduce((a, c) => a + c.count, 0);
  /* Trước khi cộng lô: đúng số chụp thật */
  const before = run(events);
  for (const [k, n] of Object.entries(PERSONAL)) assert.equal(totalOf(before, k).count, n, 'trước: ' + k);
  assert.equal(donutLead(before), 423, 'trước: donut 423');
  assert.equal(before.total, 0, 'trước: "Đã chuyển đổi trong kỳ" = 0');
  /* Sau khi cộng lô: cộng đúng từng cột, không trùng (tập ID rời nhau) */
  const after = run(events.concat([impEvent]));
  assert.equal(totalOf(after, 'sent_connect').count, 350, 'NGHIỆM THU CHÍNH: Sent connect 253 + 97 = 350');
  assert.equal(totalOf(after, 'first_message').count, 60, '1st message 42 + 18 = 60');
  assert.equal(totalOf(after, 'in_response').count, 14, 'In-response 11 + 3 = 14');
  for (const k of ['new', 'first_email', 'first_fu', 'discovery_meeting', 'not_yet_have_demand']) assert.equal(totalOf(after, k).count, PERSONAL[k], 'cột không liên quan giữ nguyên: ' + k);
  assert.equal(donutLead(after), 541, 'donut 423 + 118 = 541');
  assert.equal(after.columnTotals.deal.reduce((a, c) => a + c.count, 0), 0, 'phía Deal không đổi');
  const sentIds = totalOf(after, 'sent_connect').leadIds;
  assert.equal(sentIds.length, 350); assert.equal(new Set(sentIds).size, 350, 'không trùng ID trong ô Sent connect');
  assert.equal(sentIds.filter(id => id.startsWith('imp-')).length, 97);
  assert.equal(sentIds.filter(id => id.startsWith('p-')).length, 253);
  /* Chiều BD: hoangdaden được cộng đúng phần của lô, BD của sự kiện tay không đổi */
  assert.equal(cell(after, 'hoangdaden', 'sent_connect').count, 97);
  assert.equal(cell(after, 'hoangdaden', 'first_message').count, 18);
  assert.equal(cell(after, 'hoangdaden', 'in_response').count, 3);
  assert.equal(cell(after, 'otherbd', 'sent_connect').count, 253);
  const scoped = D.dashConversionsByStatusInPeriod(leads.concat(impLeads), [], events.concat([impEvent]), 30, NOWA, null, 'hoangdaden');
  assert.equal(totalOf(scoped, 'sent_connect').count, 97, 'scope hoangdaden chỉ thấy phần của Hoàng');
  /* Chỉ số RIÊNG ngoài phạm vi: "Đã chuyển đổi trong kỳ" (converted) KHÔNG đổi */
  assert.equal(after.total, 0, 'sau: "Đã chuyển đổi trong kỳ" vẫn 0 — đợt này không chạm chỉ số đó');
  assert.deepEqual(J(after.totalLeadIds), []);
  assert.equal(totalOf(after, 'converted').count, 0);
});

/* ---------- End-to-end phía ghi: impApply qua index.html thật ---------- */
function loadIndex(state) {
  const store = new Map();
  const ls = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  ls.setItem('sava_crm_shared_v1', JSON.stringify(state));
  const makeEl = id => ({ id: id || '', innerHTML: '', textContent: '', value: '', checked: false, style: {}, dataset: {}, children: [], options: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, getAttribute: () => null,
    appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { this.children.push(c); return c; },
    remove() {}, focus() {}, click() {}, querySelector: () => makeEl(), querySelectorAll: () => [], closest: () => null });
  const elements = new Map();
  const getEl = id => { if (!elements.has(id)) elements.set(id, makeEl(id)); return elements.get(id); };
  const ctx = vm.createContext({ console, localStorage: ls,
    document: { readyState: 'complete', body: makeEl('body'), getElementById: getEl, querySelector: s => getEl('qs:' + s), querySelectorAll: () => [], createElement: t => makeEl(t), addEventListener() {} },
    location: { search: '', href: 'http://localhost/index.html' },
    addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    MutationObserver: class { observe() {} disconnect() {} },
    URLSearchParams, URL, structuredClone, setTimeout, clearTimeout, confirm: () => true,
    crypto: require('node:crypto').webcrypto });
  ctx.window = ctx;
  for (const f of ['apple-ui.js', 'shared.js', 'audit.js', 'publishing-score.js', 'publishing-bridge.js']) vm.runInContext(read(f), ctx, { filename: f });
  [...read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).filter(s => s.trim())
    .forEach((code, i) => vm.runInContext(code, ctx, { filename: 'index-inline-' + i }));
  const captured = [];
  ctx.SavaAuth = { currentUser: () => ({ memberId: 'hoang', role: 'admin' }) };
  ctx.SavaAudit = { recordBatch: entries => { captured.push(...entries); } };
  return { ctx, captured, getEl, run: code => vm.runInContext(code, ctx) };
}
const baseState = () => ({ members: [{ id: 'hoang', name: 'Hoàng', role: 'BD', active: true }, { id: 'yen', name: 'Yến', role: 'BD', active: true }], companies: [], games: [], deals: [], leads: [], tasks: [], activities: [], events: [], verticals: [] });

test('E2E import lô trộn 8 lead: ĐÚNG 1 mục tổng lead mang statusById khớp trạng thái từng lead; mục công ty không mang statusById; báo cáo + click-through + chart khớp', async () => {
  const h = loadIndex(baseState());
  const statuses = ['Sent connect', 'Sent connect', 'Sent connect', 'Sent connect', 'Sent connect', '1st message', '1st message', 'New'];
  const rows = [['Company Name', 'PIC', 'Email', 'Status']];
  statuses.forEach((s, i) => rows.push(['Comp ' + (i + 1), 'PIC ' + (i + 1), 'p' + (i + 1) + '@x.vn', s]));
  h.run(`impData = { fileName: 'mix.xlsx', sheetNames: ['S1'], sheetName: 'S1', wb: null, aoa: ${JSON.stringify(rows)}, links: {}, headerIdx: 0, headers: ['Company Name','PIC','Email','Status'], mapping: ['companyName','picName','email','status'] };`);
  h.getEl('imp_owner').value = 'hoang'; h.getEl('imp_line').value = 'metaverse'; h.getEl('imp_vertical').value = ''; h.getEl('imp_batch').value = 'mix-batch';
  h.run(`impRunPreview()`);
  assert.equal(h.run(`impPlan.stats.newLeads`), 8);
  h.captured.length = 0;
  await h.run(`impApply()`);
  const leadEntries = h.captured.filter(e => e.entityType === 'lead');
  assert.equal(leadEntries.length, 1, 'vẫn ĐÚNG 1 mục tổng lead cho cả lô');
  const ch = leadEntries[0].changes[0];
  assert.equal(ch.batch, true); assert.equal(ch.count, 8); assert.equal(ch.ids.length, 8);
  const leadsNow = J(h.run(`S.leads.map(l => ({ id: String(l.id), status: l.status, ownerId: l.ownerId }))`));
  assert.deepEqual(J(ch.statusById), Object.fromEntries(leadsNow.map(l => [l.id, l.status])), 'statusById phải là map id -> status lúc nhập của chính lead đó');
  const compEntry = h.captured.find(e => e.entityType === 'company');
  assert.ok(compEntry && !('statusById' in compEntry.changes[0]), 'mục tổng công ty không gắn statusById');
  /* batchInfo (audit.js) đọc được payload mà không vỡ render */
  assert.deepEqual(J(h.run(`window.SavaAuditUI.batchInfo(${JSON.stringify(leadEntries[0])}).statusById`)), J(ch.statusById));
  assert.ok(h.run(`window.SavaAuditUI.entryHTML(S, ${JSON.stringify(leadEntries[0])})`).includes('mix-batch'));
  /* Đưa mục audit thật + lead thật vào hàm báo cáo (kỳ Tất cả cho độc lập ngày chạy) */
  const D = loadShared();
  const r = D.dashConversionsByStatusInPeriod(leadsNow.map(l => ({ ...l, line: 'metaverse' })), [], [J(leadEntries[0])], null, new Date(), null, '');
  const byStatus = {};
  leadsNow.forEach(l => { byStatus[l.status] = (byStatus[l.status] || 0) + 1; });
  assert.equal(totalOf(r, 'sent_connect').count, 5); assert.equal(totalOf(r, 'first_message').count, 2); assert.equal(totalOf(r, 'new').count, 1);
  /* Click-through thật trong app: ô hoang × sent_connect mở đúng tập ID */
  h.run(`dashConversionLast = { conversion: window.SavaDash.dashConversionsByStatusInPeriod(S.leads, [], ${JSON.stringify([J(leadEntries[0])])}, null, new Date(), null, ''), periodLabel: 'Tất cả' };`);
  h.run(`dashOpenLeadConversionCell('hoang', 'sent_connect')`);
  const opened = J(h.run(`leadFunnelIds.ids`)).sort();
  const expected = leadsNow.filter(l => l.status === 'sent_connect').map(l => l.id).sort();
  assert.deepEqual(opened, expected, 'click-through phải mở đúng 5 lead sent_connect của lô');
  /* Chart vẽ từ cùng kết quả: donut + cột chồng chứa đúng các tổng cột */
  const chartHtml = h.run(`dashboardConversionChartsHTML(dashConversionLast.conversion)`);
  assert.ok(chartHtml.includes('>5<') || chartHtml.includes('5'), 'chart phải hiện tổng sent_connect = 5: ' + chartHtml.slice(0, 400));
  assert.ok(chartHtml.includes('Trước chuyển đổi (Lead)'), 'donut Lead/Deal phải có mặt');
});

test('E2E gỡ lô sau import: lead bị xoá khỏi state nên báo cáo (tập leads hiện tại) về 0 cho lô đó', async () => {
  const h = loadIndex(baseState());
  const rows = [['Company Name', 'PIC', 'Email', 'Status'], ['Comp A', 'PIC A', 'a@x.vn', 'Sent connect'], ['Comp B', 'PIC B', 'b@x.vn', 'Sent connect']];
  h.run(`impData = { fileName: 'rm.xlsx', sheetNames: ['S1'], sheetName: 'S1', wb: null, aoa: ${JSON.stringify(rows)}, links: {}, headerIdx: 0, headers: ['Company Name','PIC','Email','Status'], mapping: ['companyName','picName','email','status'] };`);
  h.getEl('imp_owner').value = 'hoang'; h.getEl('imp_line').value = 'metaverse'; h.getEl('imp_vertical').value = ''; h.getEl('imp_batch').value = 'rm-batch';
  h.run(`impRunPreview()`);
  h.captured.length = 0;
  await h.run(`impApply()`);
  const importEntry = J(h.captured.find(e => e.entityType === 'lead'));
  const D = loadShared();
  const before = D.dashConversionsByStatusInPeriod(J(h.run(`S.leads`)), [], [importEntry], null, new Date(), null, '');
  assert.equal(totalOf(before, 'sent_connect').count, 2, 'trước gỡ: đếm 2');
  h.run(`curView = 'import'; render();`);
  h.run(`impRemoveBatch(0)`);
  assert.equal(h.run(`S.leads.length`), 0);
  const after = D.dashConversionsByStatusInPeriod(J(h.run(`S.leads`)), [], [importEntry], null, new Date(), null, '');
  assert.equal(after.columnTotals.lead.reduce((a, c) => a + c.count, 0), 0, 'sau gỡ lô: lead không còn tồn tại -> không đếm, nhất quán sự kiện cá nhân của lead đã xoá');
});
