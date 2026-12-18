// AI가 쓴 문장의 숫자가 '확인된 데이터'에 실제로 있는지 검사한다.
//
// 종류별 규칙
// - 금액(원·만·억 단위가 붙었거나 1,000 이상): 확인된 금액과 원 단위까지 정확히 같아야 한다.
// - 비율(%): 확인된 비율과 0.05 이내.
// - 그 밖의 작은 수(날짜, 일수, 건수): 확인된 데이터에 같은 수가 있어야 한다.
// 알려진 한계: 작은 수는 종류를 구분하지 않으므로 '14건'은 날짜 14일이 있으면 통과한다.

export type NumberKind = "amount" | "percent" | "small";

export interface ExtractedNumber {
  raw: string;
  value: number;
  kind: NumberKind;
}

const UNIT: Record<string, number> = { 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3 };
const PATTERN = /(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(억|천만|백만|만|천)?\s*(원|%|퍼센트)?/g;

export function extractNumbers(text: string): ExtractedNumber[] {
  const out: ExtractedNumber[] = [];
  for (const m of text.matchAll(PATTERN)) {
    const [raw, intPart, frac, unit, suffix] = m;
    const base = Number(intPart.replace(/,/g, "") + (frac ? `.${frac}` : ""));
    if (suffix === "%" || suffix === "퍼센트") {
      out.push({ raw: raw.trim(), value: base, kind: "percent" });
      continue;
    }
    const value = Math.round(base * (unit ? UNIT[unit] : 1));
    const kind: NumberKind = unit || suffix === "원" || value >= 1000 ? "amount" : "small";
    out.push({ raw: raw.trim(), value, kind });
  }
  return out;
}

export interface Allowed {
  amounts: Set<number>;
  percents: number[];
  small: Set<number>;
}

export function allowedFrom(texts: string[]): Allowed {
  const a: Allowed = { amounts: new Set(), percents: [], small: new Set() };
  for (const t of texts) {
    for (const n of extractNumbers(t)) {
      if (n.kind === "amount") a.amounts.add(n.value);
      else if (n.kind === "percent") a.percents.push(n.value);
      else a.small.add(n.value);
    }
  }
  return a;
}

/** 확인된 데이터에 없는 숫자 목록을 돌려준다. 비어 있으면 통과. */
export function findUnsupportedNumbers(text: string, allowed: Allowed): ExtractedNumber[] {
  return extractNumbers(text).filter((n) => {
    if (n.kind === "amount") return !allowed.amounts.has(n.value);
    if (n.kind === "percent") return !allowed.percents.some((p) => Math.abs(p - n.value) <= 0.05);
    return !allowed.small.has(n.value);
  });
}
