// 공유 카드와 앱의 공유 버튼에서 같은 이미지·문구·주소를 사용한다.
export const LIVE_SLOGAN_MAX = 30;
export const LIVE_ROOM_TITLE_MAX = 30;
export const LIVE_SHARE_CARDS = {
  channel: {
    image: "/klivebox/site-imagery/live-channel-share.jpg",
    alt: "꽃이 핀 파란 가게 앞에서 셀러가 손을 흔드는 K 라이브 박스 채널",
    slogan: "오늘의 발견, 라이브로 만나요",
    detail: "방송 일정과 소개 상품을 미리 확인해 보세요.",
    background: "#f1f5ff", ink: "#142d56", accent: "#0050c8",
  },
  watch: {
    image: "/klivebox/site-imagery/live-watch-share.jpg",
    alt: "카메라 앞에서 셀러가 파란 가방을 소개하는 K 라이브 박스 방송",
    slogan: "바로 묻고, 함께 골라요",
    detail: "방송 중에는 채팅으로 궁금한 점을 물어보고 마음에 드는 상품을 담아 보세요.",
    background: "#fff0ec", ink: "#312238", accent: "#b2335d",
  },
} as const;

export type LiveShareKind = keyof typeof LIVE_SHARE_CARDS;

export function normalizeLiveSlogan(value?: string | null) {
  return (value ?? "").normalize("NFC").replace(/[\s\p{Cc}]+/gu, " ").trim();
}

export function liveSharePath(code: string, kind: LiveShareKind) {
  return `/live/${encodeURIComponent(code)}${kind === "watch" ? "/watch" : ""}`;
}

// 개인 셀러 또는 채널의 각 방송실에 배정된 프로필 ID. 진행 셀러와 대표 샵은 바뀔 수 있다.
export function liveRoomPath(roomId: string, kind: LiveShareKind) {
  return `/live-room/${encodeURIComponent(roomId)}${kind === "watch" ? "/watch" : ""}`;
}

// 첫 방송 전 대문 API에서만 사용한다. 방송 공유 코드에는 ~가 들어가지 않는다.
export const ROOM_CHANNEL_PREFIX = "room~";

export function liveShareTitle(kind: LiveShareKind, channel?: string, broadcast?: string) {
  const name = channel?.trim() || "K 라이브 박스";
  const title = broadcast?.trim().replace(/\s+/g, " ");
  if (!title || title === name) return `${name} ${kind === "watch" ? "라이브 쇼핑" : "라이브 채널"}`;
  return kind === "watch" ? `${title} | ${name}` : `${name} · ${title}`;
}

export function liveShareCard(kind: LiveShareKind, code: string, custom?: string | null) {
  const card = LIVE_SHARE_CARDS[kind];
  const slogan = normalizeLiveSlogan(custom);
  return {
    ...card,
    slogan: slogan || card.slogan,
    image: slogan ? `/api/live/${encodeURIComponent(code)}/share-card/${kind}.png` : card.image,
    description: `${slogan || card.slogan} · ${card.detail}`,
  };
}

// 1200×630 이미지의 왼쪽 영역에 최대 세 줄. 띄어쓰기가 없을 때도 그림을 가리지 않는다.
export function sloganLayout(value: string) {
  const slogan = normalizeLiveSlogan(value);
  // 하트와 변형 선택자 등 한 글자로 보이는 문자들을 한 줄에 유지한다.
  const chars = typeof Intl.Segmenter === "function"
    ? Array.from(new Intl.Segmenter("ko").segment(slogan), part => part.segment)
    : Array.from(slogan);
  const lines: string[] = [];
  const count = chars.length > 18 ? 3 : chars.length > 7 ? 2 : 1;
  for (let n = count; n > 1; n--) {
    const middle = Math.ceil(chars.length / n);
    const space = [middle, middle - 1, middle + 1, middle - 2, middle + 2]
      .find(i => i > 0 && chars[i] === " ");
    lines.push(chars.splice(0, space ?? middle).join(""));
    if (chars[0] === " ") chars.shift();
  }
  lines.push(chars.join(""));
  const longest = Math.max(1, ...lines.map(line => Array.from(line).reduce((width, char) => width + (char === " " ? 0.3 : 1), 0)));
  return { lines, fontSize: Math.min(68, Math.floor(410 / longest)) };
}

// 카카오 SDK를 쓰는 셀러 공유 버튼도 URL 미리보기와 동일한 카드를 보낸다.
export function shareLiveChannelOnKakao(title: string, url: string, code: string, slogan?: string | null) {
  const kakao = (window as Window & { Kakao?: { Share?: { sendDefault: (feed: object) => void } } }).Kakao;
  if (!kakao?.Share?.sendDefault) return false;
  const card = liveShareCard("channel", code, slogan);
  try {
    kakao.Share.sendDefault({
      objectType: "feed",
      content: {
        title, description: card.description, imageUrl: new URL(card.image, url).href,
        imageWidth: 1200, imageHeight: 630,
        link: { webUrl: url, mobileWebUrl: url },
      },
    });
    return true;
  } catch {
    return false;
  }
}
