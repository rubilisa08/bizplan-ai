// PRD 구현 순서 1단계: 샘플 데이터의 계산 결과를 실제 LLM에 넣어 진단 품질과 수치 근거 검사를 확인한다.
// 실행: npm run ai:experiment -- --runs 3
// 필요: .env.local에 OPENAI_API_KEY, OPENAI_MODEL
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { actualsForPeriod, computeBreakdown, computeMonthEndForecast, computeVariance } from "../src/lib/calc";
import { buildDiagnosisInput } from "../src/lib/ai/facts";
import { buildUserPrompt, checkOutput, diagnose, type LlmOutput } from "../src/lib/ai/diagnose";
import { LlmError, openAiCall } from "../src/lib/ai/openai";
import { loadBudgets, loadTransactions } from "../tests/fixtures";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const runsArg = process.argv.indexOf("--runs");
const runs = runsArg > 0 ? Number(process.argv[runsArg + 1]) : 1;

async function main() {
  let llm;
  try {
    llm = openAiCall();
  } catch (e) {
    if (e instanceof LlmError && e.kind === "missing_config") {
      console.error(`실행할 수 없습니다: ${e.message}\n.env.example을 .env.local로 복사하고 값을 채우세요.`);
      process.exit(1);
    }
    throw e;
  }

  const budgets = loadBudgets();
  const txns = loadTransactions();
  const period = "2026-11";
  const variance = computeVariance(budgets, actualsForPeriod(period, { transactions: txns }), period);
  const me = computeMonthEndForecast(budgets, txns, "2026-11-20");
  const breakdowns = Object.fromEntries(Object.keys(me.lines).map((k) => [k, computeBreakdown(txns, period, k)]));
  const input = buildDiagnosisInput(variance, me, breakdowns);

  console.log("=== 입력 ===");
  console.log(buildUserPrompt(input));

  const report = [];
  let firstTryWithUnsupported = 0;
  let failedLines = 0;

  for (let i = 1; i <= runs; i++) {
    const raw: LlmOutput[] = [];
    const result = await diagnose(input, async (s, u) => {
      const out = await llm(s, u);
      raw.push(out);
      return out;
    });
    const firstProblems = checkOutput(input, raw[0]);
    const unsupported = firstProblems.flatMap((p) => p.unsupportedNumbers.map((n) => n.raw));
    if (unsupported.length) firstTryWithUnsupported++;
    failedLines += result.lines.filter((l) => l.status === "failed").length;

    console.log(`\n=== 실행 ${i}/${runs}: 시도 ${result.attempts}회, 첫 응답의 근거 없는 숫자 ${unsupported.length}개 ${unsupported.join(", ")} ===`);
    for (const l of result.lines) {
      if (l.status === "failed") {
        console.log(`[실패] ${l.lineKey}\n${l.reason}`);
        continue;
      }
      console.log(`[${l.lineKey}]`);
      for (const h of l.hypotheses) console.log(`  가설: ${h.text}  (근거 ${h.evidence.join(", ")})`);
      for (const q of l.questions) console.log(`  질문(${q.transactionId}): ${q.text}`);
    }
    report.push({ run: i, attempts: result.attempts, firstTryUnsupported: unsupported, raw, result });
  }

  console.log(`\n=== 요약: ${runs}회 중 첫 응답에 근거 없는 숫자가 있던 실행 ${firstTryWithUnsupported}회, 재시도 후에도 실패한 라인 ${failedLines}개 ===`);

  mkdirSync("experiments/results", { recursive: true });
  const file = join("experiments/results", `${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ model: process.env.OPENAI_MODEL, input, report }, null, 2));
  console.log(`결과 저장: ${file}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
