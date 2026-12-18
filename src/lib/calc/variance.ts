import { Amounts, BudgetRow, MonthlyActual, Transaction } from "./types";
import { percent, periodOf } from "./util";

export interface VarianceResult {
  total: Amounts;
  byDepartment: Record<string, Amounts>;
  byCategory: Record<string, Amounts>;
  /** 키: "부서/비용항목" */
  byLine: Record<string, Amounts & { department: string; category: string }>;
}

type ActualInput = Pick<MonthlyActual, "department" | "category" | "amount">;

/** 거래 내역 또는 월 합계를 같은 모양으로 맞춘다. */
export function actualsForPeriod(
  period: string,
  source: { transactions?: Transaction[]; monthly?: MonthlyActual[] },
): ActualInput[] {
  if (source.transactions) return source.transactions.filter((t) => periodOf(t.date) === period);
  return (source.monthly ?? []).filter((m) => m.period === period);
}

/** 선택한 달의 예산 대비 실적. 차이 = 실적 − 예산, 집행률 = 실적 ÷ 예산 × 100. */
export function computeVariance(budgets: BudgetRow[], actuals: ActualInput[], period: string): VarianceResult {
  const byLine: VarianceResult["byLine"] = {};
  const touch = (department: string, category: string) =>
    (byLine[`${department}/${category}`] ??= { department, category, budget: 0, actual: 0, diff: 0, rate: null });

  for (const b of budgets) if (b.period === period) touch(b.department, b.category).budget += b.amount;
  for (const a of actuals) touch(a.department, a.category).actual += a.amount;

  const byDepartment: Record<string, Amounts> = {};
  const byCategory: Record<string, Amounts> = {};
  const total: Amounts = { budget: 0, actual: 0, diff: 0, rate: null };

  for (const line of Object.values(byLine)) {
    for (const acc of [
      (byDepartment[line.department] ??= { budget: 0, actual: 0, diff: 0, rate: null }),
      (byCategory[line.category] ??= { budget: 0, actual: 0, diff: 0, rate: null }),
      total,
    ]) {
      acc.budget += line.budget;
      acc.actual += line.actual;
    }
  }
  for (const acc of [total, ...Object.values(byDepartment), ...Object.values(byCategory), ...Object.values(byLine)]) {
    acc.diff = acc.actual - acc.budget;
    acc.rate = percent(acc.actual, acc.budget);
  }
  return { total, byDepartment, byCategory, byLine };
}
