import { Answers, BudgetRow, CostType, Transaction, lineKey } from "./types";
import { addMonths, daysInMonth, periodOf, roundHalfUp, sum } from "./util";

export interface LineForecast {
  department: string;
  category: string;
  costType: CostType;
  budget: number;
  actualToDate: number;
  forecast: number;
  /** 월말 예측 − 예산. 양수면 초과 */
  overrun: number;
  /** 이번 달 거래 중 '다음 달 지출이 당겨진 것'으로 답한 금액 */
  pulledForward: number;
}

export interface MonthEndForecast {
  period: string;
  asOfDate: string;
  elapsedDays: number;
  remainingDays: number;
  lines: Record<string, LineForecast>;
  total: { actualToDate: number; forecast: number; budget: number; overrun: number };
}

/**
 * 월말 예측.
 * - 변동비: 현재까지 실적 + 일평균(일회성·당겨진 지출 제외) × 남은 일수
 * - 고정비: 이번 달 실적 → 전월 실적 → 예산 순으로 사용
 * - 예산 행이 없는 라인은 변동비로 본다
 */
export function computeMonthEndForecast(
  budgets: BudgetRow[],
  transactions: Transaction[],
  asOfDate: string,
  answers: Answers = {},
): MonthEndForecast {
  const period = periodOf(asOfDate);
  const elapsedDays = Number(asOfDate.slice(8, 10));
  const remainingDays = daysInMonth(period) - elapsedDays;
  const prevPeriod = addMonths(period, -1);

  const current = transactions.filter((t) => periodOf(t.date) === period && t.date <= asOfDate);
  const lines: Record<string, LineForecast> = {};
  const touch = (department: string, category: string) =>
    (lines[lineKey(department, category)] ??= {
      department, category, costType: "variable", budget: 0, actualToDate: 0, forecast: 0, overrun: 0, pulledForward: 0,
    });

  for (const b of budgets) {
    if (b.period !== period) continue;
    const l = touch(b.department, b.category);
    l.budget += b.amount;
    if (b.costType) l.costType = b.costType;
  }
  for (const t of current) touch(t.department, t.category);

  for (const [key, l] of Object.entries(lines)) {
    const txns = current.filter((t) => lineKey(t.department, t.category) === key);
    l.actualToDate = sum(txns, (t) => t.amount);
    l.pulledForward = sum(txns.filter((t) => answers[t.id] === "pulled_forward"), (t) => t.amount);

    if (l.costType === "fixed") {
      if (l.actualToDate > 0) l.forecast = l.actualToDate;
      else {
        const prev = sum(transactions.filter((t) => periodOf(t.date) === prevPeriod && lineKey(t.department, t.category) === key), (t) => t.amount);
        l.forecast = prev > 0 ? prev : l.budget;
      }
    } else {
      const base = sum(
        txns.filter((t) => answers[t.id] !== "one_off" && answers[t.id] !== "pulled_forward"),
        (t) => t.amount,
      );
      l.forecast = l.actualToDate + (elapsedDays > 0 ? roundHalfUp((base * remainingDays) / elapsedDays) : 0);
    }
    l.overrun = l.forecast - l.budget;
  }

  const all = Object.values(lines);
  const total = {
    actualToDate: sum(all, (l) => l.actualToDate),
    forecast: sum(all, (l) => l.forecast),
    budget: sum(all, (l) => l.budget),
    overrun: 0,
  };
  total.overrun = total.forecast - total.budget;
  return { period, asOfDate, elapsedDays, remainingDays, lines, total };
}

export type RemainingMethod = "budget" | "avg3";

export interface LineLanding {
  department: string;
  category: string;
  closedActual: number;
  currentMonthForecast: number;
  remainingExpected: number;
  landing: number;
  annualBudget: number;
  diff: number;
}

export type AnnualLanding =
  | { status: "insufficient_data" }
  | {
      status: "ok";
      year: string;
      method: RemainingMethod;
      closedMonths: string[];
      remainingMonths: string[];
      lines: Record<string, LineLanding>;
      total: { landing: number; annualBudget: number; diff: number };
    };

/**
 * 연간 착지 예측 = 지난달까지 누적 실적 + 이번 달 월말 예측 + 남은 달 예상.
 * '다음 달 지출이 당겨진 것' 금액은 바로 다음 달 예상에서 뺀다(0 미만 불가).
 */
export function computeAnnualLanding(
  budgets: BudgetRow[],
  transactions: Transaction[],
  monthEnd: MonthEndForecast,
  method: RemainingMethod,
): AnnualLanding {
  const period = monthEnd.period;
  const year = period.slice(0, 4);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  const dataMonths = new Set(transactions.map((t) => periodOf(t.date)));
  const closedMonths = months.filter((m) => m < period && dataMonths.has(m));
  if (closedMonths.length === 0) return { status: "insufficient_data" };
  const remainingMonths = months.filter((m) => m > period);
  const recent = closedMonths.slice(-3);

  const lines: Record<string, LineLanding> = {};
  const touch = (department: string, category: string) =>
    (lines[lineKey(department, category)] ??= {
      department, category, closedActual: 0, currentMonthForecast: 0, remainingExpected: 0, landing: 0, annualBudget: 0, diff: 0,
    });

  for (const b of budgets) if (b.period.startsWith(year)) touch(b.department, b.category).annualBudget += b.amount;
  for (const t of transactions) if (closedMonths.includes(periodOf(t.date))) touch(t.department, t.category).closedActual += t.amount;
  for (const l of Object.values(monthEnd.lines)) touch(l.department, l.category).currentMonthForecast = l.forecast;

  for (const [key, l] of Object.entries(lines)) {
    const pulled = monthEnd.lines[key]?.pulledForward ?? 0;
    const perMonth = remainingMonths.map((m) => {
      if (method === "budget") {
        return sum(budgets.filter((b) => b.period === m && lineKey(b.department, b.category) === key), (b) => b.amount);
      }
      const recentTotal = sum(
        transactions.filter((t) => recent.includes(periodOf(t.date)) && lineKey(t.department, t.category) === key),
        (t) => t.amount,
      );
      return roundHalfUp(recentTotal / recent.length);
    });
    if (perMonth.length > 0) perMonth[0] = Math.max(0, perMonth[0] - pulled);
    l.remainingExpected = sum(perMonth, (x) => x);
    l.landing = l.closedActual + l.currentMonthForecast + l.remainingExpected;
    l.diff = l.landing - l.annualBudget;
  }

  const all = Object.values(lines);
  const total = { landing: sum(all, (l) => l.landing), annualBudget: sum(all, (l) => l.annualBudget), diff: 0 };
  total.diff = total.landing - total.annualBudget;
  return { status: "ok", year, method, closedMonths, remainingMonths, lines, total };
}
