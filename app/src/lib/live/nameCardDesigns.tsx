import React from "react";

/**
 * 상품명·가격 카드 디자인 목록 (2026-12-24 AI 비서)
 *
 * 디자인을 늘릴 때는 아래 배열에 항목을 추가만 하면 된다(id 는 1부터 빈 번호 없이).
 *  - 그림 크기는 800×800. 글씨 영역은 좌우 80px 여백 안(640px)에 둔다.
 *  - d.lines(최대 3줄)·d.fontSize 는 넘치지 않게 계산돼 들어온다. 줄 수·글씨 크기를 디자인에서 바꾸지 않는다.
 *  - pairs 에 [글씨색, 그 글씨 바로 뒤 배경색]을 모두 적는다. 검사(scripts/live-tests/ai-assistant-voice-sim.cjs)가
 *    밝기 차이 4.5 이상인지 확인한다. 색은 #RRGGBB 로만 쓴다.
 *  - 글씨 뒤에는 단색이나 아주 옅은 무늬만 둔다. 그라데이션·사진·그림자는 쓰지 않는다(서버가 그리는 방식의 제약).
 *  - 모든 묶음 요소에는 display: "flex" 가 있어야 한다. 그림 글자(이모지)·외부 그림 주소는 쓰지 않는다.
 */
export type NameCardData = { lines: string[]; fontSize: number; price: string; shop: string };
export type NameCardDesign = {
  id: number;
  label: string;
  pairs: [string, string][];
  render: (d: NameCardData) => React.ReactElement;
};

type Layout = "crown" | "corner" | "note" | "peek" | "footer";
type Palette = {
  paper: string;
  ink: string;
  price: [string, string];
  shape?: "pill" | "soft" | "ticket" | "plain";
  layout: Layout;
  art: React.ReactElement;
};

const row = { position: "absolute", display: "flex", alignItems: "center", whiteSpace: "nowrap", lineHeight: 1, letterSpacing: "-0.035em" } as const;

// Pretendard-ExtraBold.woff의 hmtx에서 ASCII 글자 폭을 0.01em 단위로 올림한 값.
const asciiAdvance = [
  23, 33, 38, 64, 64, 100, 67, 20, 41, 41, 57, 67, 30, 46, 30, 39, // U+0020 ~ U+002F
  69, 48, 62, 65, 67, 64, 66, 59, 66, 66, 30, 30, 67, 67, 67, 56, // U+0030 ~ U+003F
  88, 75, 65, 74, 71, 60, 57, 75, 73, 28, 56, 68, 55, 90, 71, 77, // U+0040 ~ U+004F
  63, 77, 64, 64, 66, 71, 75, 103, 71, 72, 66, 41, 39, 41, 48, 47, // U+0050 ~ U+005F
  48, 57, 62, 58, 62, 59, 38, 62, 62, 28, 28, 58, 28, 90, 62, 60, // U+0060 ~ U+006F
  62, 62, 41, 56, 39, 62, 58, 84, 57, 58, 57, 41, 38, 41, 67, // U+0070 ~ U+007E
];
const titleTracking = -0.045;

function textWidth(text: string, fontSize: number, tracking = 0) {
  let em = 0;
  for (const ch of text) {
    const advance = asciiAdvance[ch.charCodeAt(0) - 32] ?? (/[가-힣…]/.test(ch) ? 88 : 100);
    em += advance / 100 + tracking;
  }
  return Math.ceil(em * fontSize) + 6;
}

// 공통 줄 나누기는 영문을 0.6em으로 계산한다. W·M·%가 연속돼도 줄과 글씨
// 크기는 유지하고 640px을 넘는 줄의 가로 폭만 맞춘다.
function titleBox(line: string, fontSize: number): React.CSSProperties {
  const width = textWidth(line, fontSize, titleTracking);
  return width <= 632 ? { left: 84, width: 632 } : { left: 400 - width / 2, width, transform: `scaleX(${632 / width})` };
}

// 상품명과 가격이 차지하는 공간부터 계산한다. 그림은 글자 영역 밖에만 배치한다.
function card(id: number, label: string, style: Palette): NameCardDesign {
  const { paper, ink, price, layout, shape = "pill", art } = style;
  const crown = layout === "crown";
  const corner = layout === "corner" || layout === "note";
  const peek = layout === "peek";
  const [top, bottom] = crown ? [158, 678] : corner ? [186, 746] : [120, 654];
  const shopWidth = corner ? 412 : 624;
  const shopLeft = layout === "corner" ? 84 : layout === "note" ? 304 : 88;
  const shopAlign = layout === "corner" ? "flex-start" : layout === "note" ? "flex-end" : "center";

  return {
    id, label,
    pairs: [[ink, paper], price, [ink, paper]],
    render(d) {
      const left = layout === "note" && d.lines[0].length > 2;
      const lineHeight = d.fontSize * 1.08;
      const titleHeight = lineHeight * d.lines.length;
      const free = bottom - top - titleHeight;
      const height = Math.min(132, free - 20);
      const gap = Math.min(shape === "plain" ? 24 : 46, free - height);
      const titleY = top + (free - height - gap) / 2;
      const y = titleY + titleHeight + gap;
      const size = Math.min(96, Math.max(80, d.fontSize), Math.floor(height * 0.74), Math.floor(53600 / textWidth(d.price, 100)));
      const width = Math.max(350, textWidth(d.price, size) + 96);
      const x = left ? 84 : 400 - width / 2;
      const shopSize = Math.min(43, Math.floor(shopWidth * 100 / textWidth(d.shop, 100)));
      const shopY = crown ? 720 : corner ? Math.min(132, titleY / 2) : 87;

      // 장식의 기본 도안은 중심에서 상하 82px 이내다. 세 줄이 모두 큰 경우에만 그림을 줄인다.
      const artX = layout === "corner" ? 628 : layout === "note" ? 170 : 400;
      const artY = peek ? 748 : layout === "footer" ? (y + height + 800) / 2 : Math.min(145, titleY / 2);
      const scale = peek
        ? Math.min(1.42, (artY - y - height - 16) / 82)
        : Math.min(1.16, (layout === "footer" ? 800 - y - height - 24 : titleY - 22) / 164);

      return (
        <div style={{ display: "flex", width: 800, height: 800, backgroundColor: paper }}>
          <svg width="800" height="800" viewBox="0 0 800 800" style={{ position: "absolute", top: 0, left: 0 }}>
            <g transform={`translate(${artX} ${artY}) scale(${scale})`}>{art}</g>
            {shape !== "plain" && (
              <g transform={`translate(${x} ${y})`}>
                <rect width={width} height={height} rx={shape === "pill" ? height / 2 : 32} fill={price[1]} />
                {shape === "ticket" && <g fill={paper}>
                  <circle cy={height / 2} r="13" />
                  <circle cx={width} cy={height / 2} r="13" />
                </g>}
              </g>
            )}
          </svg>
          <div style={{ ...row, left: shopLeft, top: shopY - 28, width: shopWidth, height: 56, justifyContent: shopAlign, fontSize: shopSize, color: ink }}>
            {d.shop}
          </div>
          {d.lines.map((line, i) => (
            <div key={i} style={{ ...row, ...titleBox(line, d.fontSize), top: titleY + i * lineHeight, height: lineHeight, justifyContent: left ? "flex-start" : "center", color: ink, fontSize: d.fontSize, letterSpacing: `${titleTracking}em` }}>
              {line}
            </div>
          ))}
          <div style={{ ...row, left: x, top: y, width, height, justifyContent: "center", color: price[0], fontSize: size }}>
            {d.price}
          </div>
        </div>
      );
    },
  };
}

// next/og는 SVG 안에 사용자 컴포넌트 대신 도형을 직접 받는다.
function face(x: number, y: number, scale = 1, color = "#3E2A32") {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <g fill="#FF9196">
        <ellipse cx="-39" cy="10" rx="10" ry="6" />
        <ellipse cx="39" cy="10" rx="10" ry="6" />
      </g>
      <g fill={color}>
        <ellipse cx="-24" rx="5" ry="7" />
        <ellipse cx="24" rx="5" ry="7" />
      </g>
      <path d="M-8 7 Q0 19 8 7" stroke={color} strokeWidth="5" strokeLinecap="round" fill="none" />
    </g>
  );
}

function sparkle(x: number, y: number, r: number, fill: string) {
  return <path transform={`translate(${x} ${y}) scale(${r / 20})`} d="M0 -23 Q4 -4 20 0 Q4 4 0 23 Q-4 4 -20 0 Q-4 -4 0 -23Z" fill={fill} />;
}

function heart(x: number, y: number, scale: number, fill: string) {
  return <path transform={`translate(${x} ${y}) scale(${scale})`} d="M0 25 C-57 -9 -19 -42 0 -16 C19 -42 57 -9 0 25Z" fill={fill} />;
}

export const NAME_CARD_DESIGNS: NameCardDesign[] = [
  card(1, "하늘빛 쇼핑백", {
    layout: "crown", paper: "#E5F1FF", ink: "#153976", price: ["#FFFFFF", "#2357C1"],
    art: <g>
      <g transform="rotate(-7)">
        <path d="M-32 -13 V-33 A32 32 0 0 1 32 -33 V-13" fill="none" stroke="#2861CE" strokeWidth="11" />
        <path d="M-47 -34 H47 Q56 -34 58 -23 L66 46 Q68 63 50 63 H-50 Q-68 63 -66 46 L-58 -23 Q-56 -34 -47 -34Z" fill="#4582ED" />
        {heart(0, 14, 1.06, "#FFF7D5")}
      </g>
      {sparkle(-97, -15, 16, "#F2AA29")}
      {sparkle(92, -44, 10, "#4582ED")}
    </g>,
  }),
  card(2, "버터 토스트", {
    layout: "corner", paper: "#FFF3CD", ink: "#552E1C", price: ["#FFFFFF", "#954920"], shape: "soft",
    art: <g transform="rotate(8)">
      <path d="M-56 -4 C-111 -78 105 -93 56 -4 V46 Q56 63 39 63 H-39 Q-56 63 -56 46Z" fill="#FFF9E5" stroke="#C97B39" strokeWidth="11" />
      <rect x="-25" y="-45" width="50" height="34" rx="9" transform="rotate(-18)" fill="#FFCE43" />
      {face(0, 21, 0.87)}
    </g>,
  }),
  card(3, "하트 편지", {
    layout: "footer", paper: "#FFE6ED", ink: "#73203F", price: ["#A11954", "#FFE6ED"], shape: "plain",
    art: <g transform="rotate(-7)">
      <rect x="-84" y="-48" width="168" height="108" rx="15" fill="#FF94A8" />
      <path d="M-80 53 L-11 -3 Q0 -12 11 -3 L80 53 Q77 60 68 60 H-68 Q-77 60 -80 53Z" fill="#FFB8C5" />
      <path d="M-81 -40 Q-76 -48 -67 -48 H67 Q76 -48 81 -40 L12 11 Q0 20 -12 11Z" fill="#FFFAEF" />
      {heart(0, 8, 0.9, "#DF3B64")}
    </g>,
  }),
  card(4, "새싹 콩", {
    layout: "peek", paper: "#EBF8DA", ink: "#1B512D", price: ["#FFFFFF", "#24653C"],
    art: <g>
      <path d="M0 -27 Q-55 -34 -48 -78 Q-9 -80 0 -45 Q19 -78 54 -62 Q42 -23 0 -27" fill="#419355" />
      <ellipse cy="28" rx="90" ry="65" fill="#A4DB6D" />
      {face(0, -3, 1.08, "#214129")}
    </g>,
  }),
  card(5, "달빛 낮잠", {
    layout: "corner", paper: "#302D61", ink: "#FFF8EE", price: ["#352A63", "#FFE7A3"],
    art: <g>
      <path d="M0 -68 A69 69 0 1 0 63 29 Q-31 44 0 -68Z" fill="#FFE399" />
      <path d="M-49 2 Q-38 14 -28 2" fill="none" stroke="#51385A" strokeWidth="6" strokeLinecap="round" />
      <ellipse cx="-46" cy="19" rx="10" ry="5" fill="#FFAC91" />
      {sparkle(46, -30, 25, "#F7EDFF")}
      {sparkle(80, -56, 9, "#CDB7FF")}
    </g>,
  }),
  card(6, "살구빛 병아리", {
    layout: "note", paper: "#FFE5CE", ink: "#593037", price: ["#FFFFFF", "#AD3A27"], shape: "ticket",
    art: <g>
      <path d="M-5 -42 Q-42 -78 -12 -69 Q2 -65 3 -52 Q27 -80 28 -60 Q28 -49 10 -43" fill="#F7853F" />
      <path d="M-72 10 C-71 -75 71 -75 72 10 C82 84 -82 84 -72 10" fill="#FFD04E" />
      <circle cx="-27" r="6" fill="#542F29" /><circle cx="27" r="6" fill="#542F29" />
      <ellipse cy="14" rx="17" ry="10" fill="#EE742B" />
      <path d="M-56 17 H-42 M42 17 H56" stroke="#FF9183" strokeWidth="10" strokeLinecap="round" />
    </g>,
  }),
  card(7, "데이지 한 송이", {
    layout: "crown", paper: "#165549", ink: "#FFFBE9", price: ["#18483E", "#CFF4D9"], shape: "soft",
    art: <g>
      {Array.from({ length: 8 }, (_, i) => <ellipse key={i} cy="-45" rx="20" ry="30" fill="#FFFDF0" transform={`rotate(${45 * i})`} />)}
      <circle r="37" fill="#FFCB52" />
      {face(0, -3, 0.59)}
    </g>,
  }),
  card(8, "우유 토끼", {
    layout: "peek", paper: "#F4E8FF", ink: "#4C2B6A", price: ["#663197", "#F4E8FF"], shape: "plain",
    art: <g>
      <g fill="#FFFEFA">
        <ellipse cx="-32" cy="-31" rx="23" ry="51" transform="rotate(-11 -32 -31)" />
        <ellipse cx="32" cy="-31" rx="23" ry="51" transform="rotate(11 32 -31)" />
        <ellipse cy="23" rx="79" ry="56" />
      </g>
      <path d="M-36 -61 L-31 -40 M36 -61 L31 -40" stroke="#FFC0D1" strokeWidth="13" strokeLinecap="round" />
      {face(0, 0)}
    </g>,
  }),
  card(9, "분홍 고양이", {
    layout: "corner", paper: "#FFE1DA", ink: "#542839", price: ["#FFEDED", "#902D4F"],
    art: <g transform="rotate(7)">
      <path d="M-74 -4 L-66 -56 Q-63 -76 -47 -61 L-19 -39 Q0 -45 19 -39 L47 -61 Q63 -76 66 -56 L74 -4 C97 84 -97 84 -74 -4Z" fill="#FF968B" />
      <path d="M-57 -47 L-40 -34 L-59 -25Z M57 -47 L40 -34 L59 -25Z" fill="#FFF0DA" />
      {face(0, 9, 1.08)}
      <path d="M-64 9 L-92 3 M-64 22 L-91 27 M64 9 L92 3 M64 22 L91 27" stroke="#73344E" strokeLinecap="round" strokeWidth="5" />
    </g>,
  }),
  card(10, "아기 고래", {
    layout: "footer", paper: "#DEF6FA", ink: "#0B405B", price: ["#FFFFFF", "#076384"],
    art: <g>
      <path d="M-83 17 C-82 -49 3 -50 33 -4 Q60 36 76 4 Q49 -8 55 -32 Q77 -31 84 -16 Q92 -35 115 -35 Q118 -10 93 1 C86 79 -87 83 -83 17Z" fill="#3A92CB" />
      <path d="M-77 34 Q-22 51 53 33 Q-26 86 -77 34" fill="#FCFFF9" />
      <circle cx="-50" cy="8" r="6" fill="#183E5D" />
      <ellipse cx="-39" cy="21" rx="10" ry="5" fill="#FFB4B3" />
      <path d="M-30 -47 Q-32 -66 -51 -67 M-19 -48 Q-15 -65 1 -66" fill="none" stroke="#49B6CA" strokeWidth="10" strokeLinecap="round" />
    </g>,
  }),
  card(11, "체리 한 쌍", {
    layout: "corner", paper: "#FFF4EB", ink: "#622336", price: ["#FFFFFF", "#B32245"], shape: "ticket",
    art: <g>
      <path d="M-50 19 Q-10 0 10 -61 Q12 -18 47 24" stroke="#40755A" strokeWidth="7" strokeLinecap="round" fill="none" />
      <path d="M5 -54 Q-42 -87 -70 -50 Q-38 -26 5 -54Z" fill="#5E9F64" />
      <circle cx="-51" cy="25" r="39" fill="#F33E58" />
      <circle cx="42" cy="37" r="39" fill="#CE254E" />
      <path d="M-73 19 Q-71 11 -63 8 M20 31 Q22 23 30 20" stroke="#FFDED7" strokeWidth="8" fill="none" strokeLinecap="round" />
    </g>,
  }),
  card(12, "무지개 구름", {
    layout: "crown", paper: "#CDE9FF", ink: "#1A3A76", price: ["#133C92", "#FFFFFF"],
    art: <g>
      <path d="M-73 17 A73 73 0 0 1 73 17" stroke="#FF8798" strokeWidth="20" fill="none" />
      <path d="M-53 17 A53 53 0 0 1 53 17" stroke="#FFCC54" strokeWidth="20" fill="none" />
      <path d="M-33 17 A33 33 0 0 1 33 17" stroke="#40BEA1" strokeWidth="20" fill="none" />
      <path d="M-74 62 A32 32 0 1 1 -62 0 A43 43 0 0 1 5 -5 A32 32 0 0 1 60 5 A29 29 0 1 1 69 62Z" fill="#FFFFFF" />
      {face(0, 23, 0.88, "#233C66")}
    </g>,
  }),
  card(13, "딸기 한 알", {
    layout: "note", paper: "#FFEAF0", ink: "#7C183C", price: ["#FFFFFF", "#AD214F"], shape: "soft",
    art: <g transform="rotate(-13)">
      <path d="M-64 -3 Q-71 -53 0 -43 Q71 -53 64 -3 C54 44 17 74 0 74 C-17 74 -54 44 -64 -3Z" fill="#F6536C" />
      <path d="M0 -39 Q-40 -72 -57 -44 L-30 -31 L-47 -15 Q-19 -10 0 -28 Q19 -10 47 -15 L30 -31 L57 -44 Q39 -71 0 -39" fill="#347653" />
      <path d="M0 -40 Q-7 -63 10 -69" fill="none" stroke="#347653" strokeWidth="10" strokeLinecap="round" />
      {[-37,0,37].map(x => <ellipse key={x} cx={x} cy="4" rx="5" ry="8" fill="#FFF3CE" />)}
      <ellipse cx="-17" cy="33" rx="5" ry="8" fill="#FFF3CE" /><ellipse cx="17" cy="33" rx="5" ry="8" fill="#FFF3CE" />
    </g>,
  }),
  card(14, "꿀벌 산책", {
    layout: "footer", paper: "#FFEA94", ink: "#432C1D", price: ["#FFF3BA", "#583623"],
    art: <g transform="rotate(-9)">
      <path d="M-23 -15 C-99 -106 -18 -83 -8 -34 C-1 -104 86 -77 10 -11" fill="#FFFCF0" />
      <path d="M55 0 L91 10 L55 19Z" fill="#5C3526" />
      <rect x="-80" y="-35" width="152" height="94" rx="47" fill="#FFB828" />
      <path d="M-5 -35 H13 V59 H-5Z M34 -34 Q44 -32 52 -27 V51 Q44 57 34 58Z" fill="#5C3526" />
      {face(-42, 7, 0.6)}
    </g>,
  }),
  card(15, "모카 곰돌이", {
    layout: "peek", paper: "#F2E3CE", ink: "#402C24", price: ["#FFFFFF", "#694331"], shape: "soft",
    art: <g>
      <circle cx="-66" cy="-32" r="32" fill="#BE815B" />
      <circle cx="66" cy="-32" r="32" fill="#BE815B" />
      <circle cx="-66" cy="-32" r="17" fill="#875238" />
      <circle cx="66" cy="-32" r="17" fill="#875238" />
      <ellipse cy="15" rx="87" ry="70" fill="#C68B61" />
      <ellipse cy="10" rx="26" ry="21" fill="#FFEDC8" />
      <g fill="#402C24"><circle cx="-37" cy="-9" r="6" /><circle cx="37" cy="-9" r="6" /><ellipse rx="10" ry="7" /></g>
      <path d="M0 4 V12 M-11 15 Q-6 19 0 12 Q6 19 11 15" fill="none" stroke="#402C24" strokeWidth="4" strokeLinecap="round" />
    </g>,
  }),
  card(16, "라일락 리본", {
    layout: "crown", paper: "#ECE4FF", ink: "#40245C", price: ["#FFFFFF", "#694298"],
    art: <g>
      <path d="M-10 -9 Q-25 29 -74 50 L-48 52 L-46 75 Q-9 46 0 11 Q9 46 46 75 L48 52 L74 50 Q25 29 10 -9" fill="#9E75D3" />
      <path d="M-7 -16 C-100 -110 -124 70 -5 9 H5 C124 70 100 -110 7 -16Z" fill="#B48AE9" />
      <path d="M-51 -16 Q0 6 51 -16" stroke="#8655BE" strokeWidth="7" strokeLinecap="round" fill="none" />
      <rect x="-20" y="-29" width="40" height="48" rx="16" fill="#7644B3" />
      {sparkle(-126, 13, 13, "#995FDA")}{sparkle(122, -29, 17, "#FFFFFF")}
    </g>,
  }),
  card(17, "웃는 귤", {
    layout: "corner", paper: "#FFD8A4", ink: "#542B1E", price: ["#963719", "#FFFAEA"],
    art: <g>
      <ellipse cy="15" rx="76" ry="60" fill="#FF882D" />
      <path d="M-3 -44 Q26 -83 67 -69 Q50 -31 -3 -44" fill="#34734C" />
      <path d="M0 -38 L-10 -62" stroke="#34734C" strokeWidth="10" strokeLinecap="round" />
      {face(0, 16, 1.08)}
    </g>,
  }),
  card(18, "눈밭 펭귄", {
    layout: "peek", paper: "#DBF2F3", ink: "#163353", price: ["#FFFFFF", "#244469"],
    art: <g>
      <path d="M-81 62 V26 Q-79 -75 0 -75 Q79 -75 81 26 V62Z" fill="#284566" />
      <path d="M-62 62 V26 Q-60 -64 0 -30 Q60 -64 62 26 V62Z" fill="#FAFDFF" />
      <circle cx="-25" cy="-10" r="6" fill="#172B4C" /><circle cx="25" cy="-10" r="6" fill="#172B4C" />
      <ellipse cy="5" rx="14" ry="8" fill="#FFB02D" />
      <circle cx="-110" cy="-29" r="11" fill="#FFFFFF" /><circle cx="103" cy="-52" r="7" fill="#FFFFFF" />
    </g>,
  }),
  card(19, "크림 라테", {
    layout: "note", paper: "#F8F1E3", ink: "#493334", price: ["#7B3925", "#F8F1E3"], shape: "plain",
    art: <g>
      <circle cx="57" cy="4" r="29" stroke="#BA785B" fill="none" strokeWidth="14" />
      <path d="M-79 -28 H52 V5 Q52 60 -13 60 Q-79 60 -79 5Z" fill="#D98965" />
      <path d="M-78 62 H53" stroke="#99583D" strokeWidth="10" strokeLinecap="round" />
      {heart(-14, 8, 0.78, "#FFFAEA")}
      <path d="M-26 -46 C-15 -56 -36 -62 -26 -75 M1 -46 C12 -56 -9 -62 1 -75" stroke="#C09B83" strokeWidth="7" strokeLinecap="round" fill="none" />
    </g>,
  }),
  card(20, "별사탕", {
    layout: "crown", paper: "#493260", ink: "#FFF8E8", price: ["#482855", "#FFCEE0"], shape: "ticket",
    art: <g>
      <path d="M-19 -59 Q0 -95 19 -59 L32 -36 L62 -31 Q99 -26 71 3 L51 23 L54 50 Q60 84 27 70 L0 57 L-27 70 Q-60 84 -54 50 L-51 23 L-71 3 Q-99 -26 -62 -31 L-32 -36Z" fill="#FFDF78" />
      {face(0, 3, 0.9)}
      {sparkle(-115, 27, 17, "#FFA8D6")}{sparkle(117, -49, 13, "#FFFFFF")}
    </g>,
  }),
];

/** 새 상품에 쓸 디자인 번호를 무작위로 고른다 */
export function pickNameCardDesign(rand: () => number = Math.random): number {
  const i = Math.min(NAME_CARD_DESIGNS.length - 1, Math.floor(rand() * NAME_CARD_DESIGNS.length));
  return NAME_CARD_DESIGNS[i].id;
}

/** 번호에 맞는 디자인. 없는 번호(디자인을 줄였을 때 등)는 첫 번째 디자인 */
export function findNameCardDesign(id: number | null | undefined): NameCardDesign {
  return NAME_CARD_DESIGNS.find((d) => d.id === id) ?? NAME_CARD_DESIGNS[0];
}
