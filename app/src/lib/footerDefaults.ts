// 브라우저에서도 불러오는 푸터 기본값 (DB·서버 전용 코드를 넣지 말 것)
import { PLATFORM_INFO } from "@/lib/platformInfo";

export type FooterSettings = {
  companyName: string;
  ceoName: string;
  bizNum: string;
  mailOrderNum: string;
  phone: string;
  address: string;
  copyright: string;
};

export const FOOTER_DEFAULTS: FooterSettings = {
  companyName: PLATFORM_INFO.companyName,
  ceoName: PLATFORM_INFO.ceoName,
  bizNum: PLATFORM_INFO.bizNum,
  mailOrderNum: PLATFORM_INFO.mailOrderNum,
  phone: PLATFORM_INFO.phone,
  address: PLATFORM_INFO.address,
  copyright: "K LIVE BOX",
};
