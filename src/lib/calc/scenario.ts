import { MonthEndForecast } from "./forecast";
import { roundHalfUp, sum } from "./util";

export interface ScenarioInput {
  /** rate는 % 단위(10 = 10%). 사용자가 넣은 값만 쓴다. */
  reductions: { line: string; rate: number }[];
  extraBudget: number;
  /** 예정 지출 이연·취소 금액 */
  deferral: number;
}

export interface ScenarioResult {
  baseForecast: number;
  savings: number;
  savingsByLine: Record<string, number>;
  adjustedForecast: number;
  adjustedBudget: number;
  /** 조정 예상 − 조정 예산. 양수면 여전히 초과 */
  gap: number;
}

/** 절감률은 남은 기간 예상 지출(월말 예측 − 현재까지 실적)에만 적용한다. 이미 쓴 돈은 줄지 않는다. */
export function computeScenario(base: MonthEndForecast, input: ScenarioInput): ScenarioResult {
  const savingsByLine: Record<string, number> = {};
  for (const r of input.reductions) {
    const l = base.lines[r.line];
    if (!l) throw new Error(`알 수 없는 라인: ${r.line}`);
    if (r.rate < 0 || r.rate > 100) throw new Error(`절감률은 0~100 사이여야 합니다: ${r.rate}`);
    const remaining = Math.max(0, l.forecast - l.actualToDate);
    savingsByLine[r.line] = (savingsByLine[r.line] ?? 0) + roundHalfUp((remaining * r.rate) / 100);
  }
  const savings = sum(Object.values(savingsByLine), (x) => x);
  const adjustedForecast = base.total.forecast - savings - input.deferral;
  const adjustedBudget = base.total.budget + input.extraBudget;
  return {
    baseForecast: base.total.forecast,
    savings,
    savingsByLine,
    adjustedForecast,
    adjustedBudget,
    gap: adjustedForecast - adjustedBudget,
  };
}
