// 모든 금액은 원 단위 정수다. 단위 변환은 파싱 단계에서 한 번만 한다.

export type CostType = "fixed" | "variable";

export interface BudgetRow {
  period: string; // "2026-11"
  department: string;
  category: string;
  amount: number;
  costType?: CostType;
}

export interface Transaction {
  id: string;
  date: string; // "2026-11-14"
  department: string;
  category: string;
  amount: number;
  vendor?: string;
  memo?: string;
}

/** 거래일 없이 월 합계만 있는 실적 */
export interface MonthlyActual {
  period: string;
  department: string;
  category: string;
  amount: number;
}

/** AI 질문에 대한 사용자 답변. 'unknown'은 계산에 영향을 주지 않는다. */
export type TransactionNature = "one_off" | "recurring" | "pulled_forward" | "unknown";
export type Answers = Record<string, TransactionNature>; // key: Transaction.id

export interface Amounts {
  budget: number;
  actual: number;
  diff: number;
  /** 집행률(%). 예산이 0이면 null */
  rate: number | null;
}

export const lineKey = (department: string, category: string) => `${department}/${category}`;
