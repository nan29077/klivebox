// 최고관리자 › 연동 상태 › [연동 방법] 안내 (2026-12-07)
// - issue: 외부 사이트에서 키를 발급받는 순서(메뉴 경로)
// - register: 외부 사이트에 등록해야 하는 K 라이브 박스 주소(콜백 등). path 앞에 서비스 주소(NEXTAUTH_URL)가 붙는다.
// - env: 서버 환경설정(.env)에 넣을 값(선택 값 포함)
// - inApp: 키를 넣은 뒤 K 라이브 박스 안에서 어디로 가서 무엇을 하는지(메뉴 경로)
import type { IntegrationKey } from "@/lib/integrations";

export type IntegrationGuide = {
  issue: string[];
  register?: { label: string; path: string }[];
  env?: string[];
  inApp: string[];
  links?: { label: string; url: string }[];
  note?: string;
};

export const INTEGRATION_GUIDES: Record<IntegrationKey, IntegrationGuide> = {
  youtube: {
    issue: [
      "Google Cloud Console(console.cloud.google.com) 접속 › 위쪽에서 프로젝트 선택(없으면 새 프로젝트 만들기)",
      "API 및 서비스 › 라이브러리 › 'YouTube Data API v3' 검색 › [사용]",
      "API 및 서비스 › 사용자 인증 정보 › [+ 사용자 인증 정보 만들기] › API 키",
      "만든 키 › 키 수정 › API 제한사항에서 'YouTube Data API v3'만 허용 › 저장",
      "하루 사용량(기본 10,000)이 모자라면 IAM 및 관리자 › 할당량에서 늘리기 신청",
    ],
    env: ["YOUTUBE_API_KEY=발급받은 API 키"],
    inApp: [
      "셀러: 라이브·방송 › 라이브 커머스 › 라이브/예정 › 방송 만들기에서 YouTube 방송 링크를 넣으면 방송 시작·채팅을 자동으로 감지해요",
      "셀러: 라이브·방송 › 라이브 커머스 › 채널 연동 › YouTube 에서 연결 상태를 확인할 수 있어요",
    ],
    links: [{ label: "Google Cloud Console", url: "https://console.cloud.google.com/apis/credentials" }],
  },
  youtubeLogin: {
    issue: [
      "Google Cloud Console › (YouTube 방송 연동과 같은 프로젝트) › API 및 서비스 › 라이브러리 › 'YouTube Data API v3' 사용 설정",
      "Google 인증 플랫폼(예전 이름: OAuth 동의 화면) › 브랜딩: 앱 이름·지원 이메일 입력, 승인된 도메인에 서비스 도메인(예: klivebox.example) 추가",
      "Google 인증 플랫폼 › 대상: 사용자 유형 '외부'. 테스트 중에는 [테스트 사용자]에 셀러 구글 계정 추가, 모든 셀러가 쓰려면 [앱 게시] 후 Google 검토 신청",
      "Google 인증 플랫폼 › 데이터 액세스 › [범위 추가] › https://www.googleapis.com/auth/youtube.force-ssl 추가(민감한 범위라 게시 때 검토 필요)",
      "Google 인증 플랫폼 › 클라이언트 › [클라이언트 만들기] › 애플리케이션 유형 '웹 애플리케이션' › 승인된 리디렉션 URI에 아래 주소 입력 › 만들기",
      "만들어진 클라이언트 ID와 클라이언트 보안 비밀번호를 복사",
    ],
    register: [{ label: "승인된 리디렉션 URI", path: "/api/auth/youtube/callback" }],
    env: ["GOOGLE_CLIENT_ID=클라이언트 ID", "GOOGLE_CLIENT_SECRET=클라이언트 보안 비밀번호"],
    inApp: [
      "셀러: 라이브·방송 › 라이브 커머스 › 채널 연동 › YouTube › [YouTube 채널 연결] 버튼으로 구글 계정 연결",
      "셀러: 라이브·방송 › 숏폼 스튜디오에서 YouTube 동시 올리기를 쓸 때도 같은 연결을 사용해요",
    ],
    links: [{ label: "Google 인증 플랫폼 › 클라이언트", url: "https://console.cloud.google.com/auth/clients" }],
    note: "리디렉션 URI는 글자 하나까지 똑같아야 해요(https, 끝에 / 없음). 저장 후 반영까지 몇 분~몇 시간 걸릴 수 있어요.",
  },
  facebookLogin: {
    issue: [
      "Meta for Developers(developers.facebook.com) 로그인 › 내 앱 › [앱 만들기]",
      "사용 사례에서 'Facebook 페이지의 모든 항목 관리'(페이지 권한)와 Facebook 로그인을 선택해 앱 만들기",
      "사용 사례 › 맞춤 설정 › 권한에 pages_show_list, pages_read_engagement, pages_read_user_content, pages_manage_engagement 추가",
      "Facebook 로그인 › 설정 › '유효한 OAuth 리디렉션 URI'에 아래 주소 입력 › 변경 내용 저장",
      "앱 설정 › 기본 설정: 앱 도메인(예: klivebox.example)·개인정보처리방침 URL 입력 후 앱 ID와 앱 시크릿 코드([보기]) 복사",
      "다른 셀러 페이지에도 쓰려면 앱을 '게시(라이브)'로 바꾸고 앱 검수(위 권한)와 비즈니스 인증을 받아야 해요",
    ],
    register: [{ label: "유효한 OAuth 리디렉션 URI", path: "/api/auth/facebook/callback" }],
    env: ["FACEBOOK_APP_ID=앱 ID", "FACEBOOK_APP_SECRET=앱 시크릿 코드"],
    inApp: [
      "셀러: 라이브·방송 › 라이브 커머스 › 채널 연동 › Facebook › 페이지 연결(K 라이브 박스 앱으로 연결)",
      "서버 키가 없어도 같은 화면에서 셀러가 자기 개인 앱 ID·시크릿을 넣고 연결할 수 있어요(이때도 개인 앱에 위 리디렉션 URI 등록 필요)",
    ],
    links: [{ label: "Meta for Developers › 내 앱", url: "https://developers.facebook.com/apps/" }],
  },
  ivs: {
    issue: [
      "AWS 콘솔(console.aws.amazon.com) › 오른쪽 위 리전을 '아시아 태평양(서울) ap-northeast-2'로 선택",
      "IAM › 사용자 › [사용자 생성] › 권한: Amazon IVS 전체 권한과 CloudWatch 읽기 권한 정책 연결",
      "만든 사용자 › 보안 자격 증명 › [액세스 키 만들기] › 액세스 키 ID·비밀 액세스 키 복사(한 번만 보여요)",
      "실서버(EC2)에 IAM 역할을 붙여 쓰는 경우 키 대신 AWS_USE_INSTANCE_ROLE=true 로도 켜져요",
    ],
    env: ["AWS_ACCESS_KEY_ID=액세스 키 ID", "AWS_SECRET_ACCESS_KEY=비밀 액세스 키", "AWS_IVS_REGION=ap-northeast-2", "(선택) IVS_CHANNEL_TYPE=ADVANCED_HD"],
    inApp: [
      "최고관리자: 자체 송출 포인트·비용 화면에서 셀러에게 포인트 지급(포인트가 있는 셀러만 방송 가능)",
      "최고관리자: 라이브·방송 › 자체 송출 포인트·비용에서 포인트·단가 관리",
      "셀러: 라이브·방송 › 라이브 커머스 › 방송 만들기 › 방송 방식 'K LIVE BOX 송출' 선택 › 나오는 서버 주소·스트림 키를 OBS/PRISM에 입력",
    ],
    links: [{ label: "AWS IAM 콘솔", url: "https://console.aws.amazon.com/iam/home#/users" }],
  },
  alimtalk: {
    issue: [
      "알리고(smartsms.aligo.in) 가입·로그인 › 문자 발신번호 등록(ALIGO_SENDER)",
      "카카오톡 채널(비즈니스 채널)을 만든 뒤 알리고 알림톡 메뉴에서 발신프로필(카카오 채널) 등록 › 발신프로필 키 확인",
      "알리고 알림톡 메뉴에서 보낼 템플릿을 등록하고 카카오 검수 승인 받기",
      "알리고 '연동형 API' 메뉴에서 API Key 발급 + 발송 서버 IP(실서버 공인 IP) 등록",
    ],
    env: ["ALIGO_API_KEY=API Key", "ALIGO_USER_ID=알리고 아이디", "ALIGO_SENDER_KEY=발신프로필 키", "ALIGO_SENDER=등록된 발신번호", "(테스트만) ALIGO_TEST_MODE=true"],
    inApp: [
      "최고관리자: 고객지원·알림 › 알림톡 관리에서 승인된 템플릿 코드 연결·발송 기록 확인",
      "셀러: 크루·고객 › 알림톡 관리에서 셀러 알림톡 사용",
    ],
    links: [{ label: "알리고", url: "https://smartsms.aligo.in" }],
  },
  mt: {
    issue: [
      "평생번호(050 등) 문자 수신·발신을 제공하는 업체와 계약",
      "업체 관리 화면에서 발송 API 주소·API 키·발신번호를 받기",
      "업체 관리 화면의 '수신(MO) 통지 주소'에 아래 주소 등록, 비밀값은 x-mo-secret 헤더(또는 Authorization: Bearer)로 보내도록 설정",
    ],
    register: [{ label: "수신(MO) 통지 주소", path: "/api/mo/inbound" }],
    env: ["MO_PROVIDER_NAME=업체 이름", "MO_PROVIDER_API_KEY=업체 API 키", "MO_PROVIDER_SEND_URL=업체 발송 API 주소", "MO_PROVIDER_SENDER=발신번호", "MO_INBOUND_SECRET=수신 통지 비밀값(실서버 필수)"],
    inApp: [
      "최고관리자: 고객지원·알림 › 평생번호 배정에서 셀러에게 번호 배정",
      "셀러: 크루·고객 › 평생번호 문자주문에서 문자 주문·답장 확인",
    ],
  },
  cardPay: {
    issue: [
      "스마트로(SmartroPAY) 영업 담당과 가맹 계약 › 인증결제용 MID·MerchantKey(가맹점 키)를 메일로 받기(상점관리자 페이지에서도 확인)",
      "간편결제(카카오페이·네이버페이 등)도 쓰려면 간편결제 가맹점 ID(SspMallId)를 따로 받기",
      "결제 결과 주소는 K 라이브 박스가 결제할 때마다 자동으로 넘겨서 따로 등록하지 않아도 돼요",
    ],
    env: ["SMARTROPAY_MID=MID", "SMARTROPAY_MERCHANT_KEY=가맹점 키", "SMARTROPAY_IS_PRODUCTION=true(실결제)", "(선택) SMARTROPAY_SSP_MALL_ID=간편결제 가맹점 ID"],
    inApp: ["설정 메뉴는 없어요. 키를 넣으면 구매자 결제 화면에 카드·간편결제가 자동으로 보여요"],
    links: [{ label: "스마트로 연동 가이드", url: "https://manual.smartropay.co.kr/sspayModule.do" }],
  },
  seedpay: {
    issue: [
      "시드페이 가맹 계약 › MID·GID·가맹점 키(Merchant Key)를 받기(가맹점 관리자 페이지에서 확인)",
      "결제 결과 주소는 결제할 때마다 자동으로 넘겨서 따로 등록하지 않아도 돼요",
    ],
    env: ["SEEDPAY_MID=MID", "SEEDPAY_GID=GID", "SEEDPAY_MERCHANT_KEY=가맹점 키", "SEEDPAY_IS_PRODUCTION=true(실결제)"],
    inApp: [
      "최고관리자: 상품·주문·배송 › 주문서 관리 — 주문서 카드 결제가 켜져요",
      "최고관리자: 정산·출금 › 수동이체(지급대행 확인)에서 시드페이 입금 예정 금액 확인",
    ],
  },
  ongi: {
    issue: [
      "온기(ONGI) 간편계좌 결제 가맹 신청 › 가맹점 MID·API 키·결제 QR 코드 받기",
      "결제 완료 통지 주소는 결제창을 열 때 자동으로 넘겨요(등록 불필요)",
      "실서버는 ONGI_CALLBACK_IPS(온기 서버 주소)가 있어야 간편계좌 결제가 열려요(위조 통지 차단). 주소를 모르면 온기에 문의하거나, ONGI_ALLOW_UNVERIFIED_CALLBACK=1 을 잠깐 켜고 1건 실결제 → 결제 기록의 '보낸 곳' 주소를 넣은 뒤 끄세요",
    ],
    env: ["ONGI_QR_CODE=결제 QR 코드", "ONGI_MID=가맹점 MID", "ONGI_API_KEY=API 키", "ONGI_CALLBACK_IPS=온기 서버 주소(필수, 쉼표로 여러 개)"],
    inApp: ["설정 메뉴는 없어요. 키를 넣으면 구매자 결제 화면에 간편계좌 결제가 자동으로 보여요"],
  },
  payout: {
    issue: [
      "쿠콘(COOCON) 입금이체 PG(지급대행) 계약 › API 인증키(SECR_KEY)·취급기관코드(TRT_INST_CD)·연계은행·출금계좌번호 받기",
      "쿠콘에 실서버 공인 IP 등록 요청",
    ],
    inApp: ["최고관리자: 정산·출금 › 수동이체(지급대행 확인) › 쿠콘 설정 칸에 인증키·기관코드·연계은행·출금계좌 입력 후 저장(서버 재시작 불필요)"],
  },
  storage: {
    issue: [
      "AWS 콘솔 › S3 › [버킷 만들기] › 리전 '아시아 태평양(서울) ap-northeast-2'",
      "사진을 누구나 볼 수 있도록 버킷 정책으로 공개 읽기를 열거나, CloudFront를 붙여 그 주소를 사용",
      "IAM 사용자(자체 송출과 같은 키 사용 가능)에 이 버킷 읽기·쓰기 권한 연결",
    ],
    env: ["AWS_S3_BUCKET=버킷 이름", "AWS_S3_REGION=ap-northeast-2", "(선택) AWS_S3_PUBLIC_URL=CloudFront 주소", "AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY"],
    inApp: ["설정 메뉴는 없어요. 키를 넣으면 상품 등록·샵 관리 등 모든 사진 업로드가 S3에 저장돼요"],
  },
  shortform: {
    issue: [
      "AWS 콘솔 › S3 › 숏폼용 버킷 만들기(없으면 사진 저장소 버킷을 같이 사용)",
      "버킷 › 권한 › CORS에 서비스 주소(예: http://127.0.0.1:3099)에서의 PUT·GET 허용 — 영상은 브라우저에서 바로 올라가요",
      "(선택) 영상 자르기·자막 처리를 하려면 AWS Lambda 함수를 만들어 SHORTFORM_LAMBDA_FUNCTION 에 이름 입력",
    ],
    env: ["SHORTFORM_BUCKET=버킷 이름(없으면 AWS_S3_BUCKET 사용)", "(선택) SHORTFORM_PUBLIC_URL=CloudFront 주소", "(선택) SHORTFORM_LAMBDA_FUNCTION=Lambda 함수 이름"],
    inApp: [
      "셀러: 라이브·방송 › 숏폼 스튜디오에서 영상 올리기",
      "최고관리자: K 브랜드몰 › 숏폼 관리에서 올라온 숏폼 확인",
    ],
  },
  openai: {
    issue: [
      "OpenAI Platform(platform.openai.com) 로그인 › Settings › Billing 에서 결제 수단·크레딧 등록",
      "API keys › [Create new secret key] › 키 복사(한 번만 보여요)",
    ],
    inApp: [
      "최고관리자: 설정 › 권한 설정 › AI 설정 탭에 키 붙여넣기 › 저장(서버 재시작 불필요)",
    ],
    links: [{ label: "OpenAI API keys", url: "https://platform.openai.com/api-keys" }],
  },
  naverShop: {
    issue: [
      "네이버 개발자센터(developers.naver.com) 로그인 › Application › 애플리케이션 등록",
      "사용 API에서 '검색' 선택 › 비로그인 오픈 API 서비스 환경 'WEB 설정'에 서비스 주소(예: http://127.0.0.1:3099) 입력 › 등록",
      "내 애플리케이션 › 개요에서 Client ID·Client Secret 복사",
    ],
    inApp: ["최고관리자: K 브랜드몰 › K 브랜드몰 관리 › 상품 탭 › [최저가 설정]에 Client ID·Secret 입력 › 저장(서버 재시작 불필요)", "상품·주문·배송 › 상품 관리 › [최저가 설정]에서도 같은 값을 넣을 수 있어요"],
    links: [{ label: "네이버 개발자센터", url: "https://developers.naver.com/apps/#/register" }],
  },
};
