// Keep bigint values exact from Excel through upload verification and display.
export function normalizeContribution(value) {
  if (value == null || (typeof value === 'string' && !value.trim())) return 0;
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new Error('기여도: 정확한 정수여야 합니다. 큰 정수는 텍스트로 입력해주세요.');
  }
  if (!['number', 'string'].includes(typeof value) ||
      !/^[+-]?(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)$/.test(String(value).trim())) {
    throw new Error('기여도: 올바른 정수 또는 쉼표 구분 정수여야 합니다.');
  }
  const integer = BigInt(String(value).trim().replace(/,/g, ''));
  if (integer < -9223372036854775808n || integer > 9223372036854775807n) {
    throw new Error('기여도: bigint 범위를 벗어났습니다.');
  }
  return integer >= BigInt(Number.MIN_SAFE_INTEGER) && integer <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Number(integer) : integer.toString();
}

export function summarizeAdditionalContribution(rows) {
  const entries = [];
  let total = 0n;
  for (const row of rows) {
    const amount = BigInt(normalizeContribution(row.additional_amount));
    if (amount !== 0n) {
      entries.push(row);
      total += amount;
    }
  }
  return { rows: entries, total };
}

export const formatContribution = value => `${new Intl.NumberFormat('ko-KR').format(value)}점`;

export function contributionWithAdditional(existingScore, additional) {
  // Preserve the existing score calculation; add the new signed total exactly.
  return BigInt(existingScore) + additional;
}
