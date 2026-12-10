import { MALL_NAME } from "@/lib/accountLabels";
import type { CreateNotificationInput } from "@/lib/notifications";

const channels = {
  seller: { label: "셀러", admin: "/admin/settlements#seller-payouts", owner: "/seller/settlements" },
  mall: { label: `${MALL_NAME} 셀러`, admin: "/admin/settlements#mall-payouts", owner: "/seller/mall/settle" },
  partner: { label: "파트너", admin: "/admin/payout-requests", owner: "/middle/payouts" },
  agency: { label: "에이전시", admin: "/admin/payout-requests", owner: "/agency?tab=payouts" },
};

type Channel = keyof typeof channels;
type PayoutStatus = "APPROVED" | "PAID" | "REJECTED";
const won = (amount: unknown) => `${Number(amount).toLocaleString("ko-KR")}원`;

export function payoutRequestNotice(channel: Channel, id: string, name: string, amount: unknown): Omit<CreateNotificationInput, "userId"> {
  const { label, admin } = channels[channel];
  return {
    title: `${label} 출금 신청`,
    message: `${name}님이 ${won(amount)} 출금을 신청했습니다. 정산 관리에서 확인해 주세요.`,
    type: "system",
    linkUrl: admin,
    eventKey: `payout:${channel}:${id}:requested`,
  };
}

export function payoutResultNotice(channel: Channel, payout: { id: string; amount: unknown }, userId: string, status: PayoutStatus, options?: { reason?: string; paidAmount?: number }): CreateNotificationInput {
  const label = { APPROVED: "승인", PAID: "지급 완료", REJECTED: "반려" }[status];
  const type = { APPROVED: "payout_approved", PAID: "payout_paid", REJECTED: "payout_rejected" }[status] as CreateNotificationInput["type"];
  const detail = {
    APPROVED: "지급이 완료되면 알려드릴게요.",
    PAID: options?.paidAmount != null ? `실지급액 ${won(options.paidAmount)}을 등록 계좌에서 확인해 주세요.` : "등록하신 계좌를 확인해 주세요.",
    REJECTED: `사유: ${options?.reason ?? "상세 내역을 확인해 주세요."} 반려된 금액은 출금 가능 금액에 다시 포함됩니다.`,
  }[status];
  return {
    userId,
    title: `${channels[channel].label} 출금 ${label}`,
    message: `${won(payout.amount)} 출금 신청이 ${label} 처리되었습니다. ${detail}`,
    type,
    linkUrl: channels[channel].owner,
    eventKey: `payout:${channel}:${payout.id}:${status}`,
  };
}
