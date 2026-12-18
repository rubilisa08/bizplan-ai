import { Transaction, lineKey } from "./types";
import { addMonths, dayDiff, percent, periodOf, sum } from "./util";

export interface Breakdown {
  topTransactions: { id: string; date: string; vendor?: string; memo?: string; amount: number; share: number | null }[];
  /** 전월 데이터가 전혀 없으면 null */
  newVendors: { vendor: string; amount: number }[] | null;
  surgingVendors: { vendor: string; current: number; previous: number; increaseRate: number }[] | null;
  duplicateSuspects: { vendor: string; amount: number; dates: string[]; ids: string[] }[];
}

const TOP_N = 5;
const SURGE_RATIO = 1.5;
const DUPLICATE_WINDOW_DAYS = 3;

function vendorTotals(txns: Transaction[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of txns) if (t.vendor) m.set(t.vendor, (m.get(t.vendor) ?? 0) + t.amount);
  return m;
}

/** 한 라인(부서/비용항목)의 이번 달 차이를 만든 거래를 찾는다. */
export function computeBreakdown(transactions: Transaction[], period: string, key: string): Breakdown {
  const prevPeriod = addMonths(period, -1);
  const inLine = (t: Transaction) => lineKey(t.department, t.category) === key;
  const current = transactions.filter((t) => periodOf(t.date) === period && inLine(t));
  const hasPrevData = transactions.some((t) => periodOf(t.date) === prevPeriod);
  const previous = transactions.filter((t) => periodOf(t.date) === prevPeriod && inLine(t));
  const lineTotal = sum(current, (t) => t.amount);

  const topTransactions = [...current]
    .sort((a, b) => b.amount - a.amount || a.date.localeCompare(b.date))
    .slice(0, TOP_N)
    .map((t) => ({ id: t.id, date: t.date, vendor: t.vendor, memo: t.memo, amount: t.amount, share: percent(t.amount, lineTotal) }));

  const cur = vendorTotals(current);
  const prev = vendorTotals(previous);

  const newVendors = hasPrevData
    ? [...cur].filter(([v]) => !prev.has(v)).map(([vendor, amount]) => ({ vendor, amount }))
    : null;

  const surgingVendors = hasPrevData
    ? [...cur]
        .filter(([v, amt]) => (prev.get(v) ?? 0) > 0 && amt >= prev.get(v)! * SURGE_RATIO)
        .map(([vendor, amt]) => ({
          vendor,
          current: amt,
          previous: prev.get(vendor)!,
          increaseRate: percent(amt - prev.get(vendor)!, prev.get(vendor)!)!,
        }))
    : null;

  const duplicateSuspects: Breakdown["duplicateSuspects"] = [];
  const sorted = [...current].filter((t) => t.vendor).sort((a, b) => a.date.localeCompare(b.date));
  const used = new Set<string>();
  for (let i = 0; i < sorted.length; i++) {
    if (used.has(sorted[i].id)) continue;
    const group = [sorted[i]];
    for (let j = i + 1; j < sorted.length; j++) {
      const t = sorted[j];
      if (t.vendor === sorted[i].vendor && t.amount === sorted[i].amount && dayDiff(t.date, group[group.length - 1].date) <= DUPLICATE_WINDOW_DAYS) {
        group.push(t);
      }
    }
    if (group.length > 1) {
      group.forEach((t) => used.add(t.id));
      duplicateSuspects.push({ vendor: group[0].vendor!, amount: group[0].amount, dates: group.map((t) => t.date), ids: group.map((t) => t.id) });
    }
  }

  return { topTransactions, newVendors, surgingVendors, duplicateSuspects };
}
