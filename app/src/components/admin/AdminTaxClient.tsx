"use client";

import { useState } from "react";
import { Icon } from "@/components/shared/Icon";
import TaxCalendarPanel from "@/components/admin/tax/TaxCalendarPanel";
import SellerTaxTypesTab from "@/components/admin/tax/SellerTaxTypesTab";
import InvoicesTab from "@/components/admin/tax/InvoicesTab";
import SettlementsTab from "@/components/admin/tax/SettlementsTab";
import VatReportTab from "@/components/admin/tax/VatReportTab";
import PaymentStatementTab from "@/components/admin/tax/PaymentStatementTab";
import NonBusinessTab from "@/components/admin/tax/NonBusinessTab";
import AccountantPacketTab from "@/components/admin/tax/AccountantPacketTab";

const TABS = [
  { key: "sellers", label: "셀러 세무유형", Comp: SellerTaxTypesTab },
  { key: "invoices", label: "세금계산서", Comp: InvoicesTab },
  { key: "settlements", label: "정산 명세서", Comp: SettlementsTab },
  { key: "vat", label: "부가세 신고자료", Comp: VatReportTab },
  { key: "payment", label: "지급명세서", Comp: PaymentStatementTab },
  { key: "nonbusiness", label: "비사업자 모니터링", Comp: NonBusinessTab },
  { key: "accountant", label: "세무기장 자료", Comp: AccountantPacketTab },
] as const;

export default function AdminTaxClient() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("sellers");
  const Active = TABS.find((t) => t.key === tab)?.Comp || SellerTaxTypesTab;

  return (
    <>
      <div className="mb-5">
        <h1 className="text-lg sm:text-xl font-bold text-gray-900 flex items-center gap-1.5">
          <Icon name="Receipt" size={20} strokeWidth={1.5} />
          세무 관리
        </h1>
        <p className="text-xs sm:text-sm text-gray-500">
          K 라이브 박스는 통신판매중개업자 — 매출은 셀러 중개수수료(공급가액 5%)만 해당하며, 미출금 잔액은 셀러 정산채무입니다.
        </p>
      </div>

      <TaxCalendarPanel />

      <div className="flex gap-1 mb-5 overflow-x-auto border-b border-gray-100 pb-px">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3.5 py-2 text-[13px] font-semibold whitespace-nowrap border-b-2 transition-colors ${
              tab === t.key ? "border-brand-600 text-brand-700" : "border-transparent text-gray-500 hover:text-gray-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <Active />
    </>
  );
}
