import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx/xlsx.mjs';
import { EXCEL_HEADERS, parseExcel, normalizeTime, normalizeAmount } from '../src/api/excel.js';
import { validateDonationResponse } from '../src/api/validation.js';
import { createUploadWorkflow, validateUploadResult } from '../src/api/uploadWorkflow.js';
import { normalizeContribution, summarizeAdditionalContribution, formatContribution, contributionWithAdditional } from '../src/additionalContribution.js';

const season = '시즌1', round = 'HM레이블 12회차';
const scope = { season, round, team: 'C팀' };
function excel(matrix, date1904 = false) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(matrix), '데이터');
  book.Workbook = { WBProps: { date1904 } };
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}
const fixture = count => Array.from({ length: count }, (_, i) => [String(i).padStart(6, '0'), '한글♡중복', i % 2 ? '' : '긴 채팅'.repeat(100), '멤버 A', '후원', i % 3 ? '1,234개' : -100, 46296.5]);
const storage = () => { const map = new Map(); return { getItem: key => map.get(key), setItem: (key, value) => map.set(key, value), removeItem: key => map.delete(key) }; };
const response = rows => ({ success: true, count: rows.length, data: rows });
function serverRows(rows) { return rows.map((row, i) => ({ id: i + 1, ...scope, user_id: row.아이디,
  nickname: row.닉네임, chat: row.채팅, streamer: row.스트리머, type: row.종류, amount: row.개수, time: row.시간, additional_amount: row.기여도 ?? 0 })); }

for (const count of [99, 100, 101, 499, 500, 501, 999, 1000, 1001, 1250, 2500, 2700, 5000, 10000, 10005]) {
  test(`${count} rows: full Excel → one POST → stored IDs → full read verification`, async () => {
    const parsed = parseExcel(excel([EXCEL_HEADERS, ...fixture(count)]), scope);
    assert.equal(parsed.validRows, count);
    assert.equal(parsed.errors.length, 0);
    const stored = serverRows(parsed.rows);
    let calls = 0;
    const upload = createUploadWorkflow({ storage: storage(), post: async body => {
      calls++;
      assert.equal(body.data.length, count);
      assert.equal(body.season, season); assert.equal(body.round, round);
      assert.equal(body.team, undefined); assert.equal(body.data[0].id, undefined);
      assert.equal(body.data[0]._row, undefined); assert.equal(body.data.at(-1)['아이디'], String(count - 1).padStart(6, '0'));
      return { success: true, requestedRows: count, insertedRows: count, failedRows: 0, data: stored };
    }, read: async () => response(stored) });
    const result = await upload({ rows: parsed.rows, season, round });
    assert.equal(calls, 1); assert.equal(result.verifiedRows, count); assert.equal(result.complete, true);
    const rawSum = parsed.rows.reduce((sum, row) => sum + row.개수, 0);
    const loaded = validateDonationResponse(response(stored), scope);
    assert.equal(new Set(loaded.map(row => row.id)).size, count);
    assert.equal(loaded.reduce((sum, row) => sum + row.amount, 0), rawSum);
    assert.equal(loaded[0].amount, -100);
    await assert.rejects(upload({ rows: parsed.rows, season, round }), /이미 전송/);
    assert.equal(calls, 1);
  });
}

test('Excel: original IDs, repeated donations, negative/zero/bigint, local time, blank rows, ignored extra columns', () => {
  const rows = fixture(3); rows[1][5] = 0; rows[2][5] = '-9223372036854775808'; rows[2][6] = '2026-11-26 21:23:45';
  const parsed = parseExcel(excel([[...EXCEL_HEADERS, '기여도', '메모', 'id'], rows[0], [], ...rows.slice(1)]), scope);
  assert.equal(parsed.validRows, 3); assert.equal(parsed.excluded.length, 1);
  assert.equal(parsed.rows[0].아이디, '000000'); assert.equal(parsed.rows[0].개수, -100);
  assert.equal(parsed.rows[1].개수, 0); assert.equal(parsed.rows[2].개수, '-9223372036854775808');
  assert.equal(parsed.rows[0].시간, '2026-10-01 12:00:00');
  assert.equal(parsed.rows[2].시간, rows[2][6]); assert.equal(parsed.rows[0].id, undefined);
  assert.equal(parsed.rows[1]._row, 4);
  assert.equal(normalizeTime(1.5, true), '1904-01-02 12:00:00');
});

test('reject bad headers, dates, numeric precision and invalid integer instead of silently coercing', () => {
  assert.throws(() => parseExcel(excel([['아이디'], ['test']]), scope), /필수 컬럼/);
  for (const value of ['oops', 1.5, Number.MAX_SAFE_INTEGER + 1, '9223372036854775808']) assert.throws(() => normalizeAmount(value));
  for (const value of ['2026-02-30', '2026-11-26T12:00:00Z', '2026-11-26 25:00:00', 60]) assert.throws(() => normalizeTime(value));
  const rows = fixture(2); rows[1][5] = 'bad';
  const parsed = parseExcel(excel([EXCEL_HEADERS, ...rows]), scope);
  assert.equal(parsed.dataRows, 2); assert.equal(parsed.validRows, 1); assert.equal(parsed.errors[0].row, 3);
});

test('read refuses partial counts, duplicate IDs, mixed seasons/teams/rounds and invalid success', () => {
  const row = { id: 1, ...scope };
  for (const bad of [{ success: true, count: 2, data: [row] }, response([row, row]), response([{ ...row, season: '시즌2' }]),
    response([{ ...row, team: 'H팀' }]), response([{ ...row, round: '다른 회차' }]), { ...response([row]), success: false }]) {
    assert.throws(() => validateDonationResponse(bad, scope));
  }
  assert.deepEqual(validateDonationResponse(response([]), scope), []);
});

test('207 partial storage never succeeds and cannot be retried; exact server failure batch retained', async () => {
  const parsed = parseExcel(excel([EXCEL_HEADERS, ...fixture(501)]), scope);
  const rows = serverRows(parsed.rows).filter((_, i) => i < 100 || i >= 200);
  const failures = [{ batchNumber: 2, startIndex: 100, endIndex: 199, count: 100 }];
  let calls = 0;
  const upload = createUploadWorkflow({ storage: storage(), post: async () => { calls++; return {
    success: false, requestedRows: 501, insertedRows: 401, failedRows: 100, failedBatches: failures, data: rows,
  }; }, read: async () => response(rows) });
  const result = await upload({ rows: parsed.rows, season, round });
  assert.equal(result.complete, false); assert.equal(result.verifiedRows, 401); assert.deepEqual(result.failedBatches, failures);
  await assert.rejects(upload({ rows: parsed.rows, season, round }), /이미 전송/); assert.equal(calls, 1);
});

test('network timeout after POST locks retry; unknown counts are never reported as zero/success', async () => {
  let calls = 0;
  const upload = createUploadWorkflow({ storage: storage(), post: async () => { calls++; throw new Error('timeout'); }, read: async () => {} });
  const options = { rows: parseExcel(excel([EXCEL_HEADERS, ...fixture(1)]), scope).rows, season, round };
  await assert.rejects(upload(options), /timeout/); await assert.rejects(upload(options), /이미 전송/); assert.equal(calls, 1);
  assert.throws(() => validateUploadResult({ success: true, data: [] }, 1), /실제 저장 건수/);
});

test('readback failure or missing saved IDs cannot produce upload success', async () => {
  for (const read of [async () => { throw new Error('read failed'); }, async () => response([])]) {
    const rows = parseExcel(excel([EXCEL_HEADERS, ...fixture(1)]), scope).rows;
    const upload = createUploadWorkflow({ storage: storage(), post: async () => ({ success: true, requestedRows: 1, insertedRows: 1, failedRows: 0, data: serverRows(rows) }), read });
    const result = await upload({ rows, season, round });
    assert.equal(result.complete, false); assert.equal(result.insertedRows, 1);
  }
});

test('in-flight double click, unavailable storage and >10MB are rejected before another POST', async () => {
  const rows = parseExcel(excel([EXCEL_HEADERS, ...fixture(1)]), scope).rows;
  let release;
  const upload = createUploadWorkflow({ storage: storage(), post: () => new Promise(resolve => { release = resolve; }), read: async () => response(serverRows(rows)) });
  const first = upload({ rows, season, round });
  await assert.rejects(upload({ rows, season, round }), /진행 중/);
  await new Promise(resolve => setTimeout(resolve, 10));
  release({ success: true, requestedRows: 1, insertedRows: 1, failedRows: 0, data: serverRows(rows) }); await first;
  let posts = 0;
  const unavailable = createUploadWorkflow({ storage: { getItem() { throw new Error('blocked'); } }, post: () => posts++ });
  await assert.rejects(unavailable({ rows, season, round }), /blocked/); assert.equal(posts, 0);
  await assert.rejects(unavailable({ rows: [{ 채팅: 'a'.repeat(10 * 1024 * 1024) }], season, round }), /10MB/);
});

test('server cannot silently change an original amount or text and still report success', async () => {
  const rows = parseExcel(excel([EXCEL_HEADERS, ...fixture(1)]), scope).rows;
  const changed = serverRows(rows);
  changed[0].amount = 100;
  const upload = createUploadWorkflow({ storage: storage(), post: async () => ({ success: true,
    requestedRows: 1, insertedRows: 1, failedRows: 0, data: changed }), read: async () => response(changed) });
  await assert.rejects(upload({ rows, season, round }), /원본 데이터와 다릅니다/);
});

test('definitive pre-write validation rejection allows manual retry after correction, without automatic POST', async () => {
  const rows = parseExcel(excel([EXCEL_HEADERS, ...fixture(1)]), scope).rows;
  let calls=0;
  const workflow = createUploadWorkflow({ storage:storage(), post:async()=>{
    if (++calls === 1) throw Object.assign(new Error('400'), {notStored:true});
    return {success:true,requestedRows:1,insertedRows:1,failedRows:0,data:serverRows(rows)};
  }, read:async()=>response(serverRows(rows)) });
  await assert.rejects(workflow({rows,season,round}), /400/);
  assert.equal(calls,1);
  assert.equal((await workflow({rows,season,round})).complete,true);
  assert.equal(calls,2);
});

test('optional contribution uses header names, strict bigint integers and Excel row/column errors', () => {
  for (const value of [undefined, null, '', '  ', 0, '+0', '-0']) assert.equal(normalizeContribution(value), 0);
  for (const [value, expected] of [['+1,234', 1234], ['-12,345', -12345], ['9223372036854775807', '9223372036854775807'],
    ['-9223372036854775808', '-9223372036854775808']]) assert.equal(normalizeContribution(value), expected);
  for (const value of ['1,23', '1,,000', '1.0', '1e3', '100개', true, {}, [], 1.1, NaN, Infinity,
    Number.MAX_SAFE_INTEGER + 1, '9223372036854775808', '-9223372036854775809']) assert.throws(() => normalizeContribution(value), /기여도/);
  const matrix = [['기여도', ...EXCEL_HEADERS], ['-1,234', ...fixture(1)[0]], ['bad', ...fixture(1)[0]], ['  ', ...fixture(1)[0]]];
  const parsed = parseExcel(excel(matrix), scope);
  assert.equal(parsed.rows[0].기여도, -1234);
  assert.equal(parsed.rows[1].기여도, 0);
  assert.equal(parsed.errors[0].row, 3);
  assert.match(parsed.errors[0].message, /기여도/);
  assert.equal(parseExcel(excel([EXCEL_HEADERS, ...fixture(1)]), scope).rows[0].기여도, 0);
  assert.throws(() => parseExcel(excel([[...EXCEL_HEADERS, '기여도', '기여도'], fixture(1)[0]]), scope), /기여도.*중복/);
});

test('88 sample rows / 10 nonzero contributions keep identity through payload, response and readback', async () => {
  const input = fixture(88).map((row, i) => [...row, i < 10 ? (i % 2 ? '-1,234' : '9007199254740993') : '']);
  const parsed = parseExcel(excel([[...EXCEL_HEADERS, '기여도'], ...input]), scope);
  assert.equal(parsed.rows.length, 88);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.filter(row => row.기여도 !== 0).length, 10);
  const stored = serverRows(parsed.rows).map(row => ({ ...row, additional_amount: String(row.additional_amount), amount: String(row.amount) }));
  const upload = createUploadWorkflow({ storage: storage(), post: async body => {
    for (const [index, row] of body.data.entries()) {
      assert.equal(row.아이디, parsed.rows[index].아이디);
      assert.equal(row.기여도, parsed.rows[index].기여도);
      assert.equal(row.개수, parsed.rows[index].개수);
    }
    return { success: true, requestedRows: 88, insertedRows: 88, failedRows: 0, data: stored };
  }, read: async () => response(stored) });
  assert.equal((await upload({ rows: parsed.rows, season, round })).complete, true);
});

test('pre-change upload fingerprints block old files including saved/pending/partial/unknown states', async () => {
  const rows = parseExcel(excel([EXCEL_HEADERS, ...fixture(1)]), scope).rows;
  const legacyData = rows.map(row => Object.fromEntries(EXCEL_HEADERS.map(key => [key, row[key]])));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ data: legacyData, season, round })));
  const key = 'hm-label-upload:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  for (const status of ['saved', 'pending', 'partial', 'unknown']) {
    const memory = storage(); memory.setItem(key, status);
    let calls = 0;
    const upload = createUploadWorkflow({ storage: memory, post: async () => { calls++; } });
    for (const contribution of [undefined, 0, 120000]) {
      await assert.rejects(upload({ rows: rows.map(row => ({ ...row, 기여도: contribution })), season, round }), /이미 전송/);
    }
    assert.equal(calls, 0);
  }
});

test('missing/changed/unsafe DB contribution in upload response or readback can never complete', async () => {
  const rows = parseExcel(excel([[...EXCEL_HEADERS, '기여도'], [...fixture(1)[0], '9007199254740993']]), scope).rows;
  for (const value of [undefined, null, '', '9007199254740992', 9007199254740992]) {
    const original = serverRows(rows);
    const changed = original.map(row => ({ ...row, additional_amount: value }));
    const resultBody = data => ({ success: true, requestedRows: 1, insertedRows: 1, failedRows: 0, data });
    const badResponse = createUploadWorkflow({ storage: storage(), post: async () => resultBody(changed), read: async () => response(changed) });
    await assert.rejects(badResponse({ rows, season, round }));
    const badRead = createUploadWorkflow({ storage: storage(), post: async () => resultBody(original), read: async () => response(changed) });
    assert.equal((await badRead({ rows, season, round })).complete, false);
  }
});

test('additional summary preserves order, repeated nicknames, signs and totals across display pages', () => {
  const rows = Array.from({ length: 205 }, (_, i) => ({ id: i + 1, nickname: '반복', additional_amount: i % 2 ? '-10' : '9007199254740993' }));
  rows.push({ id: 206, additional_amount: 0 }, { id: 207 });
  const summary = summarizeAdditionalContribution(rows);
  assert.equal(summary.rows.length, 205);
  assert.deepEqual(summary.rows.map(row => row.id), rows.slice(0, 205).map(row => row.id));
  assert.equal(summary.total, 103n * 9007199254740993n - 1020n);
  assert.equal(formatContribution(-1234n), '-1,234점');
  assert.equal(contributionWithAdditional(7678300, 120000n), 7798300n);
  assert.equal(contributionWithAdditional(7678300, 0n), 7678300n);
  assert.deepEqual(summarizeAdditionalContribution([{ additional_amount: null }, {}]), { rows: [], total: 0n });
});

test('nonzero signed contributions survive partial batch storage and keep retries locked', async () => {
  const rows = parseExcel(excel([[...EXCEL_HEADERS, '기여도'], ...fixture(205).map((row, i) => [...row, i % 2 ? -1234 : 1000])]), scope).rows;
  const stored = serverRows(rows).filter((_, i) => i < 100 || i >= 200);
  const upload = createUploadWorkflow({ storage: storage(), post: async () => ({
    success: false, requestedRows: 205, insertedRows: 105, failedRows: 100,
    failedBatches: [{ batchNumber: 2, startIndex: 100, endIndex: 199, count: 100 }], data: stored
  }), read: async () => response(stored) });
  const result = await upload({ rows, season, round });
  assert.equal(result.complete, false);
  assert.equal(result.verifiedRows, 105);
  assert.equal(result.data[1].additional_amount, -1234);
  await assert.rejects(upload({ rows, season, round }), /이미 전송/);
});
