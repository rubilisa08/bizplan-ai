# BizPlan AI

예산 파일과 실적 거래 내역을 올리면, 코드가 예산 대비 실적·월말/연간 예측·초과 원인 거래를 계산하고, AI가 그 계산 결과만 근거로 원인 가설과 확인 질문을 제시하는 예산 분석 서비스입니다. 모든 금액은 코드가 계산하고, AI 출력의 숫자는 계산 결과에 실제로 있는지 자동으로 검사합니다.

- 제품 요구사항: [PRD.md](PRD.md)
- 완성 확인 목록: [ACCEPTANCE.md](ACCEPTANCE.md)
- 결정 기록: [DECISIONS.md](DECISIONS.md)

## 현재 상태 (2026-12-18)

PRD 구현 순서 1단계 진행 중입니다. 화면, 로그인, 배포는 아직 없습니다.

| 부분 | 상태 |
|---|---|
| 검증용 데이터셋과 손계산 정답 (`fixtures/`) | 완료 |
| 계산 코드: 예산 대비 실적, 차이 분해, 월말·연간 예측, 시나리오 (`src/lib/calc`) | 완료, 정답과 일치(자동 테스트) |
| AI 진단: 입력 구성, 수치 근거 검사, 재시도·실패 처리 (`src/lib/ai`) | 완료, 가짜 LLM으로 테스트 |
| 실제 OpenAI 호출 | **미확인**: API 키 설정 후 실험 필요 |
| 파일 업로드·파싱, 화면, 로그인, 배포 | 시작 전 |

## 실행

```bash
npm install
npm test                 # 계산·AI 검사 테스트
npm run ai:experiment -- --runs 3   # 실제 OpenAI로 진단 실험 (.env.local 필요)
npm run dev              # Next.js 개발 서버 (현재는 기본 화면)
```

`.env.example`을 `.env.local`로 복사해 `OPENAI_API_KEY`, `OPENAI_MODEL`을 채웁니다. `.env.local`은 git에 올라가지 않습니다.

## 알려진 한계

- 수치 근거 검사는 날짜·일수·건수 같은 작은 수의 종류를 구분하지 않습니다. 예를 들어 '14건'은 확인된 데이터에 14일이 있으면 통과합니다.
- 업로드 파서가 아직 없어 `subtotal/`, `thousand-won/` 데이터셋은 정답만 있고 테스트는 없습니다.
