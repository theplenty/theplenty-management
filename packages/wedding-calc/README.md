# @plenty/wedding-calc — 웨딩 견적 · 마진 계산 엔진

예식 조건을 넣으면 예상 매출 · 원가 · 마진율과 승인 등급을 돌려주는 **순수 계산 모듈**이다.
화면, 서버, 데이터 저장소, 외부 라이브러리에 의존하지 않는다(불러오는 파일 0개).

## 하는 일

| 기능 | 함수 |
|---|---|
| 예식일 → 정가 구간 · 가격표 | `periodFor` · `priceFor` · `pricingDate` |
| 예식 월 · 고객유형 → 시즌 | `seasonFor` |
| 슬롯(구간 · 시즌 · 요일 · 타임 · 보증인원) → 표준값 | `findPreset` |
| 할인율 선택지 | `mealDiscountOptions` |
| 매출 · 원가 · 마진 계산 | `computeMargin` |
| 승인 등급 판정(자율 / 팀장 / 대표 · CFO / 원칙 거절) | `gradeFor` |
| 정가 변경 전 등록 고객 예외 | `isLegacyBasis` |
| 견적 요약 글 | `summaryText` |

## 입력과 출력

- 입력 `CalcInputs` — 예식일 · 타임 · 보증인원 · 고객유형 · 코스 · 할인율 · 플라워 · 옵션.
- 기준값 `WeddingCalcSettings` — 가격 구간 · 원가 · 표준값 · 등급 기준. 호출하는 쪽이 넣어 준다.
- 출력 `MarginResult` — 매출 항목, 혜택 합계, 원가 시나리오(현재 · 인상 반영), 마진율, 등급.

```ts
import { DEFAULT_WEDDING_CALC, normalizeCalcSettings, defaultInputs, findPreset, computeMargin } from '@plenty/wedding-calc';

const cfg = normalizeCalcSettings(DEFAULT_WEDDING_CALC);
const inp = defaultInputs(cfg, { wdate: '2027-04-03', time: '토 저녁', guests: 200 });
inp.mealDiscount = findPreset(inp, cfg)?.discount ?? 0;
const r = computeMargin(inp, cfg);   // r.now.sheet = 마진율, r.tierInfo = 승인 등급
```

## 테스트

```
npm test
```

`tsx` 가 필요하다(저장소의 `server/node_modules` 것을 쓴다).

## 쓰는 곳

운영관리 화면은 `client/src/lib/weddingCalc.ts` 를 거쳐 이 패키지를 불러 쓴다.
기준값을 저장 · 수정하는 일과 견적 발행은 이 패키지 밖(서버)에 있다.
