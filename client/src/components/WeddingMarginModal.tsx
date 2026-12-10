// 웨딩 예식후보별 마진계산기 + 견적서 모달.
// 참조 HTML(PLENTY_웨딩_견적빌더_마진계산기.html)을 React/TS로 포팅.
// 기준값(CFG)은 서버 settings에서 로드, admin만 편집. 일반 직원은 계산기 뷰어.

import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import {
  type WeddingCalcSettings, type CalcInputs, type CourseKey, type FlowerGrade,
  DEFAULT_WEDDING_CALC, defaultInputs, computeMargin, won, pctText, TIER_HEX,
  flowerName, TIME_OPTIONS, summaryText, findPreset, seasonFor, periodFor,
  mealDiscountOptions, normalizeCalcSettings, isLegacyBasis,
} from '../lib/weddingCalc';
import { buildQuoteHtml, QUOTE_CSS, openQuotePrint } from '../lib/weddingQuote';
import { fmtDateW, fmtDateTimeW } from '../lib/dateFmt';
import type { WeddingEventInquiry } from '../types';

interface Props {
  inquiry: WeddingEventInquiry;
  idx: number;
  groom: string;
  bride: string;
  source?: string;           // 고객 유입경로 — 고객유형 자동 매핑용
  customerSince?: string;    // 고객 등록일 — 12/10 이전 고객은 27.04~08 예식도 100,000원 기준
  canEditSettings: boolean;  // admin: 기준값 편집
  canSave: boolean;          // 웨딩 write 권한: 예식후보에 저장. false면 뷰어.
  onClose: () => void;
  onSaved: (updated: WeddingEventInquiry) => void;
}

// 예식후보의 '예식날짜 및 시간'(YYYY-MM-DDTHH:mm) → 계산기 타임 라벨
// 일요일은 '일 점심' 고정, 토요일은 16시 기준 점심/저녁. 평일이면 null(기본값 유지).
function timeFromDatetime(dt?: string | null): string | null {
  if (!dt) return null;
  const d = new Date(dt);
  if (isNaN(d.getTime())) return null;
  const day = d.getDay();
  if (day === 0) return '일 점심';
  if (day === 6) return d.getHours() >= 16 ? '토 저녁' : '토 점심';
  return null;
}

// 고객 '유입경로' → 고객유형(ctypes) 인덱스 매핑. 못 찾으면 null(기본값 유지).
function ctypeFromSource(cfg: WeddingCalcSettings, source?: string): number | null {
  if (!source) return null;
  const find = (kws: string[]) => cfg.ctypes.findIndex((c) => kws.some((k) => c.name.includes(k)));
  let idx = -1;
  if (source.includes('가톨릭')) idx = find(['가톨릭']);
  else if (source.includes('성모') || source.includes('병원')) idx = find(['성모', '병원', '임직원']);
  else if (source.includes('컨설팅') || source.includes('워크인')) idx = find(['워크인', '컨설팅']);
  else idx = find(['일반']);
  return idx >= 0 ? idx : null;
}

type Tab = 'builder' | 'quote' | 'history' | 'admin';

// 견적 버전 (B2) — 서버 quote_versions.
// 예전에는 계산기 입력을 예식후보에 덮어써서 마지막 견적만 남았다. 이제는 낼 때마다 쌓인다.
interface QuoteVersionRow {
  id: string;
  version: number;
  created_at: string;
  created_by_name: string;
  wedding_date: string | null;
  guests: number;
  course: string;
  customer_type: string;
  meal_discount_rate: number;
  total_amount: number;
  summary_text: string;
  inputs_json: string;
  note: string;
  total_benefit?: number;
  // 고객 발행 — version(저장 횟수)과 별개. null 이면 계산 저장본
  issue_no?: number | null;
  issued_at?: string | null;
  issued_by_name?: string;
  issue_reason?: string;
}

/** 2차 이상 발행 사유 — 버튼으로 고르게 해서 입력 마찰을 줄인다. 직접 입력도 된다 */
const ISSUE_REASONS = ['고객 추가 할인 요청', '타 홀 경쟁 견적 제시', '인원·날짜 조건 변경', '계약 확정 조건으로 수용'];
/** 승인 필요 등급(팀장 승인 · 대표/CFO 승인 · floor 미달) 발행 — 누가 승인했는지 남긴다 (2026-12-09 대표님) */
const APPROVAL_REASONS = ['팀장 승인', '대표 승인', '잔여타임(빈 슬롯) 판매', '계약 확정 조건으로 수용'];

/**
 * 두 발행본의 입력을 비교해 "무엇을 더 깎았는지"를 사람 말로 뽑는다.
 * 직원이 사유만 적으면 되고, 실제로 바뀐 조건은 여기서 자동으로 나온다 — inputs_json 이 남아 있어서 가능하다.
 */
function diffInputs(prevJson: string, curJson: string, cfg: WeddingCalcSettings): string[] {
  let a: Partial<CalcInputs>;
  let b: Partial<CalcInputs>;
  try {
    a = JSON.parse(prevJson) as Partial<CalcInputs>;
    b = JSON.parse(curJson) as Partial<CalcInputs>;
  } catch {
    return [];
  }
  const out: string[] = [];
  if ((a.mealDiscount ?? 0) !== (b.mealDiscount ?? 0)) out.push(`식대 할인 ${a.mealDiscount ?? 0}% → ${b.mealDiscount ?? 0}%`);
  if (a.course !== b.course) out.push(`코스 ${a.course} → ${b.course}`);
  if ((a.guests ?? 0) !== (b.guests ?? 0)) out.push(`보증인원 ${a.guests}명 → ${b.guests}명`);
  if (a.flowerBill !== b.flowerBill) out.push(`꽃 청구 ${flowerName(a.flowerBill as FlowerGrade)} → ${flowerName(b.flowerBill as FlowerGrade)}`);
  if (a.flowerGive !== b.flowerGive) out.push(`꽃 제공 ${flowerName(a.flowerGive as FlowerGrade)} → ${flowerName(b.flowerGive as FlowerGrade)}`);
  if (!!a.flowerUp !== !!b.flowerUp) out.push(b.flowerUp ? '꽃 업그레이드 추가' : '꽃 업그레이드 제외');
  if (!!a.noodle !== !!b.noodle) out.push(b.noodle ? '웨딩국수 추가' : '웨딩국수 제외');
  const ra = a.rentSpecial ?? null;
  const rb = b.rentSpecial ?? null;
  if (ra !== rb) out.push(`대관 특별가 ${won(ra ?? cfg.rentSpecial)} → ${won(rb ?? cfg.rentSpecial)}`);
  cfg.optItems.forEach((it, i) => {
    const ao = !!a.opt?.[i], bo = !!b.opt?.[i], as = !!a.optSvc?.[i], bs = !!b.optSvc?.[i];
    if (ao !== bo) out.push(`${it.n} ${bo ? '추가' : '제외'}`);
    else if (bo && as !== bs) out.push(`${it.n} ${bs ? '청구 → SVC' : 'SVC → 청구'}`);
  });
  cfg.otherItems.forEach((it, i) => {
    const ao = !!a.otherOn?.[i], bo = !!b.otherOn?.[i], as = !!a.otherSvc?.[i], bs = !!b.otherSvc?.[i];
    if (ao !== bo) out.push(`${it.n} ${bo ? '추가' : '제외'}`);
    else if (bo && as !== bs) out.push(`${it.n} ${bs ? '청구 → SVC' : 'SVC → 청구'}`);
    else if (bo && it.qtyMode && (a.otherQty?.[i] ?? 0) !== (b.otherQty?.[i] ?? 0)) out.push(`${it.n} 수량 ${a.otherQty?.[i] ?? 0} → ${b.otherQty?.[i] ?? 0}`);
  });
  return out;
}

// 쉼표 숫자 입력 (Admin용)
function NumInput({ value, onChange, w }: { value: number; onChange: (v: number) => void; w?: string }) {
  const [txt, setTxt] = useState(value.toLocaleString('ko-KR'));
  useEffect(() => { setTxt(value.toLocaleString('ko-KR')); }, [value]);
  return (
    <input
      type="text" inputMode="numeric" value={txt}
      style={{ width: w }}
      className="border border-gray-300 rounded px-1.5 py-1 text-xs text-right tabular-nums"
      onChange={(e) => setTxt(e.target.value)}
      onBlur={() => { const n = parseFloat(txt.replace(/[^0-9.\-]/g, '')) || 0; onChange(n); }}
    />
  );
}

export default function WeddingMarginModal({ inquiry, idx, groom, bride, source, customerSince, canEditSettings, canSave, onClose, onSaved }: Props) {
  const [cfg, setCfg] = useState<WeddingCalcSettings | null>(null);
  const [inputs, setInputs] = useState<CalcInputs | null>(null);
  const [tab, setTab] = useState<Tab>('builder');
  const [saving, setSaving] = useState(false);
  const [cfgMsg, setCfgMsg] = useState('');
  const [history, setHistory] = useState<QuoteVersionRow[]>([]);

  // 이 예식후보에 지금까지 낸 견적들
  async function loadHistory() {
    try {
      const r = await api.get<{ quotes: QuoteVersionRow[] }>(`/api/quotes?inquiry_id=${encodeURIComponent(inquiry.id)}`);
      setHistory(r.quotes || []);
    } catch {
      setHistory([]);
    }
  }
  useEffect(() => {
    void loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inquiry.id]);

  // ── settings 로드 후 입력 초기화 ──────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    (async () => {
      let loaded = DEFAULT_WEDDING_CALC;
      try {
        const res = await api.get<{ setting: { value: WeddingCalcSettings } }>('/api/settings/wedding-calc');
        if (res.setting?.value) loaded = res.setting.value;
      } catch { /* 폴백: DEFAULT */ }
      if (!alive) return;
      // 구버전 설정 호환 — preset/등급기준/추가된 기타옵션을 기본값으로 보강
      loaded = normalizeCalcSettings(loaded);
      setCfg(loaded);
      // 프리필: 저장된 calc_payload 우선, 없으면 고객/예식후보에서
      let init: CalcInputs;
      let fresh = false; // 저장된 계산 없이 새로 여는 경우
      if (inquiry.calc_payload) {
        try {
          const saved = JSON.parse(inquiry.calc_payload) as Partial<CalcInputs>;
          init = defaultInputs(loaded, saved);
          // 배열 길이를 현재 cfg에 맞춰 보정
          init.opt = loaded.optItems.map((_, i) => saved.opt?.[i] ?? false);
          init.optSvc = loaded.optItems.map((it, i) => saved.optSvc?.[i] ?? !!it.svc);
          init.otherOn = loaded.otherItems.map((it, i) => saved.otherOn?.[i] ?? !it.off);
          init.otherSvc = loaded.otherItems.map((it, i) => saved.otherSvc?.[i] ?? !!it.svc);
          init.otherQty = loaded.otherItems.map((it, i) => saved.otherQty?.[i] ?? it.qty ?? 1);
        } catch {
          init = defaultInputs(loaded, prefillFromInquiry());
          fresh = true;
        }
      } else {
        init = defaultInputs(loaded, prefillFromInquiry());
        fresh = true;
      }
      init.customerSince = customerSince;
      // 예식후보의 '예식날짜 및 시간'을 항상 그대로 반영
      // (wtime=실제 시각 그대로 — 견적서에 표기 / time=계산용 슬롯, 내부 마진 계산에만 사용)
      if (inquiry.wedding_datetime) {
        init.wdate = inquiry.wedding_datetime.slice(0, 10);
        init.wtime = inquiry.wedding_datetime.slice(11, 16);
        const t = timeFromDatetime(inquiry.wedding_datetime);
        if (t) init.time = t;
      }
      // 새로 여는 경우: 고객 '유입경로' → 고객유형 자동 매핑 + 해당 기본값(할인·플라워) 적용
      // (저장된 계산이 있으면 직원이 고른 고객유형·할인율을 존중)
      if (fresh) {
        const ci = ctypeFromSource(loaded, source);
        if (ci != null) {
          const c = loaded.ctypes[ci];
          init.ctype = ci;
          init.mealDiscount = c?.mealDisc ?? init.mealDiscount;
          init.flowerUp = c?.flowerUp ?? false;
          init.flowerBill = 'basic';
          init.flowerGive = c?.flowerUp ? 'lux' : 'basic';
        }
        // 슬롯(예식일·고객유형·타임) 표준 할인%가 있으면 그걸 우선 적용
        const preset = findPreset(init, loaded);
        if (preset) init.mealDiscount = preset.discount;
      }
      setInputs(init);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function prefillFromInquiry(): Partial<CalcInputs> {
    return {
      groom, bride,
      wdate: inquiry.wedding_datetime ? inquiry.wedding_datetime.slice(0, 10) : '',
      guests: inquiry.guaranteed_guest_count ?? 250,
    };
  }

  const result = useMemo(() => (cfg && inputs ? computeMargin(inputs, cfg) : null), [cfg, inputs]);

  function setInp(patch: Partial<CalcInputs>) { setInputs((p) => (p ? { ...p, ...patch } : p)); }

  // 슬롯(예식일/고객유형/타임) 변경 시 → 해당 기본값(preset)의 할인%를 자동 적용.
  // preset이 없으면 고객유형의 기본 할인% 사용.
  function applyWithPreset(patch: Partial<CalcInputs>) {
    setInputs((prev) => {
      if (!prev || !cfg) return prev;
      const next = { ...prev, ...patch };
      const preset = findPreset(next, cfg);
      if (preset) next.mealDiscount = preset.discount;
      else if (patch.ctype !== undefined) next.mealDiscount = cfg.ctypes[next.ctype]?.mealDisc ?? next.mealDiscount;
      return next;
    });
  }

  // 보증인원 변경 — 같은 슬롯에 보증 기준인원별 줄(예: 토 저녁 250/200)이 있어 고르는 줄이 바뀔 때만
  // 그 줄의 표준 할인%로 바꾼다. 줄이 그대로면 직원이 고친 할인%를 건드리지 않는다.
  function applyGuests(guests: number) {
    setInputs((prev) => {
      if (!prev || !cfg) return prev;
      const next = { ...prev, guests };
      const before = findPreset(prev, cfg);
      const after = findPreset(next, cfg);
      if (after && after !== before) next.mealDiscount = after.discount;
      return next;
    });
  }

  // 고객유형 선택 → 식대할인%(preset 우선)·플라워 업그레이드 자동 적용
  function applyCustomerType(i: number) {
    if (!cfg) return;
    const c = cfg.ctypes[i];
    if (!c) return;
    applyWithPreset({ ctype: i, flowerUp: c.flowerUp, flowerBill: 'basic', flowerGive: c.flowerUp ? 'lux' : 'basic' });
  }
  function applyUpgrade(on: boolean) {
    setInp({ flowerUp: on, flowerBill: 'basic', flowerGive: on ? 'lux' : 'basic' });
  }

  // ── 저장 (예식후보에 결과 반영) ────────────────────────────────────────────
  // opts.issue 면 "고객 발행" — 버전에 발행 차수·사유가 붙고, 발행된 행을 돌려준다(인쇄에 쓴다).
  // 그냥 저장이면 계산 저장본(차수 없음). 둘 다 예식후보 필드는 갱신한다.
  async function handleSave(opts?: { issue?: boolean; reason?: string }): Promise<QuoteVersionRow | null> {
    if (!inputs || !result) return null;
    setSaving(true);
    let issuedRow: QuoteVersionRow | null = null;
    try {
      // ① 견적 버전을 하나 쌓는다 (덮어쓰지 않는다).
      //    금액은 지금 기준단가로 계산된 값 — 나중에 단가가 바뀌어도 이 버전은 그대로 남는다.
      try {
        const created = await api.post<{ quote: QuoteVersionRow }>('/api/quotes', {
          issue: !!opts?.issue,
          issue_reason: opts?.reason || '',
          inquiry_id: inquiry.id,
          groom, bride,
          wedding_date: inputs.wdate || null,
          wedding_time: inputs.wtime || '',
          slot: inputs.time,
          guests: inputs.guests,
          customer_type: cfg?.ctypes[inputs.ctype]?.name || '',
          course: inputs.course,
          meal_discount_rate: inputs.mealDiscount,
          flower_bill: inputs.flowerBill,
          flower_give: inputs.flowerGive,
          flower_upgrade: inputs.flowerUp,
          noodle: !!inputs.noodle,
          total_amount: result.A,
          list_total: result.listTotal,
          total_benefit: result.totalBenefit,
          meal_revenue: result.mealRev,
          flower_revenue: result.flowerRev,
          rent_revenue: result.rentRev,
          // 현시점 원가 기준 실제 영업이익률(%) — 내부 지표라 고객 문서에는 절대 노출하지 않는다
          margin_rate: Number.isFinite(result.now?.real) ? result.now.real : null,
          inputs_json: JSON.stringify(inputs),
          summary_text: summaryText(inputs, result),
        });
        if (opts?.issue) issuedRow = created.quote;
        void loadHistory();
      } catch (e) {
        // 이력 저장이 실패해도 예식후보 저장은 막지 않는다 — 직원 작업이 우선.
        // 단, 발행은 기록이 목적이라 실패를 알려야 한다(사유 누락 400 등).
        console.error('[quote] 버전 저장 실패', e);
        if (opts?.issue) alert('발행 기록 저장에 실패했습니다: ' + ((e as { payload?: { error?: string } }).payload?.error || (e as Error).message));
      }

      // ② 예식후보에도 최신값을 반영 (목록·랜딩이 이 필드를 본다)
      const updated: WeddingEventInquiry = {
        ...inquiry,
        estimate_amount: won(result.A),
        estimate_detail: summaryText(inputs, result),
        calc_payload: JSON.stringify(inputs),
      };
      onSaved(updated);
      return issuedRow;
    } finally {
      setSaving(false);
    }
  }

  /** 지난 견적의 조건을 계산기로 다시 불러온다 (읽기 — 저장은 새 버전으로만) */
  function restoreVersion(v: QuoteVersionRow) {
    try {
      const saved = JSON.parse(v.inputs_json) as Partial<CalcInputs>;
      if (!cfg) return;
      setInputs(defaultInputs(cfg, saved));
      setTab('builder');
    } catch {
      alert('이 견적의 입력값을 불러올 수 없습니다.');
    }
  }

  // ── 고객 발행 ──────────────────────────────────────────────────────────────
  // 차수는 발행된 것만 센다. 기존에 쌓인 저장본(issue_no 없음)은 전부 "계산 기록"으로 내리고
  // 차수는 앞으로 발행하는 것부터 새로 센다(대표님 결정 2026-09-02 — 어느 게 실제로 나갔는지 지금은 알 수 없다).
  const issued = history.filter((h) => !!h.issue_no).sort((a, b) => (a.issue_no || 0) - (b.issue_no || 0));
  const drafts = history.filter((h) => !h.issue_no);
  const lastIssued = issued.length ? issued[issued.length - 1] : null;
  const nextIssueNo = (lastIssued?.issue_no || 0) + 1;
  const previewIssue = { no: nextIssueNo, prevTotal: lastIssued?.total_amount ?? null };
  const [issuePrompt, setIssuePrompt] = useState(false);
  const [issueReason, setIssueReason] = useState('');

  // 자율(green)이 아닌 등급 — 팀장 승인(yellow) · 대표/CFO 승인(orange) · floor 미달(red).
  // 차수와 상관없이 누가 승인했는지를 받는다.
  const tierColor = result?.tierInfo.color;
  const needApproval = tierColor === 'yellow' || tierColor === 'orange' || tierColor === 'red';
  const belowFloor = tierColor === 'red';
  const needReason = nextIssueNo >= 2 || needApproval;

  function startIssue() {
    // 1차는 사유가 필요 없다 — 바로 발행. 2차부터 "왜 더 깎았는지"를,
    // 하한선 미달이면 1차라도 "누가 무엇을 근거로 승인했는지"를 묻는다.
    if (!needReason) { void confirmIssue(); return; }
    setIssuePrompt(true);
  }
  async function confirmIssue() {
    if (!inputs || !result || !cfg) return;
    if (needReason && !issueReason.trim()) return;
    const row = await handleSave({ issue: true, reason: issueReason.trim() });
    if (!row) return;
    setIssuePrompt(false);
    setIssueReason('');
    openQuotePrint(inputs, cfg, result, { no: row.issue_no || nextIssueNo, prevTotal: lastIssued?.total_amount ?? null });
  }

  // ── 기준값 저장 (admin) ────────────────────────────────────────────────────
  async function saveCfg() {
    if (!cfg) return;
    setCfgMsg('저장 중…');
    try {
      await api.put('/api/settings/wedding-calc', { value: cfg });
      setCfgMsg('저장됨 ✓ (전 직원 공유)');
    } catch (e) {
      setCfgMsg('저장 실패: ' + (e as Error).message);
    }
  }
  async function resetCfg() {
    if (!confirm('기본값으로 초기화할까요? (저장 시 전 직원에 반영)')) return;
    setCfg(JSON.parse(JSON.stringify(DEFAULT_WEDDING_CALC)));
    setCfgMsg('기본값 로드됨 — 저장해야 반영');
  }

  if (!cfg || !inputs || !result) {
    return (
      <Overlay onClose={onClose}>
        <div className="p-10 text-center text-gray-500 text-sm">기준값 불러오는 중…</div>
      </Overlay>
    );
  }

  const tg = TIER_HEX[result.tierInfo.color];

  return (
    <Overlay onClose={onClose}>
      <div className="flex items-center justify-between px-4 py-2.5 border-b sticky top-0 bg-white z-10">
        <div className="font-semibold text-sm">🧮 마진계산기 · 예식후보 #{idx + 1} <span className="text-gray-400 font-normal">{groom} & {bride}</span></div>
        <div className="flex items-center gap-1.5">
          {(['builder', 'quote', 'history'] as Tab[]).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`text-xs px-2.5 py-1 rounded font-medium ${tab === t ? 'bg-[#5b4a3a] text-white' : 'border border-gray-300 text-gray-500'}`}>
              {t === 'builder' ? '🧮 계산기' : t === 'quote' ? '📄 견적서' : `🕘 이력${history.length ? ` (${history.length})` : ''}`}
            </button>
          ))}
          {canEditSettings && (
            <button onClick={() => setTab('admin')}
              className={`text-xs px-2.5 py-1 rounded font-medium ${tab === 'admin' ? 'bg-[#5b4a3a] text-white' : 'border border-gray-300 text-gray-500'}`}>
              ⚙ 기준값
            </button>
          )}
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-lg px-1.5">✕</button>
        </div>
      </div>

      {/* ── 계산기 ── */}
      {tab === 'builder' && (
        <div className="p-4 grid md:grid-cols-2 gap-3">
          {/* 좌: 입력 */}
          <div className="space-y-3">
            <Section title="① 행사 정보">
              <div className="grid grid-cols-2 gap-2">
                <Field label="신랑"><input className="cin" value={inputs.groom} onChange={(e) => setInp({ groom: e.target.value })} /></Field>
                <Field label="신부"><input className="cin" value={inputs.bride} onChange={(e) => setInp({ bride: e.target.value })} /></Field>
                <Field label="예식일"><input type="date" className="cin" value={inputs.wdate} onChange={(e) => applyWithPreset({ wdate: e.target.value })} /></Field>
                <Field label="예식시간 (견적서에 그대로 표기)">
                  <input
                    type="time"
                    className="cin"
                    value={inputs.wtime || ''}
                    onChange={(e) => {
                      const wtime = e.target.value;
                      // 시간을 바꾸면 계산용 타임 슬롯(점심/저녁)도 자동 갱신
                      const t = timeFromDatetime(`${inputs.wdate}T${wtime}`);
                      if (t) applyWithPreset({ wtime, time: t });
                      else setInp({ wtime });
                    }}
                  />
                </Field>
                <Field label="보증인원"><input type="number" className="cin" value={inputs.guests} onChange={(e) => applyGuests(Number(e.target.value))} /></Field>
                <Field label="고객 유형">
                  <select className="cin" value={inputs.ctype} onChange={(e) => applyCustomerType(Number(e.target.value))}>
                    {cfg.ctypes.map((c, i) => <option key={i} value={i}>{c.name}</option>)}
                  </select>
                </Field>
                <Field label="타임 (마진 계산 기준 — 견적서엔 미표기)">
                  <select className="cin" value={inputs.time} onChange={(e) => applyWithPreset({ time: e.target.value })}>
                    {TIME_OPTIONS.map((t) => <option key={t}>{t}</option>)}
                  </select>
                </Field>
                <Field label="가격 적용기간"><input className="cin bg-gray-100" disabled value={result.pr.label} /></Field>
              </div>
            </Section>

            <Section title="② FOOD & BEVERAGE">
              <div className="grid grid-cols-3 gap-2">
                <Field label="코스">
                  <select className="cin" value={inputs.course} onChange={(e) => setInp({ course: e.target.value as CourseKey })}>
                    <option value="A">A Course</option><option value="B">B Course</option><option value="C">C Course</option>
                  </select>
                </Field>
                <Field label="코스 단가(1인·정가)"><input className="cin bg-gray-100" disabled value={won(result.listMeal) + ' 원'} /></Field>
                {isLegacyBasis(inputs.wdate, inputs.customerSince) && (
                  <div className="col-span-full text-xs rounded border border-amber-300 bg-amber-50 text-amber-800 px-2 py-1">
                    기존 고객(2026-12-10 이전 등록) — 27.04~08 예식도 기존 100,000원 · 할인 5/8/10% 기준 유지
                  </div>
                )}
                <Field label={`식대 할인율 (${inputs.mealDiscount}%)`}>
                  {/* 예식일 기준 선택지 — ~27.3: 5/8/10%, 27.4~: 14/17/19/21% (체크 해제 = 0%) */}
                  <div className="flex items-center gap-2.5 flex-wrap pt-1.5">
                    {mealDiscountOptions(inputs.wdate, inputs.customerSince).map((opt) => (
                      <label key={opt} className="flex items-center gap-1 text-xs font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={inputs.mealDiscount === opt}
                          onChange={() => setInp({ mealDiscount: inputs.mealDiscount === opt ? 0 : opt })}
                          className="accent-[#5b4a3a]"
                        />
                        {opt}%
                      </label>
                    ))}
                  </div>
                </Field>
              </div>
              {/* 웨딩국수 — option. 미선택도 견적서에 금액 노출, 체크 시 합계 포함 */}
              <div className="flex items-center gap-1.5 mt-2 text-xs font-medium">
                <input
                  type="checkbox"
                  className="cursor-pointer accent-[#5b4a3a]"
                  checked={!!inputs.noodle}
                  onChange={(e) => setInp({ noodle: e.target.checked })}
                />
                <span>웨딩국수 ({won(cfg.noodleP ?? 5000)}원 × {result.guests}명 = <b>{won((cfg.noodleP ?? 5000) * result.guests)}</b>원)</span>
                <span className="text-[11px] text-gray-400">— 미선택 시 견적서에 option으로만 노출</span>
              </div>
            </Section>

            <Section title="③ FLOWER">
              <div className="grid grid-cols-2 gap-2">
                <Field label="청구 등급(고객 결제)">
                  <select className="cin" value={inputs.flowerBill} onChange={(e) => setInp({ flowerBill: e.target.value as FlowerGrade })}>
                    <option value="basic">Basic</option><option value="lux">Luxury</option><option value="grand">Grand</option>
                  </select>
                </Field>
                <Field label="제공 등급(실제 제공)">
                  <select className="cin" value={inputs.flowerGive} onChange={(e) => setInp({ flowerGive: e.target.value as FlowerGrade })}>
                    <option value="basic">Basic</option><option value="lux">Luxury</option><option value="grand">Grand</option>
                  </select>
                </Field>
              </div>
              <div className="flex items-center gap-1.5 mt-2 text-xs text-[#5b4a3a] font-medium">
                <input
                  type="checkbox"
                  className="cursor-pointer"
                  checked={inputs.flowerUp}
                  onChange={(e) => applyUpgrade(e.target.checked)}
                />
                <span>🎁 플라워 무료 업그레이드 (청구 Basic · 제공 Luxury)</span>
              </div>
              {result.flowerBenefit > 0 && (
                <div className="mt-2 text-[11px] bg-[#fff7e8] border-l-2 border-[#b8860b] rounded px-2 py-1.5">
                  🎁 무료 업그레이드({flowerName(inputs.flowerBill)}→{flowerName(inputs.flowerGive)}) — 고객 체감 <b>+{won(result.flowerBenefit)}</b> / 회사 실비용 <b>+{won(result.flowerBenefit * cfg.cost.flowerCostR / 100)}</b> · 대관 현금할인 대비 <b className="text-[#1f9d5b]">{won(result.flowerBenefit * (1 - cfg.cost.flowerCostR / 100))} 유리</b>
                </div>
              )}
            </Section>

            <Section title="④ RENTAL & DIRECTION (패키지) + 옵션">
              <div className="text-[11px] text-gray-500 flex items-center gap-1.5 flex-wrap">
                패키지 정상가 <b className="line-through">{won(cfg.rentList)}</b> → 특별가
                <NumInput value={inputs.rentSpecial ?? cfg.rentSpecial} onChange={(v) => setInp({ rentSpecial: v })} w="92px" />
                <span>원 (혜택 <b className="text-[#c0392b]">{won(result.rentBenefit)}</b>)</span>
                {inputs.rentSpecial != null && inputs.rentSpecial !== cfg.rentSpecial && (
                  <button onClick={() => setInp({ rentSpecial: null })} className="text-[10px] border border-gray-300 rounded px-1.5 py-0.5 text-gray-500 hover:bg-gray-100">
                    기준값({won(cfg.rentSpecial)})으로
                  </button>
                )}
              </div>
              <div className="text-[10.5px] text-gray-400 mt-0.5">기간·시즌에 따라 대관 할인가를 직접 입력해 조정할 수 있습니다 · 전 고객 묶음 제공</div>
              <div className="mt-2 space-y-1">
                <div className="text-[11px] text-gray-400">추가 옵션 (체크=제공 · SVC=무상)</div>
                {/* label로 줄 전체를 감싸면 주변 아무 곳이나 클릭해도 토글되므로, 체크박스에만 반응하도록 div 사용 */}
                {cfg.optItems.map((it, i) => {
                  const isSvc = !!inputs.optSvc?.[i];
                  return (
                    <div key={i} className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        className="cursor-pointer"
                        checked={inputs.opt[i]}
                        onChange={(e) => { const opt = [...inputs.opt]; opt[i] = e.target.checked; setInp({ opt }); }}
                      />
                      <span className={inputs.opt[i] ? '' : 'text-gray-400'}>
                        {it.n}{' '}
                        <span className={isSvc && inputs.opt[i] ? 'text-[#c0392b] line-through' : 'text-gray-400'}>
                          ({won(it.p)})
                        </span>
                      </span>
                      {/* 청구/SVC 는 제공하기로 한 항목에만 의미가 있다 */}
                      {inputs.opt[i] && (
                        <select
                          value={isSvc ? '1' : '0'}
                          onChange={(e) => {
                            const a = [...(inputs.optSvc ?? cfg.optItems.map(() => false))];
                            a[i] = e.target.value === '1';
                            setInp({ optSvc: a });
                          }}
                          className="border border-gray-300 rounded px-1 py-0.5 text-[11px]"
                        >
                          <option value="0">청구</option>
                          <option value="1">SVC</option>
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </Section>

            <Section title="⑤ OTHERS / SPECIAL GIFT (체크=제공, SVC=무상)">
              {cfg.otherItems.map((it, i) => (
                <div key={i} className="flex items-center gap-2 text-xs py-0.5">
                  <input type="checkbox" checked={inputs.otherOn[i]} onChange={(e) => { const a = [...inputs.otherOn]; a[i] = e.target.checked; setInp({ otherOn: a }); }} />
                  <span className="flex-1">{it.n} <span className="text-gray-400">{it.qtyMode ? `(${won(it.p)}×수량)` : `(${won(it.p)})`}</span></span>
                  {it.qtyMode && (
                    <input type="number" className="w-14 border border-gray-300 rounded px-1 py-0.5 text-xs text-right" value={inputs.otherQty[i]}
                      onChange={(e) => { const a = [...inputs.otherQty]; a[i] = Number(e.target.value); setInp({ otherQty: a }); }} />
                  )}
                  <label className="flex items-center gap-0.5 text-[10.5px]">
                    <input type="checkbox" checked={inputs.otherSvc[i]} onChange={(e) => { const a = [...inputs.otherSvc]; a[i] = e.target.checked; setInp({ otherSvc: a }); }} /> SVC
                  </label>
                </div>
              ))}
            </Section>
          </div>

          {/* 우: 결과 */}
          <div className="space-y-3">
            <Section title="⑥ 마진 결과">
              <div className="rounded-lg py-2 text-center font-extrabold text-[15px]" style={{ background: tg.bg, color: tg.fg }}>{result.tierInfo.t}</div>
              {(() => {
                const teamFloor = inputs.time.includes('토') && inputs.time.includes('점심')
                  ? (cfg.tierTeamlead?.lunchSat ?? 50) : (cfg.tierTeamlead?.other ?? 44);
                const exec = cfg.tierExecFloor ?? 38;
                return (
                  <div className="flex text-[10px] rounded overflow-hidden border border-gray-200 my-2">
                    <div className="flex-1 text-center py-0.5 text-white" style={{ background: '#c0392b' }}>거절&lt;{exec}%</div>
                    <div className="flex-1 text-center py-0.5 text-white" style={{ background: '#d2691e' }}>대표 {exec}~{teamFloor}%</div>
                    <div className="flex-1 text-center py-0.5 text-white" style={{ background: '#b8860b' }}>팀장 {teamFloor}~{result.autoMargin}%</div>
                    <div className="flex-1 text-center py-0.5 text-white" style={{ background: '#1f9d5b' }}>자율 ≥{result.autoMargin}%</div>
                  </div>
                );
              })()}
              {/* 이 슬롯 기본값(표준) */}
              {result.preset ? (
                <div className="text-[11px] bg-[#eef5ff] border border-[#cfe0f5] rounded px-2 py-1.5 mb-2">
                  <span className="font-semibold text-[#2b6cb0]">📌 이 슬롯 표준값{result.preset.guests ? ` (보증 ${result.preset.guests} 기준)` : ''}</span> ·
                  표준할인 <b>{result.preset.discount}%</b> · 정가 <b>{won(result.preset.coursePrice)}</b> ·
                  연출비 <b>{won(result.preset.director)}</b> · 플라워 <b>{won(result.preset.flower)}</b> ·
                  와인 <b>{result.preset.wine}</b> · 리셉션 <b>{result.preset.reception ? 'Y' : 'N'}</b> ·
                  표준마진 <b className="text-[#1f9d5b]">{result.preset.marginRate}%</b>
                </div>
              ) : (
                <div className="text-[11px] bg-gray-50 border border-gray-200 rounded px-2 py-1.5 mb-2 text-gray-400">
                  이 슬롯의 기본값 없음 — 예식일·고객유형·요일·타임을 확인하세요. (자율 기준 {result.autoMargin}% 폴백)
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 mb-2">
                <Kpi lab="고객 최종견적(A)" val={won(result.A)} />
                <Kpi lab="총 혜택" val={won(result.totalBenefit)} valColor="#c0392b" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Kpi lab={`시트 마진율 (자율 ${result.autoMargin}%)`} val={pctText(result.fut.sheet)} hi />
                <Kpi lab="실제(올해)" val={pctText(result.now.real)} />
                <Kpi lab="실제(행사시점)" val={pctText(result.fut.real)} />
              </div>
              <div className="mt-2 text-[11px] bg-[#fff7e8] border-l-2 border-[#b8860b] rounded px-2 py-1.5">
                {result.headroom > 0
                  ? <>자율({result.autoMargin}%)까지 추가 할인여력: <b>{won(result.headroom)}원</b> · 할인 1원=수익 1원 감소</>
                  : <b className="text-[#c0392b]">이미 자율 기준 아래 — 승인 필요</b>}
              </div>
            </Section>

            <Section title="⑦ 원가 상승 예측(행사시점)">
              <Field label={`인건비 상승률 (+${inputs.laborInf}%)`}>
                <input type="range" min={0} max={15} step={0.5} value={inputs.laborInf} onChange={(e) => setInp({ laborInf: Number(e.target.value) })} className="w-full accent-[#5b4a3a]" />
              </Field>
              <Field label={`식자재 상승률 (+${inputs.foodInf}%)`}>
                <input type="range" min={0} max={15} step={0.5} value={inputs.foodInf} onChange={(e) => setInp({ foodInf: Number(e.target.value) })} className="w-full accent-[#5b4a3a]" />
              </Field>
              <div className="text-[11px] text-gray-400 mt-1">웨딩은 1년 전 계약 → 행사시점(상승 반영) 마진으로 등급 판정.</div>
            </Section>

            <Section title="⑧ 원가 분해">
              <table className="w-full text-[11.5px]">
                <tbody>
                  <Row l={`식대 (${inputs.course}코스 ${won(result.effMeal)}×${result.guests})`} r={won(result.mealRev)} />
                  <Row l="플라워(청구) / 렌탈패키지 / 옵션·기타" r={won(result.flowerRev + result.rentRev + result.noodleRev + result.optLines.filter((o) => !o.svc).reduce((s, it) => s + it.p, 0) + result.otherLines.filter((o) => !o.svc).reduce((s, o) => s + o.p, 0))} />
                  <Row l="A 고객견적" r={won(result.A)} bold />
                  <Row l="식대원가(행사시점) / 외부인건비" r={'-' + won(result.fut.food + result.fut.ext)} />
                  <Row l="플라워원가(제공) / 고정경비" r={'-' + won(result.fut.flowerCost + cfg.cost.fixed)} />
                  <Row l="C 시트수익" r={`${won(result.fut.C)} (${pctText(result.fut.sheet)})`} bold />
                  <Row l="-내부인건비 / -공통경비" r={'-' + won((result.fut.intB + result.fut.comB) * result.A)} />
                  <Row l="실제 영업이익(행사시점)" r={`${won(result.fut.realWon)} (${pctText(result.fut.real)})`} bold color={result.fut.realWon >= 0 ? '#1f9d5b' : '#c0392b'} />
                </tbody>
              </table>
            </Section>

            <button onClick={() => setTab('quote')} className="w-full bg-[#5b4a3a] text-white rounded-lg py-2 text-sm font-semibold">📄 고객 견적서 만들기</button>
          </div>
        </div>
      )}

      {/* ── 견적서 ── */}
      {tab === 'quote' && (
        <div className="p-4">
          <style>{QUOTE_CSS}</style>
          <div className="max-w-[840px] mx-auto mb-3 flex gap-2">
            {canSave && (
              <button onClick={startIssue} disabled={saving} className="flex-1 bg-[#c0392b] text-white rounded-lg py-2 text-sm font-semibold disabled:opacity-50">
                📤 {nextIssueNo}차 견적서 발행 (이력에 남김 + 인쇄)
              </button>
            )}
            {/* 기록 없이 인쇄만 — 미리보기·내부 검토용. 고객에게 나가는 건 위 버튼으로 */}
            <button onClick={() => openQuotePrint(inputs, cfg, result)} className="px-4 rounded-lg border border-gray-300 text-gray-600 text-sm">🖨 인쇄만 (기록 안 남음)</button>
            <button onClick={() => setTab('builder')} className="px-4 rounded-lg border border-gray-300 text-gray-600 text-sm">← 계산기</button>
          </div>
          {issuePrompt && (
            <div className="max-w-[840px] mx-auto mb-3 border border-amber-300 bg-amber-50 rounded-lg p-3 text-sm">
              {needApproval && (
                <div className={`mb-2 rounded border px-2.5 py-2 ${belowFloor ? 'border-red-300 bg-red-50 text-red-800' : 'border-orange-300 bg-orange-50 text-orange-900'}`}>
                  <div className="font-semibold">
                    {belowFloor
                      ? `⚠ 승인 하한선 미달 — 행사시점 마진 ${pctText(result.fut.sheet)} (최저 ${cfg.tierExecFloor ?? 38}%)`
                      : `⚠ ${result.tierInfo.t} 구간 — 행사시점 마진 ${pctText(result.fut.sheet)}`}
                  </div>
                  <div className="text-xs mt-0.5">
                    {belowFloor ? '원칙적으로 받지 않는 조건입니다. ' : '직원 재량 범위를 넘는 할인입니다. '}
                    발행하려면 <b>누가 승인했는지와 근거</b>를 남겨 주세요. 이력과 CFO 점검에 그대로 남습니다.
                  </div>
                </div>
              )}
              <div className="font-semibold mb-1">
                {needApproval ? `${nextIssueNo}차 발행 — 승인 근거` : `${nextIssueNo}차 발행 — 왜 추가 할인을 하나요?`}
                {lastIssued && (
                  <span className="font-normal text-gray-600 ml-2">
                    ({lastIssued.issue_no}차 {won(lastIssued.total_amount)}원 → 이번 {won(result.A)}원
                    {lastIssued.total_amount - result.A > 0 ? `, ▼${won(lastIssued.total_amount - result.A)}` : ''})
                  </span>
                )}
              </div>
              <div className="text-[11px] text-gray-500 mb-2">직원들이 이력에서 보게 됩니다. 버튼을 누르거나 직접 적으세요.</div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(needApproval ? APPROVAL_REASONS : ISSUE_REASONS).map((r) => (
                  <button key={r} onClick={() => setIssueReason(r)}
                    className={`text-xs px-2.5 py-1 rounded border ${issueReason === r ? 'bg-[#5b4a3a] text-white border-[#5b4a3a]' : 'bg-white border-gray-300 text-gray-700'}`}>
                    {r}
                  </button>
                ))}
              </div>
              <input
                className="cin"
                placeholder={needApproval ? '예: 팀장 승인 — 잔여타임, 200명 고정 조건' : '사유 (직접 입력 가능)'}
                value={issueReason}
                onChange={(e) => setIssueReason(e.target.value)}
              />
              <div className="flex gap-2 mt-2 justify-end">
                <button onClick={() => { setIssuePrompt(false); setIssueReason(''); }} className="text-sm px-3 py-1.5 rounded border border-gray-300 text-gray-600">취소</button>
                <button onClick={() => void confirmIssue()} disabled={!issueReason.trim() || saving} className="text-sm px-4 py-1.5 rounded bg-[#c0392b] text-white disabled:opacity-50">
                  {saving ? '저장 중…' : `${nextIssueNo}차 발행 + 인쇄`}
                </button>
              </div>
            </div>
          )}
          {/* 미리보기도 발행될 차수 그대로 — 2차면 '이전 제안가 → 추가 할인' 블록이 여기서 이미 보인다 */}
          <div className="qbox" dangerouslySetInnerHTML={{ __html: buildQuoteHtml(inputs, cfg, result, previewIssue) }} />
        </div>
      )}

      {/* ── 견적 이력 (B2) ──
          예전에는 저장할 때마다 이전 견적을 덮어써서 "처음에 얼마를 불렀는지" 가 남지 않았다.
          이제 낼 때마다 한 줄씩 쌓이고, 눌러서 그때 조건을 계산기로 되돌려 볼 수 있다. */}
      {tab === 'history' && (
        <div className="p-4">
          {!history.length && (
            <p className="text-center text-gray-400 py-10 text-sm">
              아직 저장된 견적이 없습니다. 계산기에서 저장하면 여기에 한 줄씩 쌓입니다.
            </p>
          )}
          {/* 발행 이력이 위, 계산 저장본은 접어서 아래. 차수는 발행된 것만 센다 —
              저장 버튼을 여러 번 누른 흔적이 "6차"로 보이던 문제를 이렇게 가른다. */}
          <div className="max-w-[840px] mx-auto space-y-2">
            {issued.length > 0 && <div className="text-xs font-semibold text-gray-500">고객 발행 이력 ({issued.length})</div>}
            {[...issued].reverse().map((v) => {
              const prev = issued.find((p) => p.issue_no === (v.issue_no || 0) - 1) || null;
              const drop = prev ? prev.total_amount - v.total_amount : 0;
              const changes = prev && cfg ? diffInputs(prev.inputs_json, v.inputs_json, cfg) : [];
              return (
                <div key={v.id} className="border-2 border-[#c0392b]/40 rounded-lg p-3 bg-white">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-[#c0392b] text-white shrink-0">{v.issue_no}차 발행</span>
                      <span className="text-base font-semibold tabular-nums">{won(v.total_amount)}원</span>
                      {prev && (
                        <span className={`text-xs font-semibold tabular-nums ${drop > 0 ? 'text-[#c0392b]' : drop < 0 ? 'text-blue-600' : 'text-gray-400'}`}>
                          {prev.issue_no}차 대비 {drop > 0 ? `▼${won(drop)}` : drop < 0 ? `▲${won(-drop)}` : '동일'}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-gray-400 shrink-0">
                      {fmtDateTimeW(v.issued_at || v.created_at)} · {v.issued_by_name || v.created_by_name}
                    </span>
                  </div>
                  <div className="text-xs text-gray-600 mt-1">
                    {[
                      v.wedding_date && fmtDateW(v.wedding_date),
                      v.guests ? `${v.guests}명` : '',
                      v.course && `코스 ${v.course}`,
                      v.meal_discount_rate ? `식대 -${v.meal_discount_rate}%` : '할인 없음',
                      v.customer_type,
                    ].filter(Boolean).join(' · ')}
                  </div>
                  {v.issue_reason && <div className="text-xs text-amber-800 mt-1.5">사유: {v.issue_reason}</div>}
                  {changes.length > 0 && (
                    <div className="text-xs text-gray-700 mt-1">바뀐 것: {changes.join(' · ')}</div>
                  )}
                  {v.note && <div className="text-xs text-amber-700 mt-1">※ {v.note}</div>}
                  <button onClick={() => restoreVersion(v)} className="mt-2 text-xs px-2.5 py-1 rounded border border-gray-300 text-gray-600 hover:bg-gray-50">
                    이 조건으로 계산기 열기
                  </button>
                </div>
              );
            })}
            {drafts.length > 0 && (
              <details className="border rounded-lg bg-gray-50">
                <summary className="cursor-pointer px-3 py-2 text-xs text-gray-500">
                  계산 저장본 {drafts.length}건 (발행 안 됨 — 조건을 바꿔본 기록) ▸ 펼치기
                </summary>
                <ul className="space-y-2 p-3 pt-0">
                  {drafts.map((v) => (
                    <li key={v.id} className="border rounded-lg p-3 bg-white">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="text-xs px-1.5 py-0.5 rounded bg-gray-200 text-gray-600 shrink-0">저장 #{v.version}</span>
                          <span className="text-sm font-semibold tabular-nums">{won(v.total_amount)}원</span>
                        </div>
                        <span className="text-xs text-gray-400 shrink-0">{fmtDateTimeW(v.created_at)} · {v.created_by_name}</span>
                      </div>
                      <div className="text-xs text-gray-600 mt-1">
                        {[
                          v.wedding_date && fmtDateW(v.wedding_date),
                          v.guests ? `${v.guests}명` : '',
                          v.course && `코스 ${v.course}`,
                          v.meal_discount_rate ? `식대 -${v.meal_discount_rate}%` : '할인 없음',
                          v.customer_type,
                        ].filter(Boolean).join(' · ')}
                      </div>
                      {v.note && <div className="text-xs text-amber-700 mt-1">※ {v.note}</div>}
                      <button onClick={() => restoreVersion(v)} className="mt-2 text-xs px-2.5 py-1 rounded border border-gray-300 text-gray-600 hover:bg-gray-50">
                        이 조건으로 계산기 열기
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </div>
      )}

      {/* ── Admin (기준값) ── */}
      {tab === 'admin' && canEditSettings && (
        <AdminEditor cfg={cfg} setCfg={setCfg} onSave={saveCfg} onReset={resetCfg} msg={cfgMsg} />
      )}

      {/* 하단 저장 바 (계산기/견적서 탭) */}
      {tab !== 'admin' && (
        <div className="sticky bottom-0 bg-white border-t px-4 py-2.5 flex items-center justify-end gap-2">
          <span className="text-xs text-gray-400 mr-auto">
            {canSave ? `저장 시 예식후보 #${idx + 1}에 견적금액·요약이 반영됩니다.` : '뷰어 모드 — 계산만 가능 (저장 권한 없음)'}
          </span>
          <button onClick={onClose} className="text-sm px-3 py-1.5 rounded border border-gray-300 text-gray-600">닫기</button>
          {canSave && (
            <button onClick={() => void handleSave()} disabled={saving} className="text-sm px-4 py-1.5 rounded bg-blue-600 text-white disabled:opacity-50">{saving ? '저장 중…' : '예식후보에 저장'}</button>
          )}
        </div>
      )}

      <style>{`.cin{width:100%;padding:6px 8px;border:1px solid #e4ded3;border-radius:6px;font-size:13px}`}</style>
    </Overlay>
  );
}

// ── 공통 UI ──────────────────────────────────────────────────────────────────
function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center overflow-y-auto p-3" onClick={onClose}>
      <div className="bg-[#f4f1ec] rounded-xl shadow-xl w-full max-w-5xl my-4" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-[#e4ded3] rounded-xl p-3">
      <h3 className="text-[13px] text-[#5b4a3a] font-semibold border-b border-[#e4ded3] pb-1.5 mb-2.5">{title}</h3>
      {children}
    </div>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className="block text-[11.5px] text-gray-500 mb-1">{label}</label>{children}</div>;
}
function Kpi({ lab, val, valColor, hi }: { lab: string; val: string; valColor?: string; hi?: boolean }) {
  return (
    <div className="rounded-lg p-2 border border-[#e4ded3]" style={{ background: hi ? '#f3ede2' : '#efe9df' }}>
      <div className="text-[10.5px] text-gray-500">{lab}</div>
      <div className="text-[18px] font-extrabold" style={{ color: valColor }}>{val}</div>
    </div>
  );
}
function Row({ l, r, bold, color }: { l: string; r: string; bold?: boolean; color?: string }) {
  return (
    <tr className="border-b border-[#e4ded3]">
      <td className={`py-1 ${bold ? 'font-bold' : ''}`}>{l}</td>
      <td className={`py-1 text-right tabular-nums ${bold ? 'font-bold' : ''}`} style={{ color }}>{r}</td>
    </tr>
  );
}

// ── Admin 편집기 ─────────────────────────────────────────────────────────────
function AdminEditor({ cfg, setCfg, onSave, onReset, msg }: {
  cfg: WeddingCalcSettings; setCfg: (c: WeddingCalcSettings) => void;
  onSave: () => void; onReset: () => void; msg: string;
}) {
  const up = (patch: Partial<WeddingCalcSettings>) => setCfg({ ...cfg, ...patch });
  const N = (v: number, on: (n: number) => void) => <NumInput value={v} onChange={on} w="92px" />;
  const T = (v: string, on: (s: string) => void, w?: string) => (
    <input value={v} onChange={(e) => on(e.target.value)} style={{ width: w }} className="border border-gray-300 rounded px-1.5 py-1 text-xs" />
  );

  return (
    <div className="p-4 space-y-3">
      {/* 가격표 */}
      <Section title="⚙ 가격표 (예식일 기준 자동 적용 · VAT 포함)">
        {cfg.price.map((p, i) => (
          <div key={i} className="flex items-center gap-1.5 mb-1.5 flex-wrap text-[10px] text-gray-500">
            이후 {T(p.from, (v) => { const a = [...cfg.price]; a[i] = { ...p, from: v }; up({ price: a }); }, '92px')}
            A {N(p.A, (v) => { const a = [...cfg.price]; a[i] = { ...p, A: v }; up({ price: a }); })}
            B {N(p.B, (v) => { const a = [...cfg.price]; a[i] = { ...p, B: v }; up({ price: a }); })}
            C {N(p.C, (v) => { const a = [...cfg.price]; a[i] = { ...p, C: v }; up({ price: a }); })}
            F.B {N(p.fB, (v) => { const a = [...cfg.price]; a[i] = { ...p, fB: v }; up({ price: a }); })}
            F.L {N(p.fL, (v) => { const a = [...cfg.price]; a[i] = { ...p, fL: v }; up({ price: a }); })}
            F.G {N(p.fG, (v) => { const a = [...cfg.price]; a[i] = { ...p, fG: v }; up({ price: a }); })}
            <button onClick={() => up({ price: cfg.price.filter((_, j) => j !== i) })} className="text-[#c0392b] bg-[#fbe9e7] border border-[#f0b7ae] rounded px-1.5">×</button>
          </div>
        ))}
        <button onClick={() => up({ price: [...cfg.price, { label: '', from: '2099-01-01', A: 0, B: 0, C: 0, fB: 0, fL: 0, fG: 0 }] })} className="text-xs border border-[#5b4a3a] text-[#5b4a3a] rounded px-2 py-1">+ 기간 추가</button>
      </Section>

      {/* 렌탈 */}
      <Section title="⚙ RENTAL & DIRECTION 패키지">
        <div className="flex items-center gap-2 text-[10px] text-gray-500 mb-2">
          패키지 정상가 {N(cfg.rentList, (v) => up({ rentList: v }))} 특별가(제공) {N(cfg.rentSpecial, (v) => up({ rentSpecial: v }))}
        </div>
        {cfg.rentItems.map((it, i) => (
          <div key={i} className="flex items-center gap-1.5 mb-1">
            {T(it.n, (v) => { const a = [...cfg.rentItems]; a[i] = { ...it, n: v }; up({ rentItems: a }); }, '150px')}
            {T(it.rmk, (v) => { const a = [...cfg.rentItems]; a[i] = { ...it, rmk: v }; up({ rentItems: a }); }, '320px')}
            <button onClick={() => up({ rentItems: cfg.rentItems.filter((_, j) => j !== i) })} className="text-[#c0392b] bg-[#fbe9e7] border border-[#f0b7ae] rounded px-1.5">×</button>
          </div>
        ))}
        <button onClick={() => up({ rentItems: [...cfg.rentItems, { n: '새 항목', rmk: '' }] })} className="text-xs border border-[#5b4a3a] text-[#5b4a3a] rounded px-2 py-1">+ 세부항목</button>
      </Section>

      {/* 옵션 */}
      <Section title="⚙ 옵션 항목 (기본 청구/SVC — 견적별로 바꿀 수 있음)">
        {cfg.optItems.map((it, i) => (
          <div key={i} className="flex items-center gap-1.5 mb-1">
            {T(it.n, (v) => { const a = [...cfg.optItems]; a[i] = { ...it, n: v }; up({ optItems: a }); }, '120px')}
            {N(it.p, (v) => { const a = [...cfg.optItems]; a[i] = { ...it, p: v }; up({ optItems: a }); })}
            {T(it.rmk, (v) => { const a = [...cfg.optItems]; a[i] = { ...it, rmk: v }; up({ optItems: a }); }, '240px')}
            <select value={it.svc ? '1' : '0'} onChange={(e) => { const a = [...cfg.optItems]; a[i] = { ...it, svc: e.target.value === '1' }; up({ optItems: a }); }} className="border border-gray-300 rounded px-1 py-1 text-xs">
              <option value="0">기본 청구</option>
              <option value="1">기본 SVC</option>
            </select>
            <span className="text-[10px] text-gray-400">보증≥</span>{N(it.minG, (v) => { const a = [...cfg.optItems]; a[i] = { ...it, minG: v }; up({ optItems: a }); })}
            <button onClick={() => up({ optItems: cfg.optItems.filter((_, j) => j !== i) })} className="text-[#c0392b] bg-[#fbe9e7] border border-[#f0b7ae] rounded px-1.5">×</button>
          </div>
        ))}
        <button onClick={() => up({ optItems: [...cfg.optItems, { n: '새 옵션', p: 0, rmk: '', minG: 0, svc: false }] })} className="text-xs border border-[#5b4a3a] text-[#5b4a3a] rounded px-2 py-1">+ 옵션</button>
      </Section>

      {/* 고객유형 */}
      <Section title="⚙ 고객유형별 할인 기준">
        {cfg.ctypes.map((c, i) => (
          <div key={i} className="flex items-center gap-1.5 mb-1 text-[10px] text-gray-500">
            {T(c.name, (v) => { const a = [...cfg.ctypes]; a[i] = { ...c, name: v }; up({ ctypes: a }); }, '120px')}
            식대할인% {N(c.mealDisc, (v) => { const a = [...cfg.ctypes]; a[i] = { ...c, mealDisc: v }; up({ ctypes: a }); })}
            <select value={c.flowerUp ? '1' : '0'} onChange={(e) => { const a = [...cfg.ctypes]; a[i] = { ...c, flowerUp: e.target.value === '1' }; up({ ctypes: a }); }} className="border border-gray-300 rounded px-1 py-1 text-xs">
              <option value="1">플라워 업그레이드 적용</option><option value="0">미적용</option>
            </select>
            <button onClick={() => up({ ctypes: cfg.ctypes.filter((_, j) => j !== i) })} className="text-[#c0392b] bg-[#fbe9e7] border border-[#f0b7ae] rounded px-1.5">×</button>
          </div>
        ))}
        <button onClick={() => up({ ctypes: [...cfg.ctypes, { name: '새 유형', mealDisc: 0, flowerUp: false }] })} className="text-xs border border-[#5b4a3a] text-[#5b4a3a] rounded px-2 py-1">+ 유형</button>
      </Section>

      {/* OTHERS */}
      <Section title="⚙ OTHERS / SPECIAL GIFT">
        {cfg.otherItems.map((it, i) => (
          <div key={i} className="flex items-center gap-1.5 mb-1">
            {T(it.n, (v) => { const a = [...cfg.otherItems]; a[i] = { ...it, n: v }; up({ otherItems: a }); }, '150px')}
            {N(it.p, (v) => { const a = [...cfg.otherItems]; a[i] = { ...it, p: v }; up({ otherItems: a }); })}
            {T(it.rmk, (v) => { const a = [...cfg.otherItems]; a[i] = { ...it, rmk: v }; up({ otherItems: a }); }, '220px')}
            <select value={it.svc ? '1' : '0'} onChange={(e) => { const a = [...cfg.otherItems]; a[i] = { ...it, svc: e.target.value === '1' }; up({ otherItems: a }); }} className="border border-gray-300 rounded px-1 py-1 text-xs">
              <option value="1">SVC기본</option><option value="0">유상</option>
            </select>
            <button onClick={() => up({ otherItems: cfg.otherItems.filter((_, j) => j !== i) })} className="text-[#c0392b] bg-[#fbe9e7] border border-[#f0b7ae] rounded px-1.5">×</button>
          </div>
        ))}
        <button onClick={() => up({ otherItems: [...cfg.otherItems, { n: '새 항목', p: 0, rmk: '', svc: true }] })} className="text-xs border border-[#5b4a3a] text-[#5b4a3a] rounded px-2 py-1">+ 항목</button>
      </Section>

      {/* 원가 */}
      <Section title="⚙ 원가 가정 / 배부율">
        <div className="flex items-center gap-2 flex-wrap text-[10px] text-gray-500">
          A식대원가/인 {N(cfg.cost.foodA, (v) => up({ cost: { ...cfg.cost, foodA: v } }))}
          B {N(cfg.cost.foodB, (v) => up({ cost: { ...cfg.cost, foodB: v } }))}
          C {N(cfg.cost.foodC, (v) => up({ cost: { ...cfg.cost, foodC: v } }))}
          외부인건비/인 {N(cfg.cost.extPP, (v) => up({ cost: { ...cfg.cost, extPP: v } }))}
          고정경비 {N(cfg.cost.fixed, (v) => up({ cost: { ...cfg.cost, fixed: v } }))}
          플라워원가율% {N(cfg.cost.flowerCostR, (v) => up({ cost: { ...cfg.cost, flowerCostR: v } }))}
          내부인건비배부% {N(cfg.cost.intBurden, (v) => up({ cost: { ...cfg.cost, intBurden: v } }))}
          공통경비배부% {N(cfg.cost.comBurden, (v) => up({ cost: { ...cfg.cost, comBurden: v } }))}
        </div>
      </Section>

      <div className="flex items-center gap-2">
        <button onClick={onSave} className="bg-[#5b4a3a] text-white rounded-lg px-4 py-2 text-sm font-semibold">💾 기준값 저장 (전 직원 공유)</button>
        <button onClick={onReset} className="border border-[#5b4a3a] text-[#5b4a3a] rounded-lg px-3 py-2 text-sm">기본값 초기화</button>
        <span className="text-xs text-gray-500">{msg}</span>
      </div>
    </div>
  );
}
