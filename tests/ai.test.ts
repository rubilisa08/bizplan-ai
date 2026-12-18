// API 키 없이 돌아가는 AI 진단 테스트. LLM은 가짜 함수로 바꾼다.
import { describe, expect, it } from "vitest";
import { actualsForPeriod, computeBreakdown, computeMonthEndForecast, computeVariance } from "../src/lib/calc";
import { buildDiagnosisInput } from "../src/lib/ai/facts";
import { diagnose, type LlmOutput } from "../src/lib/ai/diagnose";
import { allowedFrom, extractNumbers, findUnsupportedNumbers } from "../src/lib/ai/verifyNumbers";
import { findTxn, loadBudgets, loadTransactions } from "./fixtures";

describe("숫자 추출", () => {
  it("원·만·억 단위와 쉼표를 원 단위로 바꾼다", () => {
    expect(extractNumbers("3,300,000원").map((n) => n.value)).toEqual([3300000]);
    expect(extractNumbers("330만 원").map((n) => n.value)).toEqual([3300000]);
    expect(extractNumbers("1,200만원").map((n) => n.value)).toEqual([12000000]);
    expect(extractNumbers("1.2억 원").map((n) => n.value)).toEqual([120000000]);
  });
  it("비율과 작은 수를 구분한다", () => {
    expect(extractNumbers("41.3% 증가")).toMatchObject([{ value: 41.3, kind: "percent" }]);
    expect(extractNumbers("11월 14일")).toMatchObject([{ value: 11, kind: "small" }, { value: 14, kind: "small" }]);
  });
});

describe("수치 근거 검사", () => {
  const allowed = allowedFrom(["예산 10,000,000원, 실적 8,000,000원, 집행률 80.0%", "2026-11-14 한빛기획 3,300,000원 (41.3%)"]);

  it("확인된 숫자는 표기가 달라도 통과", () => {
    expect(findUnsupportedNumbers("11월 14일 한빛기획 330만 원 지출이 실적의 41.3%를 차지합니다", allowed)).toEqual([]);
  });
  it("어림한 금액은 실패", () => {
    expect(findUnsupportedNumbers("약 300만 원", allowed).map((n) => n.raw)).toEqual(["300만 원"]);
  });
  it("새로 계산한 금액은 실패", () => {
    // 10,000,000 − 8,000,000 = 2,000,000은 입력에 없다
    expect(findUnsupportedNumbers("예산이 2,000,000원 남았습니다", allowed).map((n) => n.value)).toEqual([2000000]);
  });
  it("없는 비율은 실패", () => {
    expect(findUnsupportedNumbers("42% 비중", allowed)).toHaveLength(1);
  });
});

describe("진단 입력 (normal)", () => {
  const budgets = loadBudgets();
  const txns = loadTransactions();
  const variance = computeVariance(budgets, actualsForPeriod("2026-11", { transactions: txns }), "2026-11");
  const me = computeMonthEndForecast(budgets, txns, "2026-11-20");
  const breakdowns = Object.fromEntries(Object.keys(me.lines).map((k) => [k, computeBreakdown(txns, "2026-11", k)]));
  const input = buildDiagnosisInput(variance, me, breakdowns);
  const hanbit = findTxn(txns, "2026-11-14", "한빛기획").id;

  it("월말 초과가 예상되거나 이미 초과한 라인만 대상이다", () => {
    expect(input.targets.map((t) => t.lineKey).sort()).toEqual(["개발팀/소프트웨어 구독료", "개발팀/외주용역비", "마케팅팀/광고선전비"].sort());
  });

  const good: LlmOutput = {
    lines: [
      {
        lineKey: "마케팅팀/광고선전비",
        hypotheses: [{ text: "11월 14일 한빛기획 3,300,000원(41.3%)이 연말 캠페인용 일회성 지출일 수 있습니다.", evidence: ["F4"] }],
        questions: [{ transactionId: hanbit, text: "한빛기획 3,300,000원 지출은 어떤 성격인가요?" }],
      },
      { lineKey: "개발팀/외주용역비", hypotheses: [{ text: "데브파트너스 1,500,000원이 두 번 기록되어 중복일 수 있습니다.", evidence: ["F2"] }], questions: [] },
      { lineKey: "개발팀/소프트웨어 구독료", hypotheses: [{ text: "예산에 없던 구독료입니다.", evidence: ["F2"] }], questions: [] },
    ],
  };
  const bad: LlmOutput = structuredClone(good);
  bad.lines[0].hypotheses[0].text = "이대로면 약 1,250만 원을 쓰게 됩니다.";

  it("문제가 없으면 한 번에 끝난다", async () => {
    const r = await diagnose(input, async () => good);
    expect(r.attempts).toBe(1);
    expect(r.lines.every((l) => l.status === "ok")).toBe(true);
  });

  it("입력에 없는 숫자가 있으면 문제를 알려 주며 한 번 다시 생성한다", async () => {
    const prompts: string[] = [];
    const r = await diagnose(input, async (_s, u) => {
      prompts.push(u);
      return prompts.length === 1 ? bad : good;
    });
    expect(r.attempts).toBe(2);
    expect(prompts[1]).toContain("1,250만 원");
    expect(r.lines.every((l) => l.status === "ok")).toBe(true);
  });

  it("두 번 모두 실패한 라인만 failed, 나머지는 유지", async () => {
    const r = await diagnose(input, async () => bad);
    expect(r.attempts).toBe(2);
    expect(r.lines.find((l) => l.lineKey === "마케팅팀/광고선전비")?.status).toBe("failed");
    expect(r.lines.find((l) => l.lineKey === "개발팀/외주용역비")?.status).toBe("ok");
  });

  it("없는 거래 id로 질문하면 실패로 본다", async () => {
    const wrong: LlmOutput = structuredClone(good);
    wrong.lines[0].questions[0].transactionId = "row-999";
    const r = await diagnose(input, async () => wrong);
    expect(r.lines.find((l) => l.lineKey === "마케팅팀/광고선전비")?.status).toBe("failed");
  });
});
