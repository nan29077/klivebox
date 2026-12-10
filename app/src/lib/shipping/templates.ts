/** 송장관리 — 서버 전용. 양식(기본·내가 올린 것)과 계약 택배사 읽기 */
import { prisma } from "@/lib/prisma";
import { COURIERS, COURIER_OTHER } from "@/lib/courier";
import { sanitizeColumns, type ShipColumn } from "./fields";
import { builtinForCourier, builtinTemplate } from "./courierTemplates";
import { ShipError, type ShipViewer } from "./scope";

const db = prisma as any;

export const MAX_CONTRACTS = 20;
export const MAX_TEMPLATES = 30;

export interface ResolvedTemplate {
  key: string;
  name: string;
  kind: "COURIER" | "THREE_PL";
  courierCode: string | null;
  columns: ShipColumn[];
}

export function validCourierCode(code: unknown): string | null {
  const v = String(code ?? "").trim().toUpperCase();
  return COURIERS.some((c) => c.code === v) ? v : null;
}

/** "builtin:CJ" | "db:<id>" → 열 구성. 남의 양식이면 ShipError */
export async function resolveTemplate(v: ShipViewer, key: string | null | undefined, fallbackCourier?: string | null): Promise<ResolvedTemplate> {
  const k = String(key ?? "").trim();
  if (k.startsWith("db:")) {
    const t = await db.shippingExportTemplate.findUnique({ where: { id: k.slice(3) } });
    if (!t || t.ownerUserId !== v.userId) throw new ShipError("양식을 찾을 수 없어요.", 404);
    const columns = sanitizeColumns(t.columns);
    if (!columns.length) throw new ShipError("양식에 열이 없어요. 양식을 다시 저장해 주세요.");
    return { key: k, name: t.name, kind: t.kind === "THREE_PL" ? "THREE_PL" : "COURIER", courierCode: t.courierCode ?? null, columns };
  }
  const b = builtinTemplate(k) ?? builtinForCourier(fallbackCourier ?? COURIER_OTHER);
  return { key: b.key, name: b.name, kind: "COURIER", courierCode: b.courierCode, columns: b.columns };
}

export async function getContract(v: ShipViewer, id: string | null | undefined) {
  if (!id) return null;
  const c = await db.shippingCourierContract.findUnique({ where: { id: String(id) } });
  if (!c || c.ownerUserId !== v.userId) throw new ShipError("계약 택배사를 찾을 수 없어요.", 404);
  return c;
}

export function contractView(c: any) {
  return {
    id: c.id,
    courierCode: c.courierCode,
    courierName: c.courierName ?? null,
    nickname: c.nickname ?? null,
    customerCode: c.customerCode ?? null,
    senderName: c.senderName ?? null,
    senderPhone: c.senderPhone ?? null,
    senderZip: c.senderZip ?? null,
    senderAddress: c.senderAddress ?? null,
    freightType: c.freightType ?? "CREDIT",
    boxQty: c.boxQty ?? 1,
    templateKey: c.templateKey ?? null,
    isDefault: Boolean(c.isDefault),
    memo: c.memo ?? null,
  };
}
