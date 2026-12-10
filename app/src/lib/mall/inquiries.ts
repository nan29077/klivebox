export const MALL_INQUIRY_TOPICS = [
  { id: "ORDER", label: "주문·결제", hint: "주문과 결제에 도움이 필요해요" },
  {
    id: "DELIVERY",
    label: "배송",
    hint: "배송 일정과 배송지를 확인하고 싶어요",
  },
  { id: "RETURN", label: "교환·반품", hint: "상품 교환이나 반품을 문의해요" },
  { id: "BENEFIT", label: "크루 혜택", hint: "초대 코드와 포인트가 궁금해요" },
  { id: "LIVE", label: "라이브", hint: "라이브 시청에 도움이 필요해요" },
  { id: "OTHER", label: "기타 문의", hint: "그 외 궁금한 점을 알려 주세요" },
] as const;
export type MallInquiryTopic = (typeof MALL_INQUIRY_TOPICS)[number]["id"];
export const MALL_INQUIRY_MAX = 4000;
export function validateMallInquiry(raw: Record<string, unknown>) {
  const str = (key: string, max: number) =>
    typeof raw[key] === "string"
      ? (raw[key] as string).trim().slice(0, max)
      : "";
  const name = str("name", 100),
    email = str("email", 254).toLowerCase(),
    message = str("message", MALL_INQUIRY_MAX);
  const topic = MALL_INQUIRY_TOPICS.find((t) => t.id === raw.topic),
    orderNumber = str("orderNumber", 64);
  const errors: Record<string, string> = {};
  if (!topic) errors.topic = "문의 유형을 선택해 주세요.";
  if (!name) errors.name = "이름을 입력해 주세요.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    errors.email = "이메일 주소를 확인해 주세요.";
  if (message.length < 5)
    errors.message = "문의 내용을 5자 이상 입력해 주세요.";
  if (raw.privacyAgreed !== true)
    errors.privacyAgreed = "개인정보 수집·이용에 동의해 주세요.";
  if (orderNumber && !/^[A-Za-z0-9_-]+$/.test(orderNumber))
    errors.orderNumber = "주문번호를 확인해 주세요.";
  return {
    errors,
    value: {
      name,
      email,
      message,
      orderNumber: orderNumber || null,
      topic: topic?.id ?? "OTHER",
      category: "폐쇄몰 · " + (topic?.label ?? "기타 문의"),
    },
  };
}
export type MallInquiryView = {
  id: string;
  category: string;
  message: string;
  reply: string | null;
  status: "pending" | "replied";
  createdAt: string;
  repliedAt: string | null;
  orderNumber: string | null;
};
