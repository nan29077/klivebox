// 운영 DB 읽기 전용 미리보기에서만 쓰는 '없는 칸 빼고 읽기' (2026-12-01, K 라이브 박스만)
//  - K 라이브 박스 코드에는 있지만 K 라이브 박스 운영 DB 에는 아직 없는 칸(예: orders.cardRateSnap — K 라이브 박스 새 DB 에만 추가)을
//    조회할 때 자동으로 빼고 읽는다. 그래서 미리보기 화면이 "column does not exist" 오류로 깨지지 않는다.
//  - 실서버·일반 개발 서버에서는 전혀 동작하지 않는다(prisma.ts 에서 isReadonlyPreview() 일 때만 연결).
//  - 운영 DB 에는 아무것도 쓰지 않는다. 칸 목록은 information_schema 를 한 번 '읽기만' 해서 알아낸다.
//  - 빠진 칸은 결과에서 undefined 가 되며, 미리보기에서는 기본값으로 계산된다(예: 카드 수수료율 비어 있음 = 옛 주문 취급).
import { Prisma } from "@/generated/prisma";

type ModelMeta = { table: string; scalars: string[]; columnOf: Map<string, string>; relations: Map<string, string> };
type Missing = Map<string, Set<string>>; // 모델 이름 → 운영 DB 에 없는 필드 이름

const FIND_ACTIONS = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany"]);

/** 칸 목록을 못 읽었을 때 쓰는 기본 목록(K 라이브 박스 새 DB 에만 추가한 칸, 2026-11-30 기준) — 표.칸 */
export const FALLBACK_MISSING_COLUMNS = [
  "orders.cardRateSnap",
  "social_orders.cardRateSnap",
  "mall_orders.agencyIdSnap",
  "mall_orders.agencyRateSnap",
  "mall_orders.cardRateSnap",
  "mall_orders.izbeauRateSnap",
  "mall_orders.partnerUserIdSnap",
  "mall_orders.partnerRateSnap",
  "mall_orders.rewardPayerSnap",
  "mall_rewards.recoveredAmount",
  "mall_partner_rewards.recoveredAmount",
  "sellerda_partner_info.mallRate",
];

let META: Map<string, ModelMeta> | null = null;
export function modelMeta(): Map<string, ModelMeta> {
  if (META) return META;
  const out = new Map<string, ModelMeta>();
  for (const m of Prisma.dmmf.datamodel.models as any[]) {
    const scalars: string[] = [];
    const columnOf = new Map<string, string>();
    const relations = new Map<string, string>();
    for (const f of m.fields) {
      if (f.kind === "object") relations.set(f.name, f.type);
      else if (f.kind === "scalar" || f.kind === "enum") {
        scalars.push(f.name);
        columnOf.set(f.name, f.dbName || f.name);
      }
    }
    out.set(m.name, { table: m.dbName || m.name, scalars, columnOf, relations });
  }
  META = out;
  return out;
}

/** 실제 DB 칸 목록("표.칸") → 모델별로 없는 필드. 표 자체가 없으면(새 표) 건드리지 않는다(기존 '표 없음' 처리에 맡김) */
export function missingFromColumns(columns: Iterable<string>): Missing {
  const have = new Set<string>(columns);
  const tables = new Set<string>();
  for (const k of have) tables.add(k.slice(0, k.indexOf(".")));
  const missing: Missing = new Map();
  for (const [name, meta] of modelMeta()) {
    if (!tables.has(meta.table)) continue;
    const gone = new Set<string>();
    for (const f of meta.scalars) if (!have.has(`${meta.table}.${meta.columnOf.get(f)}`)) gone.add(f);
    if (gone.size) missing.set(name, gone);
  }
  return missing;
}

/** 기본 목록("표.칸")만으로 만든 빠진 필드 */
export function missingFromFallback(list: string[] = FALLBACK_MISSING_COLUMNS): Missing {
  const missing: Missing = new Map();
  for (const [name, meta] of modelMeta()) {
    for (const f of meta.scalars) {
      if (list.includes(`${meta.table}.${meta.columnOf.get(f)}`)) {
        if (!missing.has(name)) missing.set(name, new Set());
        missing.get(name)!.add(f);
      }
    }
  }
  return missing;
}

/** 조회 조건(select/include)을 '없는 칸 빼고'로 바꾼다. 결과 모양(칸·관계)은 원래와 같다. 원본 객체는 바꾸지 않는다 */
export function stripMissing(model: string, args: any, missing: Missing): any {
  const metas = modelMeta();
  const meta = metas.get(model);
  if (!meta) return args;
  const base = args && typeof args === "object" ? args : {};
  const gone = missing.get(model);
  const out: any = { ...base };

  const relFix = (key: string, v: any): any => {
    if (!v || key === "_count") return v;
    const rel = meta.relations.get(key);
    if (!rel) return v; // 일반 칸
    if (v === true) return missing.has(rel) ? stripMissing(rel, {}, missing) : true;
    return typeof v === "object" ? stripMissing(rel, v, missing) : v;
  };

  if (base.select && typeof base.select === "object") {
    const sel: any = {};
    for (const [k, v] of Object.entries(base.select)) {
      if (gone?.has(k)) continue; // 없는 칸은 빼고 읽는다
      sel[k] = relFix(k, v);
    }
    out.select = sel;
    return out;
  }
  const inc = base.include && typeof base.include === "object" ? base.include : null;
  if (gone && gone.size) {
    // 모든 칸 읽기(include 포함) → 없는 칸만 뺀 select 로 바꾼다
    const sel: any = {};
    for (const f of meta.scalars) if (!gone.has(f)) sel[f] = true;
    if (inc) for (const [k, v] of Object.entries(inc)) if (v) sel[k] = relFix(k, v);
    delete out.include;
    out.select = sel;
    return out;
  }
  if (inc) {
    const fixed: any = {};
    for (const [k, v] of Object.entries(inc)) fixed[k] = relFix(k, v);
    out.include = fixed;
  }
  return out;
}

type Loader = () => Promise<Iterable<string>>;
type State = { missing: Missing | null; loading: Promise<Missing> | null; failedAt: number; source: "db" | "fallback" | null };
const g = globalThis as unknown as { __izReadonlyColumns?: State };

/**
 * 미리보기 전용 미들웨어. loader 는 운영 DB 의 칸 목록("표.칸")을 읽어 온다(읽기만).
 * 읽기에 실패하면 기본 목록으로 동작하고, 1분 뒤 다시 읽어 본다.
 */
export function readonlyColumnGuard(loader: Loader) {
  const st: State = (g.__izReadonlyColumns ??= { missing: null, loading: null, failedAt: 0, source: null });
  const current = async (): Promise<Missing> => {
    if (st.missing && (st.source === "db" || Date.now() - st.failedAt < 60_000)) return st.missing;
    if (!st.loading)
      st.loading = loader()
        .then((cols) => {
          st.missing = missingFromColumns(cols);
          st.source = "db";
          const names = [...st.missing].map(([m, s]) => `${m}(${[...s].join(",")})`);
          if (names.length) console.info("[readonly-preview] 운영 DB 에 없는 칸은 빼고 읽어요:", names.join(" "));
          return st.missing;
        })
        .catch((e) => {
          console.warn("[readonly-preview] 칸 목록을 읽지 못해 기본 목록으로 동작해요:", (e as Error)?.message);
          st.missing = missingFromFallback();
          st.source = "fallback";
          st.failedAt = Date.now();
          return st.missing;
        })
        .finally(() => {
          st.loading = null;
        });
    return st.loading;
  };
  return async (params: { action: string; model?: string; args?: any }, next: (params: any) => Promise<any>) => {
    if (params.model && FIND_ACTIONS.has(params.action)) {
      const missing = await current();
      if (missing.size) params = { ...params, args: stripMissing(params.model, params.args, missing) };
    }
    return next(params);
  };
}
