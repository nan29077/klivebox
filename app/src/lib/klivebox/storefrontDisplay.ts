export const priceText = (amount: number) => amount.toLocaleString("ko-KR") + "원";
export const dateText = (date: Date) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium" }).format(date);
export const shareSlogan = "좋은 상품을 함께, 더 알뜰하게";
export const shareImage = "/klivebox/group-share.jpg";
