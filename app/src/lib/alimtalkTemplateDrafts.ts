// 용도별 알림톡 템플릿 초안 — 관리자 "템플릿 신청" 화면의 기본값.
// 변수명은 ALIMTALK_PURPOSES[purpose].variables 와 정확히 같아야 한다 (등록 API 가 검증한다).
// 버튼 URL 의 #{주문서id} 등은 변수 그대로 등록해야 하며, 발송 시점에 치환된다.

export interface TemplateDraftButton {
  name: string;
  linkMo: string;
  linkPc: string;
}

export interface TemplateDraft {
  name: string;
  content: string;
  buttons: TemplateDraftButton[];
}

// 2026-12-08 K 라이브 박스 실제 주소(klivebox.example)로 버튼 링크를 만든다. 알리고에 템플릿을 등록할 때 이 주소가 들어간다.
const SITE = (process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3099").replace(/\/$/, "");

// K 브랜드몰 초대 링크는 K 라이브 박스 도메인으로 보낸다(서버 분리 후 도메인이 정해지면 env 로 맞춘다).
const MALL_SITE = (process.env.NEXT_PUBLIC_APP_URL || SITE).replace(/\/$/, "");

export const ALIMTALK_TEMPLATE_DRAFTS: Record<string, TemplateDraft> = {
  MALL_INVITE: {
    name: "K 브랜드몰 회원 초대",
    content: `[#{셀러명}] K 브랜드몰 회원 초대 안내

#{셀러명} 셀러의 라이브 알림을 켜고 알림 수신에 동의하신 분께 안내드립니다.
셀러 초대 회원 전용 K 브랜드몰에 초대되었습니다.

▶ 나만의 초대 코드: #{코드}
▶ 회원 혜택: 모든 상품 #{할인율}% 회원가

이 초대는 이 번호로 받으신 분만 한 번 사용할 수 있습니다.
아래 버튼을 누르고 K 라이브 박스 계정으로 로그인하면 별도 가입 없이 바로 이용하실 수 있습니다.`,
    buttons: [
      {
        name: "초대 수락하기",
        linkMo: `${MALL_SITE}/mall/j/#{코드}`,
        linkPc: `${MALL_SITE}/mall/j/#{코드}`,
      },
    ],
  },
  DEPOSIT_REQUEST: {
    name: "입금 요청 안내(주문내역)",
    content: `[#{셀러샵명}] 입금 안내

#{고객명}님, 주문서 금액이 확정되었습니다.
아래 계좌로 입금해 주시면 배송 준비를 시작합니다.

▶ 주문서: #{주문서명}
▶ 주문 내역: #{주문내역}
▶ 입금 금액: #{금액}원
▶ 입금 계좌: #{은행} #{계좌번호}
▶ 예금주: #{예금주}

입금자명이 주문자명과 다른 경우 주문서에 남겨 주세요.
입금이 확인되면 다시 안내드리겠습니다.`,
    buttons: [
      {
        name: "주문서 확인",
        linkMo: `${SITE}/my/orders?tab=forms&focus=#{주문서id}`,
        linkPc: `${SITE}/my/orders?tab=forms&focus=#{주문서id}`,
      },
    ],
  },
  DEPOSIT_CONFIRMED: {
    name: "입금확인 안내",
    content: `[#{셀러샵명}] 입금 확인 안내

#{고객명}님, 주문하신 내역의 입금이 확인되었습니다.

▶ 주문서: #{주문서명}
▶ 입금 금액: #{금액}원

곧 배송 준비를 시작하겠습니다.
배송이 시작되면 다시 안내드리겠습니다. 감사합니다.`,
    buttons: [
      {
        name: "주문서 확인",
        linkMo: `${SITE}/my/orders?tab=forms&focus=#{주문서id}`,
        linkPc: `${SITE}/my/orders?tab=forms&focus=#{주문서id}`,
      },
    ],
  },
  SHOP_ORDER_FORM: {
    name: "주문서 발송",
    content: `[#{셀러샵명}] 주문서 안내

#{고객명}님, 요청하신 주문서가 준비되었습니다.

▶ 주문서: #{주문서명}
▶ 결제 금액: #{금액}원

아래 버튼을 눌러 금액을 확인하고 입금 또는 결제를 진행해 주세요.`,
    buttons: [
      {
        name: "주문서 확인",
        linkMo: `${SITE}/my/orders?tab=forms&focus=#{주문서id}`,
        linkPc: `${SITE}/my/orders?tab=forms&focus=#{주문서id}`,
      },
    ],
  },
  SHIPPING_START: {
    name: "배송 시작 안내",
    content: `[#{셀러샵명}] 배송 시작 안내

#{고객명}님, 주문하신 상품이 발송되었습니다.

▶ 발송일: #{택배발송 날짜}
▶ 송장번호: #{송장번호}

배송 조회는 마이페이지 주문내역에서 확인하실 수 있습니다. 감사합니다.`,
    buttons: [{ name: "주문내역 보기", linkMo: `${SITE}/my/orders`, linkPc: `${SITE}/my/orders` }],
  },
  ORDER_PLACED: {
    name: "주문접수 알림(셀러)",
    content: `[#{셀러샵명}] 새 주문이 접수되었습니다.

▶ 주문자: #{주문자명}
▶ 주문번호: #{주문번호}
▶ 배송지: #{구/면} #{동/리}
▶ 결제금액: #{결제금액}원

셀러 대시보드 주문 관리에서 확인해 주세요.`,
    buttons: [{ name: "주문 관리", linkMo: `${SITE}/seller/orders`, linkPc: `${SITE}/seller/orders` }],
  },
  SIGNUP_WELCOME: {
    name: "회원가입 환영",
    content: `#{고객명}님, #{셀러샵명} 회원가입을 환영합니다!

가입해 주셔서 감사합니다. 지금 바로 다양한 상품과 라이브 방송을 만나보세요.`,
    buttons: [{ name: "바로가기", linkMo: SITE, linkPc: SITE }],
  },
};

export function getTemplateDraft(purpose: string): TemplateDraft {
  return (
    ALIMTALK_TEMPLATE_DRAFTS[purpose] ?? {
      name: "",
      content: "",
      buttons: [],
    }
  );
}
