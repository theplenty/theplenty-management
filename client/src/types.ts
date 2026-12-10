// 클라이언트 측에서 사용하는 도메인 타입.
// 서버 src/types.ts와 같은 형태를 유지하되, 별도 파일로 둔다 (모노레포 변환 시 공유 가능).

export type Role =
  | 'admin'
  | 'sales_mice'
  | 'sales_wedding'
  | 'banquet'
  | 'kitchen'
  | 'h_kitchen' // 에이치키친 — 뷰어, 고객 DB 접근 불가
  | 'pending'
  | 'disabled';

export type Team =
  | 'sales_mice'
  | 'sales_wedding'
  | 'banquet'
  | 'kitchen'
  | 'h_kitchen'
  | 'admin'
  | null;

export interface User {
  id: string;
  email: string;
  name: string;
  picture?: string | null;
  role: Role;
  team: Team;
  created_at: string;
  updated_at: string;
}

export type CustomerType = 'MICE' | 'WEDDING';
// TEN 은 2026-05-14 정책 변경으로 제거 — 기존 TEN 데이터는 INQ 로 자동 마이그레이션.
export type EventStatus =
  | 'INQ'
  | 'DEF'
  | 'LOS'
  | '상담취소'
  | '미팅'
  | '미팅취소'
  | '시식';

// ===== MICE 고객 (multi-inquiry) =====
export type MiceCategory = '기업' | '학회' | '공공기관' | '학교' | '병원' | '대행사' | '기타';
/**
 * MICE 문의 진행상황 — 3분류.
 *
 * 고객정보는 '이 업체가 언제 무슨 문의를 했나' 를 쌓아두는 통화 이력 모음이다.
 * 그래서 이 값이 답할 것은 **그 문의가 어떻게 끝났는지** 하나뿐이다.
 * 어디까지 갔는지(견적서·계약서·회신·계약금)는 체크 4종이 문의 건별로 따로 들고 있다.
 * 코드값 DEF/LOS 는 행사 상태와 맞추려 그대로 두고, 화면에는 확정/취소로 보인다.
 */
export type MiceInquiryStatus = '문의' | '입금확인중' | 'DEF' | 'LOS' | 'DB수집';

/** 옛 값(단순문의·INQ·TEN) → 3분류. 아직 안 옮겨진 데이터도 화면에서 바로 읽히게 한다.
 *  'DB수집' 은 통화 없이 DB 만 모은 건 — 문의가 아니라서 인콜/아웃콜·신규유입 집계에서 뺀다 (2026-09-11). */
export function normalizeMiceStatus(s: string | null | undefined): MiceInquiryStatus {
  return s === 'DEF' ? 'DEF' : s === 'LOS' ? 'LOS' : s === '입금확인중' ? '입금확인중' : s === 'DB수집' ? 'DB수집' : '문의';
}

/** 3분류 집계용 그룹 — 입금확인중은 아직 확정 전(입금 미확인)이라 진행 중(문의 계열)으로 묶는다. */
export function miceStatusGroup(s: string | null | undefined): '문의' | 'DEF' | 'LOS' {
  const n = normalizeMiceStatus(s);
  // DB수집 은 집계 대상이 아니라 그룹이 따로 없다 — 집계 쪽은 isDbCollect() 로 먼저 걸러내고, 여기서는 문의 계열로 접는다.
  return n === '입금확인중' || n === 'DB수집' ? '문의' : n;
}

/** 화면에 쓰는 한글 라벨 */
export function miceStatusLabel(s: string | null | undefined): string {
  const n = normalizeMiceStatus(s);
  return n === 'DEF' ? '확정' : n === 'LOS' ? '취소' : n === '입금확인중' ? '입금확인중' : n === 'DB수집' ? 'DB수집' : '문의';
}

export interface MiceContact {
  id: string;
  name: string;
  email: string;
  phone: string;
}

// 유입 채널 — 인콜(고객이 먼저 문의) vs 아웃콜(우리가 먼저 제안) vs DB(통화 없이 DB 수집만)
// DB 는 통화가 아니라서 인콜/아웃콜 대시보드에 안 잡히고, 진행상황은 항상 'DB수집' 으로 고정된다.
export type MiceInquiryChannel = 'INCALL' | 'OUTCALL' | 'DB';
export const MICE_INQUIRY_CHANNEL_LABEL: Record<MiceInquiryChannel, string> = {
  INCALL: '인콜 (고객 문의)',
  OUTCALL: '아웃콜 (영업 제안)',
  DB: 'DB 수집 (통화 아님)',
};
/** DB 수집 건인가 — 채널과 진행상황 어느 쪽으로 저장돼 있어도 같은 답이 나오게 둘 다 본다. */
export function isDbCollect(inq: { inquiry_channel?: string | null; progress_status?: string | null }): boolean {
  return inq.inquiry_channel === 'DB' || inq.progress_status === 'DB수집';
}

export interface MiceInquiry {
  id: string;
  progress_status: MiceInquiryStatus;
  inquiry_channel: MiceInquiryChannel;
  contacts: MiceContact[];
  call_date: string | null;
  inquiry_event_date_text: string;
  // 작성자: 최초 등록자 (변경 불가)
  created_by_id: string;
  created_by_name: string;
  // 담당자: 실제 고객을 관리하는 세일즈 (작성자와 별개)
  assigned_manager_id: string;
  assigned_manager_name: string;
  created_at: string;

  // ===== 콜 트래커 (문의 트래커 흡수) =====
  // 세일즈팀이 매일 보는 건 메모보다 이 네 개 체크와 콜백 기한이다.
  /** 콜백 예정일 — 등록 +7일 자동, 수정 가능 */
  callback_due?: string | null;
  /** @deprecated 옛 '재통화 예정일'. callback_due 한 칸으로 합쳤고 저장 시 흡수된다. 읽기 호환용. */
  callback_at?: string | null;
  quote_sent?: boolean;
  contract_sent?: boolean;
  contract_replied?: boolean;
  deposit_paid?: boolean;
  /** 견적서·회신·계약금 3개가 모두 체크된 순간 자동 기록 */
  confirmed_at?: string | null;
  /** 진행상황이 바뀐 시각 (서버 기록) — 주간/월간 '새로 DEF/LOS 된 건' 집계용. 2026-10 이전 건은 null */
  status_changed_at?: string | null;
  /** 체크를 켠 시각 (서버가 기록·관리, 클라이언트는 읽기만) — 월별 활동 집계용 */
  quote_sent_at?: string | null;
  contract_sent_at?: string | null;
  contract_replied_at?: string | null;
  deposit_paid_at?: string | null;

  /**
   * 계약금 금액 — 플렌티는 **계약금 = 가톨릭대 대관료** 구조라, 이 값이 연결된 행사의
   * 매출탭 '가톨릭대관료'(gateway_fee)로 흘러간다. (S2)
   */
  deposit_amount?: number | null;
  /** 입금 상세 (S2-2) — 매출탭 가톨릭대관료 블록의 원본이 문의로 옮겨왔다. 여기서 쓰고 행사는 읽기만. */
  deposit_depositor?: string;              // 입금자명
  deposit_date?: string | null;            // 입금일자 (YYYY-MM-DD)
  invoice_type?: string;                   // 계산서 발행 (세금계산서/현금영수증)
  invoice_issue_status?: string;           // 계산서 발행상태 (가톨릭요청/발행완료)
  tax_invoice_issue_date?: string | null;  // 세금계산서 발행일자


  /** 이 문의가 성사된 실제 행사. 연결·해제는 전용 API 한 곳에서만 다룬다(양쪽 필드 동기화 보장). */
  linked_event_id?: string | null;
  linked_at?: string | null;
  linked_by_name?: string;

  /** 계약금 → 행사 매출 자동 반영 스탬프. 반영 금액을 남겨 행사에서 나중에 바뀌었는지 비교한다. */
  revenue_pushed_at?: string | null;
  revenue_pushed_amount?: number | null;
  /** 마지막으로 행사에 밀어낸 값들의 지문 — 같으면 재반영 생략 */
  revenue_pushed_fp?: string | null;
  /** "더 이상 콜백 안 함" 으로 사람이 닫은 시각. 확정/취소는 이 값 없이도 자동으로 종료 취급. */
  callback_done_at?: string | null;
  /** 이 문의 건의 통화·협상 메모 (고객 전반 메모와 별개) */
  note?: string;
}

export interface MiceCustomer {
  id: string;
  customer_type: 'MICE';
  mice_category: MiceCategory;
  organization_name: string;
  official_phone: string;
  official_email: string;
  official_website: string;
  inquiries: MiceInquiry[];
  memo: string;
  created_at: string;
  updated_at: string;
  last_modified_by_id?: string;
  last_modified_by_name?: string;
  last_modified_at?: string;
  // 휴지통 (soft delete)
  deleted_at?: string | null;
  deleted_by_id?: string | null;
  deleted_by_name?: string | null;
}

// ===== WEDDING 고객 =====
// TEN 은 2026-08-25 제거 — 기존 데이터는 서버 migrate 에서 INQ(가예약)로 접힌다.
export type WeddingProgressStatus =
  | '신규문의'
  | '상담'
  | '상담취소'
  | 'INQ'
  | 'DEF'
  | 'LOS';

export type WeddingSource =
  | '가톨릭동문(교직원, 관계자)'
  | '성모병원(의사 및 간호사)'
  | '컨설팅'
  | '워크인';

// 유입 세부경로(마케팅 채널). 2026-10-08 엑셀로 들어온 값에 맞춰 정리 —
// '네이버' 는 '네이버검색' 으로 합쳤고(대표님 결정), 네이버블로그·기타를 옵션에 올렸다.
export type WeddingSourceDetail =
  | '컨설팅'
  | 'CTalk'
  | '인스타그램'
  | '네이버검색'
  | '네이버블로그'
  | 'AI검색'
  | '지인추천'
  | '기타';

export interface WeddingEventInquiry {
  id: string;
  wedding_datetime: string | null;
  guaranteed_guest_count: number | null;
  estimate_amount: string; // "70,000,000" 같은 쉼표 포함 형태로 저장
  estimate_detail: string;
  visit_consultation_comment: string;
  assigned_manager_id: string;
  assigned_manager_name: string;
  created_at: string;
  // ===== 계약금 (= 가톨릭대 대관료, 웨딩은 154만원 정액) — 2026-08-25 =====
  // 이 후보가 '가예약된 그 날짜' 가 되면 계약금이 붙는다. 원본은 여기(고객정보)이고
  // 행사 매출탭은 읽기 전용 거울이다. INQ 부터 입력하며 DEF 이후에도 계속 보인다.
  linked_event_id?: string | null; // 미러 대상 행사 (후보 날짜로 자동 매칭, 다르면 직접 지정)
  deposit_amount?: number | null;
  deposit_paid?: boolean; // 입금 확인 — 켜지면 진행단계·행사가 DEF 로 전환된다
  deposit_paid_at?: string | null;
  deposit_depositor?: string;
  deposit_date?: string | null;
  invoice_type?: string; // 세금계산서 | 현금영수증
  invoice_issue_status?: string; // 가톨릭요청 | 발행완료
  tax_invoice_issue_date?: string | null;
  revenue_pushed_at?: string | null;
  revenue_pushed_amount?: number | null;
  revenue_pushed_fp?: string; // 같은 값 재반영·로그 중복 방지 지문
  // 마진계산기 입력 전체를 JSON 직렬화 (재오픈 복원용)
  calc_payload?: string;
}

export interface WeddingCustomer {
  id: string;
  customer_type: 'WEDDING';
  wedding_event_name: string;
  progress_status: WeddingProgressStatus;
  inquiry_date: string | null;
  desired_consultation_date: string | null;
  first_inform_comment: string;
  groom_name: string;
  groom_phone: string;
  groom_email: string;
  bride_name: string;
  bride_phone: string;
  bride_email: string;
  competing_venues: string;
  desired_budget: string;
  source: WeddingSource | '';
  source_detail: WeddingSourceDetail | '';
  search_keyword: string; // 마케팅 검색어 (자유 입력 + 기존 이력 자동완성)
  event_inquiries: WeddingEventInquiry[];
  /**
   * 진행단계를 행사 상태와 **일부러 다르게** 지정한 흔적 (W2).
   * 예: 그 날짜는 놓쳐 행사는 LOS 지만 다른 날짜로 재상담 중이라 고객은 '상담' 으로 둔 경우.
   * 값이 있으면 화면에 "행사와 다름 · 수동 지정" 배지가 붙는다. 조용한 불일치를 막기 위한 것.
   */
  stage_manual_at?: string | null;
  stage_manual_by_name?: string;
  memo: string;
  created_at: string;
  updated_at: string;
  last_modified_by_id?: string;
  last_modified_by_name?: string;
  last_modified_at?: string;
  // 휴지통 (soft delete)
  deleted_at?: string | null;
  deleted_by_id?: string | null;
  deleted_by_name?: string | null;
}

// ===== 변경 이력 =====
export type ChangeLogEntityType =
  | 'mice_customer'
  | 'wedding_customer'
  | 'event'
  | 'collaboration_request';
export type ChangeLogAction = 'create' | 'update' | 'delete';

// ===== 외부 클라이언트용 API 키 =====
export type ApiKeyScope = 'all' | 'summary' | 'wedding' | 'mice';

export const API_KEY_SCOPE_DESC: Record<ApiKeyScope, string> = {
  all: '전체 — 모든 행사 + 전체 디테일',
  summary: '종류만 — 행사 종류·시간·홀만 (행사명/고객 미노출)',
  wedding: 'WEDDING 만 + 전체 디테일',
  mice: 'MICE 만 + 전체 디테일',
};

// 관리자 화면용 — 평문 token 은 발급 직후 한 번만 노출되므로 별도 필드.
export interface ApiKeySafe {
  id: string;
  label: string;
  masked_token: string;
  scope: ApiKeyScope;
  created_by_id: string;
  created_by_name: string;
  created_at: string;
  last_used_at: string | null;
  active: boolean;
}

export interface ChangeLogChange {
  field: string;
  before: string;
  after: string;
}

export interface ChangeLog {
  id: string;
  entity_type: ChangeLogEntityType;
  entity_id: string;
  action: ChangeLogAction;
  summary: string;
  // 옛 레코드는 없을 수 있음 — 펼치기 UI에서 fallback 처리
  changes?: ChangeLogChange[];
  changed_by_id: string;
  changed_by_name: string;
  changed_at: string;
}

// 활성 사용자 목록 응답 (드롭다운용 — 최소 정보)
export interface ActiveUserOption {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export const ROLE_LABEL: Record<Role, string> = {
  admin: '관리자',
  sales_mice: '기업세일즈(MICE)',
  sales_wedding: '웨딩세일즈(WEDDING)',
  banquet: '연회팀',
  kitchen: '주방팀',
  h_kitchen: '에이치키친',
  pending: '권한대기',
  disabled: '비활성',
};

export const STATUS_DESC: Record<EventStatus, string> = {
  INQ: 'INQ — 문의/견적',
  DEF: 'DEF — 확정',
  LOS: 'LOS — 취소',
  상담취소: '상담취소',
  미팅: '미팅',
  미팅취소: '미팅취소',
  시식: '시식',
};

// 상담취소·미팅취소 — LOS 와 동일하게 줄긋기 + 흐림 처리.
export const CANCELLED_STATUSES: EventStatus[] = ['LOS', '상담취소', '미팅취소'];
export function isCancelledStatus(s: EventStatus): boolean {
  return CANCELLED_STATUSES.includes(s);
}

// WEDDING 고객 진행상황 중 캘린더에 "취소" 로 반영되어야 하는 상태.
// 상담취소 = 상담 자체 취소, LOS = 딜 자체 lost (역시 상담 진행 안 됨).
export const CANCELLED_WEDDING_PROGRESS: WeddingProgressStatus[] = ['상담취소', 'LOS'];
export function isCancelledWeddingProgress(s: WeddingProgressStatus): boolean {
  return CANCELLED_WEDDING_PROGRESS.includes(s);
}

// MICE 문의 진행상황 — 이 문의가 어떻게 끝났는지 3가지로만.
export const MICE_INQUIRY_STATUS_OPTIONS: MiceInquiryStatus[] = ['문의', '입금확인중', 'DEF', 'LOS'];

export const MICE_INQUIRY_STATUS_DESC: Record<MiceInquiryStatus, string> = {
  문의: '문의 — 문의·상담에서 그침 (진행 중 포함)',
  입금확인중: '입금확인중 — 계약서 날인 완료, 계약금 입금 확인 대기',
  DEF: '확정 — 계약서 및 계약금 납부 완료',
  LOS: '취소 — 진행하다 드랍됨',
  DB수집: 'DB수집 — 통화 없이 DB 만 확보 (인콜/아웃콜 집계 제외)',
};

// WEDDING 진행단계 (TEN 은 2026-08-25 폐기 — INQ 로 흡수)
export const WEDDING_PROGRESS_OPTIONS: WeddingProgressStatus[] = [
  '신규문의',
  '상담',
  '상담취소',
  'INQ',
  'DEF',
  'LOS',
];

export const WEDDING_SOURCE_OPTIONS: WeddingSource[] = [
  '가톨릭동문(교직원, 관계자)',
  '성모병원(의사 및 간호사)',
  '컨설팅',
  '워크인',
];

export const WEDDING_SOURCE_DETAIL_OPTIONS: WeddingSourceDetail[] = [
  '컨설팅',
  'CTalk',
  '인스타그램',
  '네이버검색',
  '네이버블로그',
  'AI검색', // ChatGPT·Gemini 등 AI 답변을 보고 찾아온 고객 (2026-12-10 대표님)
  '지인추천',
  '기타',
];

/**
 * 옛 값·엑셀 값 → 현재 옵션. 모르는 값은 '' (대시보드에서 '미분류').
 * 저장되는 모든 경로(등록·수정·엑셀 가져오기)가 이걸 거쳐야 대시보드 표와 입력창 옵션이 같아진다.
 */
export function normalizeWeddingSourceDetail(v: unknown): WeddingSourceDetail | '' {
  const raw = String(v ?? '').trim();
  if (!raw) return '';
  const key = raw.replace(/\s+/g, '').toLowerCase();
  const alias: Record<string, WeddingSourceDetail | ''> = {
    네이버: '네이버검색',
    네이버검색: '네이버검색',
    블로그: '네이버블로그',
    네이버블로그: '네이버블로그',
    ai검색: 'AI검색',
    ai: 'AI검색',
    chatgpt: 'AI검색',
    챗gpt: 'AI검색',
    gpt: 'AI검색',
    gemini: 'AI검색',
    제미나이: 'AI검색',
    인스타: '인스타그램',
    인스타그램: '인스타그램',
    ctalk: 'CTalk',
    씨톡: 'CTalk',
    컨설팅: '컨설팅',
    지인추천: '지인추천',
    지인: '지인추천',
    기타: '기타',
    선택안함: '',
    미분류: '',
  };
  return alias[key] ?? '';
}

export const STATUS_BG: Record<EventStatus, string> = {
  INQ: 'bg-status-inq text-white',
  DEF: 'bg-status-def text-white',
  LOS: 'bg-status-los text-white',
  상담취소: 'bg-status-los text-white',
  미팅: 'bg-blue-500 text-white',
  미팅취소: 'bg-status-los text-white',
  시식: 'bg-orange-500 text-white',
};

export const MICE_CATEGORIES: MiceCategory[] = [
  '기업',
  '학회',
  '공공기관',
  '학교',
  '병원',
  '대행사',
  '기타',
];

export const EVENT_STATUS_OPTIONS: EventStatus[] = [
  'INQ',
  'DEF',
  'LOS',
  '상담취소',
  '미팅',
  '미팅취소',
  '시식',
];

// ===== 행사 도메인 =====

export type UsageType = 'AD' | 'AH' | 'HA' | 'HH';

export const USAGE_TYPE_DESC: Record<UsageType, string> = {
  AD: 'AD — 전칸 종일',
  AH: 'AH — 전칸 반일',
  HA: 'HA — 반칸 종일',
  HH: 'HH — 반칸 반일',
};

export const USAGE_TYPE_OPTIONS: UsageType[] = ['AD', 'AH', 'HA', 'HH'];

export type Hall =
  | 'Hall A+B'
  | 'Hall A'
  | 'Hall B'
  | 'Leaf Room'
  | 'Ivy Room'
  | 'Petal Room'
  | '로비'
  | 'CAFE';

export const HALL_OPTIONS: Hall[] = [
  'Hall A+B',
  'Hall A',
  'Hall B',
  'Leaf Room',
  'Ivy Room',
  'Petal Room',
  '로비',
  'CAFE',
];

export type MenuName =
  | 'A set'
  | 'B set'
  | 'C set'
  | 'D set'
  | 'Korean Lunch Box'
  | 'Chinese Lunch Box'
  | 'Coffee Break'
  | 'Dessert Plate(M)'
  | 'Dessert Plate(L)'
  | 'Rice Cake Plate'
  | '웨딩국수';

export const MENU_OPTIONS: MenuName[] = [
  'A set',
  'B set',
  'C set',
  'D set',
  'Korean Lunch Box',
  'Chinese Lunch Box',
  'Coffee Break',
  'Dessert Plate(M)',
  'Dessert Plate(L)',
  'Rice Cake Plate',
  '웨딩국수',
];

// menuModeOf — 메뉴 이름으로 입력 모드 결정.
// 메뉴 마스터 도입 전 하드코딩 레거시 호환용. 마스터가 있으면 Menu.mode 우선 사용.
export function menuModeOf(name: string): MenuMode {
  if (name === 'Coffee Break' || name.toLowerCase().includes('coffee break')) return 'coffee';
  if (
    name === 'Dessert Plate(M)' ||
    name === 'Dessert Plate(L)' ||
    name === 'Rice Cake Plate' ||
    name === '웨딩국수' ||
    name.includes('Dessert') ||
    name.includes('디저트')
  )
    return 'qty';
  return 'set';
}

export interface FoodItem {
  id: string;
  event_id: string;
  menu_name: string; // 메뉴 마스터 name_ko 참조 (자유 문자열)
  // set/lunchbox 메뉴 — 계약 시점과 행사 직전 확정 시점을 분리하여 인원/식수 변화를 추적
  gtd_contract: number | null;
  exp_contract: number | null;
  gtd_final: number | null;
  exp_final: number | null;
  time_label: string;
  service_time: string;
  quantity: number | null;
  memo: string;
  /** 구매 시스템 메뉴 코드 (S1). 비어 있으면 메뉴명·행사 구분으로 자동 판정 — 직접 지정할 때만 저장 */
  menu_code?: string | null;
  /** 이 메뉴의 실제 인원 — 한 행사에 세트가 2개 이상일 때만 (그 외엔 행사리뷰 실제 식사 인원을 쓴다) */
  actual_count?: number | null;
}

export interface Event {
  id: string;
  event_type: CustomerType;
  created_by: string;
  created_by_name: string;
  status: EventStatus;
  usage_type: UsageType | null;
  halls: Hall[];
  start_datetime: string;
  end_datetime: string;
  event_name: string;
  seats: number | null;
  food_gtd_contract: number | null;
  food_exp_contract: number | null;
  food_gtd_final: number | null;
  food_exp_final: number | null;
  // 내부 운영 참고용 메모
  memo: string;
  // 담당자 — MICE: 직접 선택 / WEDDING: 연결된 고객에서 자동 채움
  assigned_manager_id: string;
  assigned_manager_name: string;
  created_at: string;
  updated_at: string;
  // 휴지통 (soft delete) — 부모 행사만 soft delete. 자식은 그대로 남음.
  deleted_at?: string | null;
  deleted_by_id?: string | null;
  deleted_by_name?: string | null;
  // 매출 관련 필드
  contract_amount?: number | null;
  sales_total_amount?: number | null;
  discount_rate?: number | null;
  discount_reason?: string;
  contract_date?: string | null;
  gateway_fee?: number | null;
  source_customer_id?: string | null;
  source_inquiry_id?: string | null;
  // BEO(행사 운영 지시서) — 자동 시드 + 담당자 수동 편집 결과를 JSON 직렬화해 보관.
  beo_payload?: string;
}

// ===== 휴지통 =====
export type TrashType = 'wedding' | 'mice' | 'event';

export interface TrashItem {
  type: TrashType;
  id: string;
  label: string;
  detail: string;
  deleted_at: string;
  deleted_by_id: string | null;
  deleted_by_name: string | null;
}

export const TRASH_TYPE_LABEL: Record<TrashType, string> = {
  wedding: 'WEDDING 고객',
  mice: 'MICE 고객',
  event: '행사',
};

// 캘린더 목록 응답에 포함되는 확장 타입 (invoice는 대시보드 매출 집계용)
export interface EventWithFood extends Event {
  food_items: FoodItem[];
  invoice?: Invoice | null;
}

// ===== 행사-고객 연결 =====
export type CustomerRole = '주최사' | '대행사' | '협력사' | '회계 담당' | '기타';
export const CUSTOMER_ROLE_OPTIONS: CustomerRole[] = [
  '주최사',
  '대행사',
  '협력사',
  '회계 담당',
  '기타',
];

export interface EventCustomerLink {
  id: string;
  event_id: string;
  customer_id: string;
  customer_role: CustomerRole;
  is_contact_point: boolean;
  contact_point_contact_id: string;
}

// ===== INVOICE / 행사취소 =====
export type PaymentStatus = '고객요청' | '입금완료' | '총무팀협의-면제대상' | '';
export type InvoiceType = '세금계산서' | '현금영수증' | '';
export type InvoiceIssueStatus = '가톨릭요청' | '발행완료' | '';
export type CatholicRefundStatus = '가톨릭요청' | '환불완료' | '';

export const PAYMENT_STATUS_OPTIONS: PaymentStatus[] = [
  '',
  '고객요청',
  '입금완료',
  '총무팀협의-면제대상',
];
export const INVOICE_TYPE_OPTIONS: InvoiceType[] = ['', '세금계산서', '현금영수증'];
export const INVOICE_ISSUE_STATUS_OPTIONS: InvoiceIssueStatus[] = ['', '가톨릭요청', '발행완료'];
export const CATHOLIC_REFUND_STATUS_OPTIONS: CatholicRefundStatus[] = [
  '',
  '가톨릭요청',
  '환불완료',
];

export interface Invoice {
  id: string;
  event_id: string;
  payment_status: PaymentStatus;
  invoice_type: InvoiceType;
  invoice_issue_status: InvoiceIssueStatus;
  payment_amount: number | null;
  payment_date: string | null;
  tax_invoice_issue_date: string | null;
  depositor_name: string;
}

export interface Cancellation {
  id: string;
  event_id: string;
  cancel_requested_at: string | null;
  cancel_reason: string;
  plenty_cancel_fee: number | null;
  plenty_cancel_fee_paid_at: string | null;
  catholic_rental_refund_status: CatholicRefundStatus;
}

export const STATUS_HEX: Record<EventStatus, string> = {
  INQ: '#9ca3af', // gray
  DEF: '#22c55e', // green
  LOS: '#000000', // black — 취소 계열은 모두 블랙 (strikethrough 로 구분)
  상담취소: '#000000', // black
  미팅: '#3b82f6', // blue
  미팅취소: '#000000', // black
  시식: '#f97316', // orange
};

// ===== 첨부파일 =====
// final_invoice: 행사 종료 후 최종 INVOICE — 행사리뷰에서 업로드 대상
export type EventFileType = 'estimate' | 'contract' | 'beo' | 'final_invoice' | 'other';

export const EVENT_FILE_TYPE_LABEL: Record<EventFileType, string> = {
  estimate: '견적서',
  contract: '계약서',
  beo: 'BEO',
  final_invoice: '최종 INVOICE',
  other: '기타',
};

export interface EventFile {
  id: string;
  event_id: string;
  file_type: EventFileType;
  file_name: string;
  file_url: string;
  uploaded_by: string;
  uploaded_at: string;
}

// ===== 행사 리뷰 =====
export interface EventReview {
  id: string;
  event_id: string;
  banquet_manager: string;
  actual_meal_count: number | null;
  paid_meal_count: number | null;
  additional_sales: string;
  system_issues: string;
  event_special_notes: string;
  flower_issues: string;
  next_event_feedback: string;
  general_comment: string;
  final_revenue: number | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

// ===== 메뉴 마스터 =====
export type MenuCategory = '전식' | '주식' | '후식' | '음료' | '주류' | '패키지';

// 식음 항목 입력 모드
//   set    : GTD/EXP 인원 (계약·확정) — 세트·뷔페 등 기본값
//   coffee : 시간 라벨 + 서비스 시간 + 수량 — 커피 브레이크
//   qty    : 단순 수량 — 디저트 플레이트·떡 등
export type MenuMode = 'set' | 'coffee' | 'qty';

export const MENU_MODE_LABEL: Record<MenuMode, string> = {
  set: 'GTD/EXP 인원 (세트)',
  coffee: '시간·수량 (커피 브레이크)',
  qty: '단순 수량 (디저트·떡)',
};

export const MENU_CATEGORIES: MenuCategory[] = ['전식', '주식', '후식', '음료', '주류', '패키지'];

export const MENU_CATEGORY_LABEL: Record<MenuCategory, string> = {
  전식: '전식 (Starter)',
  주식: '주식 (Main)',
  후식: '후식 (Dessert)',
  음료: '음료 (Beverage)',
  주류: '주류 (Alcohol)',
  패키지: '패키지 (Package)',
};

// 카테고리별 배지 색상 (Tailwind)
export const MENU_CATEGORY_COLOR: Record<MenuCategory, string> = {
  전식: 'bg-yellow-100 text-yellow-800',
  주식: 'bg-blue-100 text-blue-800',
  후식: 'bg-pink-100 text-pink-800',
  음료: 'bg-cyan-100 text-cyan-800',
  주류: 'bg-purple-100 text-purple-800',
  패키지: 'bg-green-100 text-green-800',
};

// 메뉴 코스별 식자재 원가 구성 항목 (BOM)
export interface MenuDetail {
  id: string;
  dish_name: string;           // 식재료명
  quantity: string;            // 수량 (표시용 문자열)
  unit: string;                // 단위 (G, ML, EA …)
  unit_price: number | null;   // 단가 (원/단위)
  portion_cost: number | null; // 부분 원가 (원, VAT 제외)
  // 배치 1회가 만드는 인분수. 소스·육수·드레싱처럼 대량 조리분을 한꺼번에 입력했을 때
  // 1인분 환산용. effectivePortionCost = portion_cost / (batch_yield ?? 1).
  // null/미입력이면 1 (portion_cost가 이미 1인분 기준).
  batch_yield?: number | null;
  notes: string;               // 비고
}

// BOM 항목의 1인분 환산 원가 (배치 입력분을 batch_yield로 나눔).
// 편집 중 문자열로 들어올 수 있어 Number()로 강제 변환한다.
export function effectivePortionCost(d: { portion_cost: number | null; batch_yield?: number | null }): number {
  const pc = Number(d.portion_cost) || 0;
  const by = Number(d.batch_yield);
  return pc / (by && by > 0 ? by : 1);
}

// 기업(MICE) / 웨딩(WEDDING) 구분 — 행사 유형과 매칭
export type MenuEventType = 'MICE' | 'WEDDING';

// 담당 부서 — 주방(식음 요리) / 연회(음료·서비스)
export type MenuDept = '주방' | '연회';

export interface Menu {
  id: string;
  // 메뉴명 — MENU_OPTIONS 중 하나 (A set, Coffee Break 등)
  name_ko: string;
  // 코스 카테고리 — 자유 입력 (Appetizer, Soup, Main, Dessert 등)
  category: string;
  // 기업(MICE) / 웨딩(WEDDING) 구분
  event_type: MenuEventType;
  // 담당 부서 — 미설정 시 마이그레이션이 '주방'으로 백필
  dept: MenuDept;
  mode: MenuMode;
  serving_size_default: number;
  list_price: number | null;
  is_active: boolean;
  notes: string;
  // 인보이스 표기명 alias — 실제 인보이스 Description과 name_ko가 다를 때 매핑용
  // 예: name_ko='A set', invoice_labels=['Dinner -Western Set A', 'Western Set A']
  invoice_labels?: string[];
  // BOM: 코스별 식자재 원가 구성
  details?: MenuDetail[];
  created_at: string;
  updated_at: string;
}

// ===== 협업요청서 (Collaboration Request) =====
export type CollabTeam = 'kitchen' | 'banquet';

export type CollabDeviation =
  | '메뉴/식자재'
  | '음주류'
  | '인력/외주'
  | '운영 시간'
  | '공간 세팅'
  | '기타';

export const COLLAB_DEVIATIONS: CollabDeviation[] = [
  '메뉴/식자재',
  '음주류',
  '인력/외주',
  '운영 시간',
  '공간 세팅',
  '기타',
];

export type CollabReplyResult = '가능' | '조건부 가능' | '불가';
export type CollabDecision = '진행' | '조건부진행' | '진행안함';
export type CollabStatus = '회신대기' | '회신완료' | CollabDecision;

export const COLLAB_TEAM_LABEL: Record<CollabTeam, string> = {
  kitchen: '주방',
  banquet: '연회',
};

export interface CollaborationReply {
  team: CollabTeam;
  result: CollabReplyResult | null;
  added_cost: number | null;
  added_cost_memo: string;
  condition_or_reject_reason: string;
  alternative: string;
  replied_by_id: string;
  replied_by_name: string;
  replied_at: string | null;
}

export interface CollaborationRequest {
  id: string;
  event_id: string;
  created_by_id: string;
  created_by_name: string;
  created_by_role: Role;
  created_at: string;
  // 작성 시점에 복사 저장된 값 (감사용 스냅샷)
  customer_event_name: string;
  event_date: string | null;
  // 연결된 행사의 현재 값 — 서버가 조인해서 채워준다. 표시는 이쪽을 우선한다.
  live_event_name?: string | null;
  live_event_date?: string | null;
  event_out_of_sync?: boolean;
  customer_request: string;
  deviations: CollabDeviation[];
  deviation_other: string;
  expected_revenue: number | null;
  expected_revenue_memo: string;
  target_teams: CollabTeam[];
  sales_comment: string;
  replies: CollaborationReply[];
  decision: CollabDecision | null;
  decided_margin: number | null;
  decision_comment: string;
  decided_by_id: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  status: CollabStatus;
  reply_due_at: string;
  updated_at: string;
}

// ===== 영업 목표 (Forecasting) =====
export interface SalesTarget {
  id: string;
  year: number;
  month: number;
  wedding_event_count_forecast: number | null;
  mice_event_count_forecast: number | null;
  total_event_count_forecast: number | null;
  wedding_revenue_forecast: number | null;
  mice_revenue_forecast: number | null;
  total_revenue_forecast: number | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

// ===== 매출 항목 마스터 (Revenue Items) =====
export type RevenueCategory = '공간' | '식음' | '장비' | '장식' | '기타';

export interface RevenueItem {
  id: string;
  code: string;
  name_ko: string;
  category: RevenueCategory;
  default_account: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ===== 행사별 세부 매출 라인 =====
export interface EventRevenueLine {
  id: string;
  event_id: string;
  revenue_item_id: string;
  amount: number | null;
  note: string;
  /** 매출 부서 덮어쓰기 (S1). 비어 있으면 항목 기본값 — 컨벤션_주방 · 컨벤션_홀 · 비식음 */
  dept?: string | null;
  created_at: string;
  updated_at: string;
}

// ===== 결제 매핑 (Payments) =====
export type PaymentType = 'deposit' | 'balance' | 'contract' | 'additional' | 'refund';
export type PaymentMethod = 'card' | 'transfer' | 'cash' | 'other';
export type CardCompany =
  | 'hyundai' | 'samsung' | 'shinhan' | 'kb' | 'lotte'
  | 'bc' | 'woori' | 'hana' | 'other';

export const PAYMENT_TYPE_LABEL: Record<PaymentType, string> = {
  deposit: '선금',
  balance: '잔금',
  contract: '계약금',
  additional: '추가',
  refund: '환불',
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  card: '카드',
  transfer: '계좌이체',
  cash: '현금',
  other: '기타',
};

export const CARD_COMPANY_LABEL: Record<CardCompany, string> = {
  hyundai: '현대카드',
  samsung: '삼성카드',
  shinhan: '신한카드',
  kb: 'KB국민카드',
  lotte: '롯데카드',
  bc: 'BC카드',
  woori: '우리카드',
  hana: '하나카드',
  other: '기타카드',
};

// 카드사별 영업일 기준 입금 소요일
export const CARD_DEPOSIT_DAYS: Record<CardCompany, number> = {
  hyundai: 3, samsung: 3, shinhan: 2, kb: 3,
  lotte: 3, bc: 2, woori: 2, hana: 2, other: 3,
};

export const PAYMENT_TYPE_OPTIONS: PaymentType[] = ['contract', 'deposit', 'balance', 'additional', 'refund'];
export const PAYMENT_METHOD_OPTIONS: PaymentMethod[] = ['card', 'transfer', 'cash', 'other'];
export const CARD_COMPANY_OPTIONS: CardCompany[] = ['hyundai', 'samsung', 'shinhan', 'kb', 'lotte', 'bc', 'woori', 'hana', 'other'];

export interface Payment {
  id: string;
  event_id: string;
  payment_type: PaymentType;
  amount: number;
  paid_at: string;
  method: PaymentMethod;
  card_company?: CardCompany;
  approval_no?: string;
  business_name?: string;
  bank_deposit_date?: string;
  bank_deposit_amount?: number;
  note?: string;
  reconciled_at?: string;
  reconciled_by?: string;
  created_at: string;
  updated_at: string;
}

// ===== 캘린더 공유 =====
export interface CalendarShare {
  id: string;
  token: string;
  year: number;
  month: number;
  label: string;
  created_by: string;
  created_at: string;
  event_type_filter: 'ALL' | 'MICE' | 'WEDDING';
}

// ===== 웨딩 고객 랜딩 (가예약 고객용 공개 링크) =====
export type WeddingPriorityKey =
  | 'space' | 'food' | 'access' | 'flower' | 'private' | 'parents' | 'budget' | 'photo';

// 체크 항목 → 랜딩 노출용 다듬어진 문구 (직원 화면·공개 페이지 공용)
export const WEDDING_PRIORITY_LABEL: Record<WeddingPriorityKey, string> = {
  space: '공간 중시',
  food: '음식 중시',
  access: '교통 중시',
  flower: '플라워 중시',
  private: '프라이빗 진행 중시',
  parents: '부모님 의견 중시',
  budget: '예산 중시',
  photo: '사진·영상 중시',
};

export const WEDDING_PRIORITY_SENTENCE: Record<WeddingPriorityKey, string> = {
  private: '하객이 많아도 복잡하지 않은, 프라이빗한 단독홀 예식',
  flower: '사진에서 플라워와 공간이 풍성하게 보이는 웨딩',
  food: '부모님과 하객 모두가 만족할 수 있는 격 있는 식사',
  space: '높은 층고와 긴 버진로드가 만드는 압도적인 공간감',
  access: '서울 어디에서 출발해도 찾아오기 쉬운 위치와 교통',
  parents: '부모님의 마음까지 편안한 결혼식 준비',
  budget: '불필요한 비용 없이, 합리적으로 완성하는 결혼식',
  photo: '화보처럼 오래 남는 사진과 영상',
};

export interface WeddingLandingCta {
  action: 'contract' | 'call';
  at: string;
}

// 랜딩 견적 카드에 노출할 혜택 한 줄 (발행 시점 스냅샷)
export interface WeddingLandingBenefit {
  label: string; // 예: '식대 10% 할인'
  amount: number; // 혜택 금액(원)
}

export interface WeddingLanding {
  id: string;
  event_id: string; // consult 모드에서는 ''
  mode?: 'block' | 'consult'; // block=가블록(행사 연결, 기본) / consult=상담만 (고객 직접 연결)
  customer_id?: string; // consult 모드: 연결 웨딩 고객
  token: string;
  block_until: string; // YYYY-MM-DD — 가블록 종료일(block) / 링크 열람 기한(consult)
  priorities: WeddingPriorityKey[];
  custom_note: string;
  inquiry_id: string;
  guest_count: number | null;
  total_amount: string;
  quote_html: string;
  benefits?: WeddingLandingBenefit[]; // 혜택 내역 (식대할인·플라워 업그레이드·대관할인 등)
  closed: boolean;
  cta_clicks: WeddingLandingCta[];
  created_by: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export type WeddingLandingState = 'active' | 'contracted' | 'closed' | 'expired';

/**
 * 목록에 내려오는 고객별 대표 행사 요약 + 단계 불일치 여부 (W2).
 * 고객 진행단계와 행사 상태는 같은 사실이라 서버가 양방향으로 맞추지만,
 * 옛 데이터나 의도적 예외가 있어 목록에서 걸러 볼 수 있어야 한다.
 */
export interface WeddingStageInfo {
  eventId: string;
  eventName: string;
  eventStatus: string;
  eventDate: string;
  mismatch: boolean;
  shouldBe: WeddingProgressStatus | null;
  /** 사람이 일부러 다르게 지정한 건 */
  manual: boolean;
}

// 웨딩 고객 DB 목록에 내려오는 고객별 대표 랜딩 요약 — 가블록형(행사)·상담형(고객) 통합.
// 여러 개면 서버가 active > contracted > expired > closed 순으로 하나를 고른다.
export interface WeddingLandingSummary {
  mode: 'block' | 'consult';
  state: WeddingLandingState;
  block_until: string;
  updated_at: string;
}

export interface WeddingLandingFlowerPhoto {
  url: string;
  loc?: string; // 위치 태그 (버진로드/신부대기실/포토테이블/포토월)
}

// 랜딩 미디어 설정 (settings key: 'wedding-landing-media') — admin이 관리
export interface WeddingLandingMedia {
  hall_video_url?: string; // 섹션 삽입용 mp4 (자동재생 루프)
  hall_video_poster?: string; // 섹션 영상 포스터 (재생 전/불가 환경 표시용)
  full_video_url?: string; // 풀 영상 (YouTube 일부공개 링크 또는 mp4)
  // 플라워 사진 — loc: 위치 태그 (버진로드/신부대기실/포토테이블/포토월)
  flower_photos?: {
    basic?: WeddingLandingFlowerPhoto[];
    luxury?: WeddingLandingFlowerPhoto[];
    grand?: WeddingLandingFlowerPhoto[];
  };
  menu_photos?: { a?: string[]; b?: string[]; c?: string[]; option?: string[] };
  directions_image?: string;
  kakao_url?: string; // 카카오톡 채널 링크
}
