export const priceText = (amount: number) => amount.toLocaleString("ko-KR") + "원";
export const dateText = (date: Date) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium" }).format(date);
export const shareSlogan = "우리 동네 작은 상점, 같이 담는 즐거움.";
export const shareImage = "/klivebox/site-imagery/group-share.jpg";
