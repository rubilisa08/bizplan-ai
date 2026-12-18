// AI에게 줄 '확인된 데이터'. 모두 계산 코드의 결과이며, AI는 이 목록 밖의 숫자를 쓰면 안 된다.
import type { Breakdown, MonthEndForecast, VarianceResult } from "../calc";

export interface Fact {
  id: string; // "F1"
  lineKey: string;
  text: string;
}

export interface DiagnosisTarget {
  lineKey: string;
  /** 질문 대상이 될 수 있는 거래 */
  transactions: { id: string; date: string; vendor?: string; memo?: string; amount: number }[];
}

export interface DiagnosisInput {
  period: string;
  asOfDate: string;
  facts: Fact[];
  targets: DiagnosisTarget[];
}

export const won = (n: number) => `${n.toLocaleString("en-US")}원`;
const pct = (n: number | null) => (n === null ? "계산 불가(예산 없음)" : `${n.toFixed(1)}%`);

/** 초과했거나 월말 초과가 예상되는 라인만 진단 대상으로 삼는다. */
export function buildDiagnosisInput(
  variance: VarianceResult,
  monthEnd: MonthEndForecast,
  breakdowns: Record<string, Breakdown>,
): DiagnosisInput {
  const facts: Fact[] = [];
  const targets: DiagnosisTarget[] = [];
  const add = (lineKey: string, text: string) => facts.push({ id: `F${facts.length + 1}`, lineKey, text });

  add("*", `기준일 ${monthEnd.asOfDate}, ${monthEnd.period} 경과 ${monthEnd.elapsedDays}일, 남은 ${monthEnd.remainingDays}일`);

  for (const [key, f] of Object.entries(monthEnd.lines)) {
    const v = variance.byLine[key];
    if (!v || (v.diff <= 0 && f.overrun <= 0)) continue;

    add(key, `${key} 예산 ${won(v.budget)}, 현재까지 실적 ${won(v.actual)}, 집행률 ${pct(v.rate)}`);
    add(key, `${key} 월말 예상 지출 ${won(f.forecast)} (${f.costType === "fixed" ? "고정비" : "변동비"}), 예산 대비 ${f.overrun >= 0 ? "초과" : "여유"} ${won(Math.abs(f.overrun))}`);

    const b = breakdowns[key];
    if (b) {
      for (const t of b.topTransactions) {
        add(key, `${key} 거래 ${t.date} ${t.vendor ?? "거래처 없음"} ${won(t.amount)} (라인 실적의 ${pct(t.share)})${t.memo ? `, 적요: ${t.memo}` : ""}`);
      }
      if (b.newVendors === null) add(key, `${key} 전월 데이터 없음`);
      else for (const n of b.newVendors) add(key, `${key} 전월에 없던 신규 거래처 ${n.vendor} ${won(n.amount)}`);
      for (const s of b.surgingVendors ?? []) {
        add(key, `${key} 거래처 ${s.vendor} 전월 ${won(s.previous)} → 이번 달 ${won(s.current)} (${s.increaseRate.toFixed(1)}% 증가)`);
      }
      for (const d of b.duplicateSuspects) {
        add(key, `${key} 중복 의심: ${d.vendor} ${won(d.amount)}이 ${d.dates.join(", ")}에 반복`);
      }
      targets.push({ lineKey: key, transactions: b.topTransactions.map(({ id, date, vendor, memo, amount }) => ({ id, date, vendor, memo, amount })) });
    } else {
      targets.push({ lineKey: key, transactions: [] });
    }
  }
  return { period: monthEnd.period, asOfDate: monthEnd.asOfDate, facts, targets };
}
