// 테스트 전용: fixtures/의 단순 CSV(따옴표 없음)를 읽는다. 실제 업로드 파서가 아니다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BudgetRow, MonthlyActual, Transaction } from "../src/lib/calc";

const root = join(__dirname, "..", "fixtures");

function rows(path: string): string[][] {
  return readFileSync(join(root, path), "utf8")
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.split(","));
}

export function loadExpected<T = any>(dir: string): T {
  return JSON.parse(readFileSync(join(root, dir, "expected.json"), "utf8"));
}

export function loadBudgets(path = "normal/budget.csv"): BudgetRow[] {
  return rows(path).map(([period, department, category, amount, type]) => ({
    period,
    department,
    category,
    amount: Number(amount),
    costType: type === "고정" ? "fixed" : type === "변동" ? "variable" : undefined,
  }));
}

export function loadTransactions(path = "normal/actuals.csv"): Transaction[] {
  return rows(path).map(([date, department, category, amount, vendor, memo], i) => ({
    id: `row-${i + 2}`,
    date,
    department,
    category,
    amount: Number(amount),
    vendor,
    memo,
  }));
}

export function loadMonthly(path: string): MonthlyActual[] {
  return rows(path).map(([period, department, category, amount]) => ({ period, department, category, amount: Number(amount) }));
}

export function findTxn(txns: Transaction[], date: string, vendor: string): Transaction {
  const t = txns.find((x) => x.date === date && x.vendor === vendor);
  if (!t) throw new Error(`fixture에 거래 없음: ${date} ${vendor}`);
  return t;
}
