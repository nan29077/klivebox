export const requestLabels = {
  LIVE: "라이브 셀러",
  GROUP: "공동구매 셀러",
  BUYER: "구매자 전환",
  MALL: "브랜드몰 가입",
  ACCESS: "라이브 이용",
} as const;
export type RequestKind = keyof typeof requestLabels;
export type ReviewStatus = "PENDING" | "APPROVED" | "REJECTED";
export type ReviewItem = {
  key: string;
  userId: string;
  kind: RequestKind;
  status: ReviewStatus;
  name: string;
  shop: string;
  email: string;
  phone: string;
  partner: string;
  agency: string;
  submittedAt: string;
  reviewedAt?: string;
  reviewer?: string;
  reason?: string;
  channel?: string;
  detail?: string;
  source?: string;
};
export type ReviewData = {
  items: ReviewItem[];
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  page: number;
  pages: number;
};
export const reviewPath = "/admin/seller-approvals";
