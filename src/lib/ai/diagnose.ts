// AI 진단: 계산 결과(확인된 데이터)만 근거로 원인 가설과 확인 질문을 만든다.
// AI는 금액을 계산하지 않는다. 출력의 숫자는 verifyNumbers로 검사하고, 실패하면 한 번 다시 생성한다.
import type { DiagnosisInput } from "./facts";
import { allowedFrom, findUnsupportedNumbers, type ExtractedNumber } from "./verifyNumbers";

export interface LlmOutput {
  lines: {
    lineKey: string;
    hypotheses: { text: string; evidence: string[] }[];
    questions: { transactionId: string; text: string }[];
  }[];
}

/** 질문의 답 선택지는 AI가 아니라 코드가 정한다. 답에 따라 예측이 다시 계산된다. */
export const ANSWER_OPTIONS = [
  { value: "one_off", label: "일회성" },
  { value: "recurring", label: "매달 반복" },
  { value: "pulled_forward", label: "다음 달 지출이 당겨진 것" },
  { value: "unknown", label: "모름" },
] as const;

export type LineDiagnosis =
  | { lineKey: string; status: "ok"; hypotheses: { text: string; evidence: string[] }[]; questions: { transactionId: string; text: string }[] }
  | { lineKey: string; status: "failed"; reason: string };

export interface DiagnosisResult {
  attempts: number;
  lines: LineDiagnosis[];
}

/** LLM 호출을 주입받아 테스트에서 가짜로 바꿀 수 있게 한다. feedback은 재시도 때 이전 오류 설명. */
export type LlmCall = (system: string, user: string) => Promise<LlmOutput>;

export const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["lines"],
  properties: {
    lines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["lineKey", "hypotheses", "questions"],
        properties: {
          lineKey: { type: "string" },
          hypotheses: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["text", "evidence"],
              properties: { text: { type: "string" }, evidence: { type: "array", items: { type: "string" } } },
            },
          },
          questions: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["transactionId", "text"],
              properties: { transactionId: { type: "string" }, text: { type: "string" } },
            },
          },
        },
      },
    },
  },
} as const;

export const SYSTEM_PROMPT = `당신은 중소기업 경영지원 담당자를 돕는 예산 분석 보조자입니다.
입력으로 '확인된 데이터' 목록(F1, F2 …)과 진단 대상 라인, 질문 가능한 거래 목록을 받습니다.

규칙:
1. 금액·비율·날짜는 확인된 데이터에 적힌 값을 그대로 옮겨 씁니다. 새로 계산하거나 반올림하거나 어림하지 않습니다. 금액은 "3,300,000원"처럼 원 단위로 씁니다.
2. 당신은 회사 내부 사정을 모릅니다. 원인을 단정하지 말고 "~일 수 있습니다", "~인지 확인이 필요합니다"처럼 가설로 씁니다.
3. 가설마다 근거가 된 확인된 데이터 ID를 evidence에 1개 이상 넣습니다.
4. 질문은 거래의 성격(일회성 / 매달 반복 / 다음 달 지출이 당겨진 것)에 따라 예측이 크게 달라지는 거래에 대해서만 만듭니다. transactionId는 질문 가능한 거래 목록의 id를 그대로 씁니다. 답 선택지는 화면이 정하므로 질문 문장만 씁니다.
5. 라인마다 가설은 최대 3개, 질문은 최대 2개입니다. 진단 대상 라인 각각에 대해 하나씩 결과를 냅니다.
6. 절감 방안이나 절감 금액을 제안하지 않습니다.`;

export function buildUserPrompt(input: DiagnosisInput): string {
  const facts = input.facts.map((f) => `${f.id}: ${f.text}`).join("\n");
  const targets = input.targets
    .map((t) => {
      const txns = t.transactions.map((x) => `  - id=${x.id} ${x.date} ${x.vendor ?? "거래처 없음"} ${x.amount.toLocaleString("en-US")}원${x.memo ? ` (${x.memo})` : ""}`).join("\n");
      return `- ${t.lineKey}\n${txns || "  (질문 가능한 거래 없음)"}`;
    })
    .join("\n");
  return `기준월 ${input.period}, 기준일 ${input.asOfDate}\n\n[확인된 데이터]\n${facts}\n\n[진단 대상 라인과 질문 가능한 거래]\n${targets}`;
}

export interface LineProblem {
  lineKey: string;
  unsupportedNumbers: ExtractedNumber[];
  unknownEvidence: string[];
  unknownTransactions: string[];
  missing?: boolean;
}

/** 출력 한 벌을 검사해 라인별 문제를 돌려준다. */
export function checkOutput(input: DiagnosisInput, out: LlmOutput): LineProblem[] {
  const factIds = new Set(input.facts.map((f) => f.id));
  const problems: LineProblem[] = [];
  for (const target of input.targets) {
    const line = out.lines.find((l) => l.lineKey === target.lineKey);
    if (!line) {
      problems.push({ lineKey: target.lineKey, unsupportedNumbers: [], unknownEvidence: [], unknownTransactions: [], missing: true });
      continue;
    }
    const allowed = allowedFrom(input.facts.filter((f) => f.lineKey === target.lineKey || f.lineKey === "*").map((f) => f.text));
    const texts = [...line.hypotheses.map((h) => h.text), ...line.questions.map((q) => q.text)];
    const p: LineProblem = {
      lineKey: target.lineKey,
      unsupportedNumbers: texts.flatMap((t) => findUnsupportedNumbers(t, allowed)),
      unknownEvidence: line.hypotheses.flatMap((h) => (h.evidence.length === 0 ? ["(없음)"] : h.evidence.filter((e) => !factIds.has(e)))),
      unknownTransactions: line.questions.map((q) => q.transactionId).filter((id) => !target.transactions.some((t) => t.id === id)),
    };
    if (p.unsupportedNumbers.length || p.unknownEvidence.length || p.unknownTransactions.length) problems.push(p);
  }
  return problems;
}

function describeProblems(problems: LineProblem[]): string {
  return problems
    .map((p) => {
      const parts: string[] = [];
      if (p.missing) parts.push("결과가 없음");
      if (p.unsupportedNumbers.length) parts.push(`확인된 데이터에 없는 숫자: ${p.unsupportedNumbers.map((n) => n.raw).join(", ")}`);
      if (p.unknownEvidence.length) parts.push(`잘못된 근거 ID: ${p.unknownEvidence.join(", ")}`);
      if (p.unknownTransactions.length) parts.push(`잘못된 거래 id: ${p.unknownTransactions.join(", ")}`);
      return `- ${p.lineKey}: ${parts.join(" / ")}`;
    })
    .join("\n");
}

/**
 * 진단을 만든다. 문제가 있으면 문제 설명을 붙여 한 번 다시 생성하고,
 * 그래도 문제가 남은 라인은 'failed'로 돌려준다(화면은 확인된 데이터만 보여 준다).
 */
export async function diagnose(input: DiagnosisInput, llm: LlmCall): Promise<DiagnosisResult> {
  if (input.targets.length === 0) return { attempts: 0, lines: [] };
  const user = buildUserPrompt(input);
  let out = await llm(SYSTEM_PROMPT, user);
  let problems = checkOutput(input, out);
  let attempts = 1;

  if (problems.length > 0) {
    attempts = 2;
    const retryUser = `${user}\n\n[이전 응답의 문제 — 고쳐서 전체를 다시 작성하세요]\n${describeProblems(problems)}`;
    out = await llm(SYSTEM_PROMPT, retryUser);
    problems = checkOutput(input, out);
  }

  const lines: LineDiagnosis[] = input.targets.map((t) => {
    const p = problems.find((x) => x.lineKey === t.lineKey);
    if (p) return { lineKey: t.lineKey, status: "failed", reason: describeProblems([p]) };
    const l = out.lines.find((x) => x.lineKey === t.lineKey)!;
    return { lineKey: t.lineKey, status: "ok", hypotheses: l.hypotheses, questions: l.questions };
  });
  return { attempts, lines };
}
