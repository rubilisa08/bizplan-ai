// 서버에서만 쓴다. 키를 브라우저 코드로 보내지 않는다.
import { OUTPUT_SCHEMA, type LlmCall, type LlmOutput } from "./diagnose";

export class LlmError extends Error {
  constructor(
    message: string,
    readonly kind: "missing_config" | "http" | "invalid_output",
    readonly status?: number,
  ) {
    super(message);
  }
}

export function openAiCall(opts: { apiKey?: string; model?: string } = {}): LlmCall {
  const apiKey = opts.apiKey ?? process.env.OPENAI_API_KEY;
  const model = opts.model ?? process.env.OPENAI_MODEL;
  if (!apiKey) throw new LlmError("OPENAI_API_KEY가 설정되지 않았습니다.", "missing_config");
  if (!model) throw new LlmError("OPENAI_MODEL이 설정되지 않았습니다.", "missing_config");

  return async (system, user) => {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_schema", json_schema: { name: "diagnosis", strict: true, schema: OUTPUT_SCHEMA } },
      }),
    });
    if (!res.ok) {
      // 응답 본문에는 키가 없지만, 길이를 제한해 로그가 커지지 않게 한다.
      const body = (await res.text()).slice(0, 500);
      throw new LlmError(`OpenAI 요청 실패 (${res.status}): ${body}`, "http", res.status);
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new LlmError("OpenAI 응답에 내용이 없습니다.", "invalid_output");
    try {
      return JSON.parse(content) as LlmOutput;
    } catch {
      throw new LlmError("OpenAI 응답이 JSON이 아닙니다.", "invalid_output");
    }
  };
}
