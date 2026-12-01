import test from 'node:test';
import assert from 'node:assert/strict';
import { DONATION_TYPES, normalizeDonationType, summarizeDonationTypes, formatDonationAmount } from '../src/donationTypes.js';

const row = (type, amount, nickname = '후원자', user_id = 'id') => ({ type, amount, nickname, user_id });

test('only observed platform names are normalized; unverified aliases stay unclassified', () => {
  for (const type of DONATION_TYPES) assert.equal(normalizeDonationType(` ${type.slice(0, 2)} ${type.slice(2)}\n`), type);
  for (const type of ['후원', '계좌', 'toonation', 'TOONATION', 'funnation', '', null, undefined]) {
    assert.equal(normalizeDonationType(type), null);
  }
});

test('aggregate repeated donors per platform, retaining signed adjustments and original identity', () => {
  const rows = [row('계좌후원', 100000), row('계좌후원', 50000), row('계좌후원', -10000),
    row('투네이션', 30000), row('펀네이션', 20000), row('계좌후원', 1000, '후원자', 'other'),
    row('계좌후원', 200000, '다른 후원자'), row('알 수 없음', 999999)];
  const original = structuredClone(rows);
  const groups = summarizeDonationTypes(rows);
  assert.equal(formatDonationAmount(100000n), '100,000원');
  assert.equal(formatDonationAmount(-10000n), '-10,000원');
  assert.deepEqual(groups.map(g => g.total), [341000n, 30000n, 20000n]);
  assert.deepEqual(groups.map(g => g.donorCount), [3, 1, 1]);
  assert.deepEqual(groups[0].donors.map(d => d.total), [200000n, 140000n, 1000n]);
  for (const group of groups) assert.equal(group.total, group.donors.reduce((s, d) => s + d.total, 0n));
  assert.deepEqual(rows, original);
});

test('empty/null/zero amounts, fallback nickname and negative-only donors remain valid', () => {
  assert.deepEqual(summarizeDonationTypes([]).map(g => [g.total, g.donorCount, g.donors]), [[0n, 0, []], [0n, 0, []], [0n, 0, []]]);
  assert.equal(formatDonationAmount(0n), '0원');
  const [group] = summarizeDonationTypes([row('계좌후원', null, '', ''), row('계좌후원', 0, '', ''), row('계좌후원', -3, '차감')]);
  assert.equal(group.total, -3n);
  assert.equal(group.donorCount, 2);
  assert.equal(group.donors[0].nickname, '(닉네임 없음)');
  assert.equal(group.donors[1].total, -3n);
});

test('large DB integers and totals retain precision; corrupt amounts are explicit', () => {
  const [group] = summarizeDonationTypes([row('계좌후원', '9,223,372,036,854,775,807'), row('계좌후원', '1')]);
  assert.equal(group.total, 9223372036854775808n);
  assert.equal(formatDonationAmount(group.total), '9,223,372,036,854,775,808원');
  for (const value of [NaN, Infinity, 'bad', 1.5, Number.MAX_SAFE_INTEGER + 1, {}]) {
    const [invalid] = summarizeDonationTypes([row('계좌후원', value)]);
    assert.equal(invalid.total, null);
    assert.equal(formatDonationAmount(invalid.total), '금액 확인 필요');
  }
});

for (const count of [501, 1001, 10005]) {
  test(`${count} rows: include all records beyond the existing display pagination`, () => {
    const rows = Array.from({ length: count }, (_, i) => row(DONATION_TYPES[i % 3], i % 5 === 0 ? -100 : 200, `후원자${i % 11}`, `id${i % 11}`));
    const groups = summarizeDonationTypes(rows);
    assert.equal(groups.reduce((sum, g) => sum + g.total, 0n), rows.reduce((sum, r) => sum + BigInt(r.amount), 0n));
    for (const group of groups) {
      const expected = rows.filter(r => r.type === group.type);
      assert.equal(group.total, expected.reduce((sum, r) => sum + BigInt(r.amount), 0n));
      assert.equal(group.donorCount, 11);
    }
  });
}
