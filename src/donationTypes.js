// Verified from GET /supabase-data-rable (시즌1, 428 rows, 2026-12-01).
// Do not guess aliases for platforms that have not been observed in the source.
export const DONATION_TYPES = ['계좌후원', '투네이션', '펀네이션'];
// amount is KRW as confirmed by the project owner; no conversion is needed.
export const DONATION_AMOUNT_UNIT = '원';

export function normalizeDonationType(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/\s/g, '').toLowerCase();
  return DONATION_TYPES.find(type => type.toLowerCase() === normalized) ?? null;
}

function integerAmount(value) {
  if (value == null || value === '') return 0n;
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
  if (!['number', 'string', 'bigint'].includes(typeof value)) return null;
  const text = String(value).replace(/,/g, '').trim();
  return /^[+-]?\d+$/.test(text) ? BigInt(text) : null;
}

export function summarizeDonationTypes(rows) {
  const groups = new Map(DONATION_TYPES.map(type => [type, { type, total: 0n, donors: new Map(), invalid: false }]));
  for (const row of rows) {
    const group = groups.get(normalizeDonationType(row.type));
    if (!group) continue; // Unknown types remain in the existing overall statistics only.
    const nickname = row.nickname || '(닉네임 없음)';
    const userId = row.user_id || '';
    const key = `${nickname}__${userId}`; // Same identity rule as the existing overall donor list.
    if (!group.donors.has(key)) group.donors.set(key, { key, nickname, total: 0n, invalid: false });
    const donor = group.donors.get(key);
    const amount = integerAmount(row.amount);
    if (amount === null) {
      group.invalid = true;
      donor.invalid = true;
      continue;
    }
    group.total += amount; // Signed source amount; never use the contribution score's absolute value.
    donor.total += amount;
  }
  return [...groups.values()].map(group => ({
    type: group.type,
    total: group.invalid ? null : group.total,
    donors: [...group.donors.values()]
      .sort((a, b) => a.total === b.total ? 0 : a.total > b.total ? -1 : 1)
      .map(donor => ({ ...donor, total: donor.invalid ? null : donor.total })),
    donorCount: group.donors.size
  }));
}

const numberFormat = new Intl.NumberFormat('ko-KR');
export function formatDonationAmount(amount) {
  return amount === null ? '금액 확인 필요' : `${numberFormat.format(amount)}${DONATION_AMOUNT_UNIT}`;
}
