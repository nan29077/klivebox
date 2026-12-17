import { Building2 } from "lucide-react";
import SupportContent from "@/app/(public)/support/[slug]/SupportContent";
import type { LandingInfo } from "@/lib/klivebox/landingInfo";
import css from "./landing-info.module.css";

export default function LandingInfoBody({ info }: { info: LandingInfo }) {
  if (info.slug !== "business-info") {
    return (
      <div className={css.document}>
        <SupportContent slug={info.slug} dbContent={info.content} embedded />
      </div>
    );
  }
  const { companyName, ceoName, bizNum, mailOrderNum, address, phone } = info.business;
  const rows = [
    ["상호", companyName],
    ["대표자", ceoName],
    ["사업자등록번호", bizNum],
    ["통신판매업 신고번호", mailOrderNum],
    ["주소", address],
    ["연락처", phone],
  ].filter(([, value]) => value?.trim());
  if (!rows.length) {
    return (
      <div className={css.empty}>
        <Building2 size={34} strokeWidth={1.4} aria-hidden="true" />
        등록된 사업자 정보가 없습니다.
      </div>
    );
  }
  return (
    <dl className={css.business}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
