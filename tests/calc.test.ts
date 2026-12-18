// fixtures/의 손계산 정답과 계산 코드의 출력을 비교한다.
import { describe, expect, it } from "vitest";
import {
  actualsForPeriod,
  computeAnnualLanding,
  computeBreakdown,
  computeMonthEndForecast,
  computeScenario,
  computeVariance,
} from "../src/lib/calc";
import { findTxn, loadBudgets, loadExpected, loadMonthly, loadTransactions } from "./fixtures";

const E = loadExpected("normal");
const budgets = loadBudgets();
const txns = loadTransactions();
const period = E.period as string;
const asOf = E.asOfDate as string;

const pick = <T extends object>(obj: T, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, (obj as any)[k]]));

describe("예산 대비 실적 (normal)", () => {
  const v = computeVariance(budgets, actualsForPeriod(period, { transactions: txns }), period);

  it("전체", () => expect(v.total).toEqual(E.variance.total));
  it("부서별", () => expect(v.byDepartment).toEqual(E.variance.byDepartment));
  it("비용 항목별", () => expect(v.byCategory).toEqual(E.variance.byCategory));
});

describe("월말 예측 (normal)", () => {
  it("답변 없음", () => {
    const f = computeMonthEndForecast(budgets, txns, asOf);
    expect(f.elapsedDays).toBe(20);
    expect(f.remainingDays).toBe(10);
    for (const [key, exp] of Object.entries<any>(E.monthEnd.noAnswers.lines)) {
      expect(pick(f.lines[key], Object.keys(exp)), key).toEqual(exp);
    }
    expect(pick(f.total, ["forecast", "budget", "overrun"])).toEqual(E.monthEnd.noAnswers.total);
  });

  it("한빛기획 = 일회성", () => {
    const id = findTxn(txns, "2026-11-14", "한빛기획").id;
    const f = computeMonthEndForecast(budgets, txns, asOf, { [id]: "one_off" });
    const exp = E.monthEnd.hanbitOneOff;
    expect(pick(f.lines["마케팅팀/광고선전비"], ["forecast", "overrun"])).toEqual(exp.lines["마케팅팀/광고선전비"]);
    expect(pick(f.total, ["forecast", "overrun"])).toEqual(exp.total);
  });

  it("웰니스몰 = 당겨진 지출", () => {
    const id = findTxn(txns, "2026-11-18", "웰니스몰").id;
    const f = computeMonthEndForecast(budgets, txns, asOf, { [id]: "pulled_forward" });
    const exp = E.monthEnd.wellnessPulledForward;
    expect(pick(f.lines["경영지원팀/복리후생비"], ["forecast", "overrun"])).toEqual(exp.lines["경영지원팀/복리후생비"]);
    expect(pick(f.total, ["forecast", "overrun"])).toEqual(exp.total);
  });

  it("'반복'·'모름' 답변은 예측을 바꾸지 않는다", () => {
    const id = findTxn(txns, "2026-11-14", "한빛기획").id;
    const base = computeMonthEndForecast(budgets, txns, asOf).total.forecast;
    expect(computeMonthEndForecast(budgets, txns, asOf, { [id]: "recurring" }).total.forecast).toBe(base);
    expect(computeMonthEndForecast(budgets, txns, asOf, { [id]: "unknown" }).total.forecast).toBe(base);
  });

  it("고정비는 이번 달 실적이 없으면 전월 실적을 쓴다", () => {
    const withoutNovRent = txns.filter((t) => !(t.date === "2026-11-01" && t.vendor === "스페이스랩"));
    const f = computeMonthEndForecast(budgets, withoutNovRent, asOf);
    expect(f.lines["경영지원팀/임차료"].forecast).toBe(3000000);
  });
});

describe("연간 착지 예측 (normal)", () => {
  const check = (actual: any, exp: any) => {
    for (const [key, e] of Object.entries<any>(exp.lines)) expect(pick(actual.lines[key], Object.keys(e)), key).toEqual(e);
    expect(pick(actual.total, Object.keys(exp.total))).toEqual(exp.total);
  };
  const me = computeMonthEndForecast(budgets, txns, asOf);

  it("예산 방식", () => {
    const a = computeAnnualLanding(budgets, txns, me, "budget");
    expect(a.status).toBe("ok");
    check(a, E.annual.budgetMethod);
  });

  it("최근 3개월 방식", () => check(computeAnnualLanding(budgets, txns, me, "avg3"), E.annual.avg3Method));

  it("웰니스몰 = 당겨진 지출 (예산 방식)", () => {
    const id = findTxn(txns, "2026-11-18", "웰니스몰").id;
    const me2 = computeMonthEndForecast(budgets, txns, asOf, { [id]: "pulled_forward" });
    check(computeAnnualLanding(budgets, txns, me2, "budget"), E.annual.budgetMethodWellnessPulledForward);
  });

  it("한 달치 데이터만 있으면 insufficient_data", () => {
    const novOnly = txns.filter((t) => t.date.startsWith("2026-11"));
    const me2 = computeMonthEndForecast(budgets, novOnly, asOf);
    expect(computeAnnualLanding(budgets, novOnly, me2, "budget").status).toBe("insufficient_data");
  });
});

describe("차이 분해 (normal)", () => {
  for (const [key, exp] of Object.entries<any>(E.breakdown)) {
    it(key, () => {
      const b = computeBreakdown(txns, period, key);
      if (exp.topTransactions) {
        expect(b.topTransactions.map((t) => pick(t, ["date", "vendor", "amount", "share"]))).toEqual(exp.topTransactions);
      }
      if (exp.newVendors) expect(b.newVendors).toEqual(exp.newVendors);
      if (exp.surgingVendors) expect(b.surgingVendors).toEqual(exp.surgingVendors);
      if (exp.duplicateSuspects) {
        expect(b.duplicateSuspects.map((d) => pick(d, ["vendor", "amount", "dates"]))).toEqual(exp.duplicateSuspects);
      }
    });
  }

  it("전월 데이터가 없으면 신규·급증 거래처는 null", () => {
    const novOnly = txns.filter((t) => t.date.startsWith("2026-11"));
    const b = computeBreakdown(novOnly, period, "마케팅팀/광고선전비");
    expect(b.newVendors).toBeNull();
    expect(b.surgingVendors).toBeNull();
  });
});

describe("시나리오 (normal)", () => {
  const base = computeMonthEndForecast(budgets, txns, asOf);
  for (const [name, exp] of Object.entries<any>(E.scenario)) {
    if (name.startsWith("_")) continue;
    it(name, () => {
      const r = computeScenario(base, exp.input);
      expect(pick(r, ["savings", "adjustedForecast", "adjustedBudget", "gap"])).toEqual(
        pick(exp, ["savings", "adjustedForecast", "adjustedBudget", "gap"]),
      );
    });
  }

  it("같은 입력은 항상 같은 결과", () => {
    const input = E.scenario.mixed.input;
    expect(computeScenario(base, input)).toEqual(computeScenario(base, input));
  });
});

describe("월 합계 실적 (monthly-totals)", () => {
  const M = loadExpected("monthly-totals");
  it("예산 대비 실적은 계산된다", () => {
    const monthly = loadMonthly("monthly-totals/actuals.csv");
    const v = computeVariance(budgets, actualsForPeriod(period, { monthly }), period);
    expect(v.total).toEqual(M.variance.total);
  });
});
