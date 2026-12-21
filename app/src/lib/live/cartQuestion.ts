export function liveCartQuestion(productName: string, quantity: number, option?: string) {
  return {
    title: "장바구니에 담을까요?",
    message: [productName, option, `${quantity}개`].filter(Boolean).join(" · "),
    cancelText: "취소",
    confirmText: "확인",
  };
}
