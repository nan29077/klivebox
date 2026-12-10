import type { Metadata } from "next";
import type { Design } from "./config";
export const SHARE_TITLE = "K 라이브 박스 | 라이브 커머스와 공동구매";
export const SHARE_DESCRIPTION = "라이브 커머스와 공동구매 셀러를 위한 판매 플랫폼";
export function getIzbeauMetadata(_design: Design, options: { title?: string; path?: string } = {}): Metadata {
  return { title: options.title || SHARE_TITLE, description: SHARE_DESCRIPTION, alternates: { canonical: options.path || "/" } };
}
