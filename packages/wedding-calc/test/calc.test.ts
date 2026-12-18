// 웨딩 견적 · 마진 계산 엔진 — 회귀 테스트. 실행: npm test (packages/wedding-calc)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/index';

const cfg = W.normalizeCalcSettings(W.DEFAULT_WEDDING_CALC);
const mk = (o: Partial<W.CalcInputs>): W.CalcInputs => ({ ...W.defaultInputs(cfg, o), ...o });
/** 슬롯 표준 할인율을 적용한 입력 */
const withPreset = (o: Partial<W.CalcInputs>) => {
  const inp = mk(o);
  const p = W.findPreset(inp, cfg);
  inp.mealDiscount = p?.discount ?? 0;
  return { inp, preset: p, r: W.computeMargin(inp, cfg) };
};

test('예식일 → 구간', () => {
  assert.equal(W.periodFor('2026-08-31'), '~26.8');
  assert.equal(W.periodFor('2027-03-31'), '~27.3');
  assert.equal(W.periodFor('2027-04-01'), '~28.8');
});

test('예식 월 · 고객유형 → 시즌', () => {
  assert.equal(W.seasonFor('2027-07-10', '일반'), '비수기');
  assert.equal(W.seasonFor('2027-05-15', '가톨릭 동문'), '임직원');
  assert.equal(W.seasonFor('2027-05-15', '일반'), '워크인');
});

test('정가 인상 전후 — 정가와 할인 선택지', () => {
  const before = withPreset({ wdate: '2027-03-27', time: '토 점심', guests: 250, ctype: 0 });
  assert.equal(before.r.listMeal, 100000);
  assert.deepEqual(W.mealDiscountOptions('2027-03-27'), [5, 8, 10]);
  const after = withPreset({ wdate: '2027-04-03', time: '토 점심', guests: 250, ctype: 0 });
  assert.equal(after.r.listMeal, 120000);
  assert.equal(after.preset?.discount, 14);
  assert.equal(after.r.effMeal, 103200);
  assert.equal(after.r.mealRev, 25800000);
  assert.deepEqual(W.mealDiscountOptions('2027-04-03'), [14, 17, 19, 21]);
});

test('같은 슬롯에 보증인원별 줄이 여럿이면 가까운 줄', () => {
  const g200 = withPreset({ wdate: '2027-04-03', time: '토 저녁', guests: 200, ctype: 0 });
  assert.equal(g200.preset?.guests, 200);
  const g230 = withPreset({ wdate: '2027-04-03', time: '토 저녁', guests: 230, ctype: 0 });
  assert.notEqual(g230.preset?.guests, 200);
  const g225 = withPreset({ wdate: '2027-04-03', time: '토 저녁', guests: 225, ctype: 0 });
  assert.equal(g225.preset?.guests, 200); // 거리가 같으면 적은 인원 줄
});

test('인상 결정 전 등록 고객은 인상 구간 예식도 옛 기준', () => {
  const since = '2026-10-01T03:00:00Z';
  assert.equal(W.isLegacyBasis('2027-05-15', since), true);
  assert.equal(W.isLegacyBasis('2027-09-04', since), false); // 원래 시행일 이후는 대상 아님
  assert.equal(W.isLegacyBasis('2027-05-15', '2026-12-09T16:00:00Z'), false); // 한국 시각 12/10
  assert.equal(W.isLegacyBasis('2027-05-15', undefined), false);
  const legacy = withPreset({ wdate: '2027-05-15', time: '토 점심', guests: 250, ctype: 0, customerSince: since });
  assert.equal(legacy.r.listMeal, 100000);
  assert.equal(legacy.preset?.period, '~27.3');
  assert.deepEqual(W.mealDiscountOptions('2027-05-15', since), [5, 8, 10]);
});

test('승인 등급 — 기준 마진율 · 팀장선 · 하한선', () => {
  const t = (sheet: number, rate: number, time: string) => W.gradeFor(sheet, rate, time, cfg).color;
  assert.equal(t(0.50, 50, '토 점심'), 'green');
  assert.equal(t(0.49, 50, '토 점심'), 'orange'); // 토 점심 팀장선 50
  assert.equal(t(0.45, 46, '토 저녁'), 'yellow'); // 그 밖 팀장선 44
  assert.equal(t(0.40, 46, '토 저녁'), 'orange');
  assert.equal(t(0.37, 46, '토 저녁'), 'red');    // 하한선 38
});

test('계산 결과 고정값(회귀)', () => {
  const a = withPreset({ wdate: '2027-04-03', time: '토 저녁', guests: 200, ctype: 0 });
  assert.equal(a.r.A, 37940000);
  assert.equal(+a.r.now.sheet.toFixed(4), 0.4514);
  assert.equal(a.r.tierInfo.t, '팀장 승인');
  const b = withPreset({ wdate: '2027-07-10', time: '일 점심', guests: 250, ctype: 0 });
  assert.equal(b.preset?.season, '비수기');
  assert.equal(b.preset?.discount, 21);
  assert.equal(b.r.A, 41000000);
});
