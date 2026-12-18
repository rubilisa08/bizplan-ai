/** a ÷ b × 100을 소수 첫째 자리로 반올림. b가 0이면 null. 정수 연산으로 부동소수 오차를 피한다. */
export function percent(a: number, b: number): number | null {
  if (b === 0) return null;
  return roundHalfUp((a * 1000) / b) / 10;
}

/** 0.5를 0에서 먼 쪽으로 반올림(음수도 대칭) */
export function roundHalfUp(x: number): number {
  return Math.sign(x) * Math.round(Math.abs(x));
}

export const periodOf = (date: string) => date.slice(0, 7);

export function daysInMonth(period: string): number {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addMonths(period: string, n: number): string {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function dayDiff(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

export function sum<T>(items: T[], f: (x: T) => number): number {
  return items.reduce((s, x) => s + f(x), 0);
}
