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

type Align = "left" | "center" | "right";
type Pair = [string, string];
type Plate = (width: number, height: number, fill: string, x: number) => React.ReactElement;
type Card = {
  title: Pair;
  align?: Align;
  shop: { colors: Pair; y: number; align?: Align; width?: number };
  price: { colors: Pair; plate?: Plate; align?: Align; fixedBottom?: boolean };
  top?: number;
  bottom?: number;
  art: () => React.ReactElement;
};

// next/og가 SVG를 곧바로 직렬화할 수 있도록 도형만 반환한다.
const repeat = (n: number, draw: (i: number) => React.ReactElement) =>
  Array.from({ length: n }, (_, i) => <g key={i}>{draw(i)}</g>);

const mirror = (shapes: React.ReactElement) =>
  repeat(2, i => <g transform={i ? "translate(800 0) scale(-1 1)" : "translate(0 0)"}>{shapes}</g>);

const spark = (x: number, y: number, r: number, fill: string) => (
  <path transform={`translate(${x} ${y}) scale(${r / 20})`} fill={fill}
    d="M0 -24 Q3 -3 20 0 Q3 3 0 24 Q-3 3 -20 0 Q-3 -3 0 -24Z" />
);

const heart = (x: number, y: number, r: number, fill: string, turn = 0) => (
  <path transform={`translate(${x} ${y}) rotate(${turn}) scale(${r / 30})`} fill={fill}
    d="M0 26 C-5 22 -30 6 -30 -10 C-30 -28 -9 -33 0 -17 C9 -33 30 -28 30 -10 C30 6 5 22 0 26Z" />
);

function rounded(radius: number, stroke?: string): Plate {
  return function roundedPlate(w, h, fill) {
    return <rect width={w} height={h} rx={radius} fill={fill} stroke={stroke} strokeWidth="4" />;
  };
}

const pill = rounded(72);
const oval: Plate = (w, h, fill) => (
  <rect x="-10" width={w + 20} height={h} rx={w * 0.27} ry={h / 2} fill={fill} />
);

const leftAt = (align: Align, width: number) => align === "center" ? 400 - width / 2 : align === "right" ? 720 - width : 80;
const justify = { left: "flex-start", center: "center", right: "flex-end" } as const;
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

function card(id: number, label: string, style: Card): NameCardDesign {
  const { title, shop, price, align = "center", top = 154, bottom = 705 } = style;
  const shopAlign = shop.align ?? align;
  const shopWidth = shop.width ?? 640;
  return {
    id,
    label,
    pairs: [title, price.colors, shop.colors],
    render(d) {
      // 한 글자 이름이 화면 한쪽에 치우치지 않게 한다.
      const shortName = d.lines.length === 1 && d.lines[0].length <= 2;
      const titleAlign = shortName ? "center" : align;
      const lineHeight = d.fontSize * 1.08;
      const titleHeight = lineHeight * d.lines.length;
      const free = bottom - top - titleHeight;
      const height = Math.min(132, free - 18);
      const gap = Math.min(54, free - height);
      const slack = free - height - gap;
      const titleY = top + slack * (price.fixedBottom ? 0.4 : 0.5);
      const y = price.fixedBottom ? bottom - height : titleY + titleHeight + gap;

      // 상품명이 길어도 가격은 독립적으로 크게 배치한다. 숫자 폭과 원 단위까지 포함한다.
      const size = Math.min(94, Math.max(76, d.fontSize), Math.floor(height * 0.72), Math.floor(53600 / textWidth(d.price, 100)));
      const width = Math.max(354, textWidth(d.price, size) + 96);
      const x = leftAt(shortName ? "center" : price.align ?? align, width);
      const shopSize = Math.min(42, Math.floor(shopWidth * 100 / textWidth(d.shop, 100)));
      return (
        <div style={{ display: "flex", width: 800, height: 800, backgroundColor: title[1] }}>
          <svg width="800" height="800" viewBox="0 0 800 800" style={{ position: "absolute", top: 0, left: 0 }}>
            {style.art()}
            {price.plate && <g transform={`translate(${x} ${y})`}>{price.plate(width, height, price.colors[1], x)}</g>}
          </svg>
          <div style={{ ...row, left: leftAt(shopAlign, shopWidth), top: shop.y - 28, width: shopWidth, height: 56, justifyContent: justify[shopAlign], fontSize: shopSize, color: shop.colors[0] }}>
            {d.shop}
          </div>
          {d.lines.map((line, i) => (
            <div key={i} style={{ ...row, ...titleBox(line, d.fontSize), top: titleY + i * lineHeight, height: lineHeight, justifyContent: justify[titleAlign], color: title[0], fontSize: d.fontSize, letterSpacing: `${titleTracking}em` }}>
              {line}
            </div>
          ))}
          <div style={{ ...row, left: x, top: y, width, height, justifyContent: "center", color: price.colors[0], fontSize: size }}>
            {d.price}
          </div>
        </div>
      );
    },
  };
}

const shoppingBag = card(1, "코발트 쇼핑백", {
  title: ["#FFFFFF", "#1644CD"], top: 154, bottom: 684,
  shop: { colors: ["#FFFFFF", "#1644CD"], y: 733, width: 440 },
  price: { colors: ["#122859", "#FFE75A"], plate: pill },
  art: () => (
    <g>
      <g transform="translate(400 88) rotate(-9)">
        <path d="M-27 -7 V-25 A27 27 0 0 1 27 -25 V-7" fill="none" stroke="#FFFFFF" strokeWidth="9" />
        <path d="M-51 -20 H51 L60 55 H-60Z" fill="#FFE75A" />
        <path d="M-24 9 Q0 51 24 9" fill="none" stroke="#122859" strokeWidth="8" strokeLinecap="round" />
      </g>
      {mirror(<g>
        {spark(287, 87, 21, "#FFFFFF")}
        {spark(235, 122, 9, "#9CC9FF")}
        <path d="M0 630 Q34 737 163 800 M0 690 Q36 759 87 800" stroke="#5B96FF" strokeWidth="18" fill="none" />
      </g>)}
    </g>
  ),
});

const storefront = card(2, "버터 마켓", {
  title: ["#163D32", "#FFFAE7"], top: 182, bottom: 738,
  shop: { colors: ["#355C43", "#FFFAE7"], y: 135, width: 448 },
  price: {
    colors: ["#FFFFFF", "#145840"],
    plate: (w, h, fill) => (
      <g>
        <rect width={w} height={h} rx="22" fill={fill} />
        <circle cx="24" cy={h / 2} r="7" fill="#FFE064" />
        <circle cx={w - 24} cy={h / 2} r="7" fill="#FFE064" />
      </g>
    ),
  },
  art: () => (
    <g>
      {repeat(10, i => (
        <path transform={`translate(${80 * i} 0)`} d="M0 0 H80 V42 A40 40 0 0 1 0 42Z" fill={i % 2 ? "#FFE698" : "#FFBA31"} />
      ))}
      <path d="M82 135 H145 M655 135 H718" stroke="#CC913D" strokeWidth="5" />
      <rect y="760" width="800" height="40" fill="#FFE698" />
      {repeat(10, i => <rect x={i * 80} y="760" width="40" height="40" fill="#FFBA31" />)}
    </g>
  ),
});

const loveLetter = card(3, "로즈 레터", {
  title: ["#751631", "#FFECF0"], top: 169, bottom: 699, align: "left",
  shop: { colors: ["#9D2946", "#FFECF0"], y: 95, width: 415 },
  price: { colors: ["#FFFFFF", "#BA194A"], plate: rounded(24) },
  art: () => (
    <g>
      <path d="M80 138 H315 M495 74 q25 -18 52 0 t52 0 M495 92 q25 -18 52 0 t52 0 M495 110 q25 -18 52 0 t52 0" fill="none" stroke="#E69DAF" strokeWidth="4" />
      <g transform="translate(661 87) rotate(10)">
        <rect x="-55" y="-63" width="110" height="126" fill="#F96F92" stroke="#F96F92" strokeWidth="10" strokeDasharray="9 8" />
        <rect x="-46" y="-53" width="92" height="106" fill="none" stroke="#FFECF0" strokeWidth="4" />
        {heart(0, 0, 35, "#FFECF0")}
      </g>
      <path d="M0 677 L400 750 L800 677 V800 H0Z" fill="#F79BB3" />
      <path d="M0 800 L400 722 L800 800Z" fill="#FFBAC9" />
      {heart(400, 742, 37, "#BA194A", -6)}
    </g>
  ),
});

const sprint = card(4, "라임 트랙", {
  title: ["#151F18", "#D8FC55"], align: "left",
  shop: { colors: ["#203626", "#D8FC55"], y: 97, width: 420 },
  price: {
    colors: ["#E2FF72", "#151F18"], align: "right",
    plate: (w, h, fill) => <path d={`M25 0 H${w + 15} L${w - 25} ${h} H-15Z`} fill={fill} />,
  },
  art: () => (
    <g>
      {repeat(3, i => (
        <path transform={`translate(${540 + i * 60} 60)`} d="M0 0 H44 L72 36 L31 72 H-13 L27 36Z" fill={["#88B83F", "#476E22", "#151F18"][i]} />
      ))}
      {repeat(4, i => (
        <path transform={`translate(0 ${i * 25})`} d="M-16 612 Q100 730 306 730 H816" fill="none" stroke="#85BD3F" strokeWidth="12" />
      ))}
    </g>
  ),
});

const moon = card(5, "한밤의 궤도", {
  title: ["#FFF7E5", "#352264"], align: "left", top: 175, bottom: 722,
  shop: { colors: ["#E8D6FF", "#352264"], y: 100, width: 420 },
  price: { colors: ["#332458", "#E2CBFF"], align: "center", plate: oval },
  art: () => (
    <g>
      <ellipse cx="647" cy="92" rx="124" ry="32" transform="rotate(-19 647 92)" fill="none" stroke="#A98CEE" strokeWidth="4" />
      <path d="M660 29 A65 65 0 1 0 706 111 A61 61 0 0 1 660 29" fill="#FFDE8D" />
      {spark(687, 66, 19, "#FFFFFF")}
      {spark(544, 66, 14, "#D7B2FD")}
      {spark(736, 155, 13, "#FFFFFF")}
      <path d="M0 654 Q110 782 380 744 T800 710 V800 H0Z" fill="#614293" />
      <path d="M0 727 Q160 700 410 774 T800 700 V800 H0Z" fill="#8A6FD4" />
      {spark(43, 604, 20, "#FCE5BB")}
      {spark(746, 545, 13, "#DFCDFF")}
    </g>
  ),
});

const sea = card(6, "오후의 바다", {
  title: ["#143353", "#FFE6C4"], top: 158, bottom: 745,
  shop: { colors: ["#143353", "#FFE6C4"], y: 99, width: 388, align: "right" },
  price: {
    colors: ["#FFFFFF", "#025A82"], fixedBottom: true,
    plate: (_w, h, fill, x) => (
      <g transform={`translate(${-x} 0)`}>
        <path d={`M0 -20 Q100 -42 200 -20 T400 -20 T600 -20 T800 -20 V${h + 140} H0Z`} fill={fill} />
        <path transform={`translate(0 ${h + 20})`} d="M0 0 Q100 -24 200 0 T400 0 T600 0 T800 0 V90 H0Z" fill="#279BC2" />
      </g>
    ),
  },
  art: () => (
    <g>
      <path d="M80 116 A71 71 0 0 1 222 116" fill="#FF8256" />
      <path d="M45 116 H261 M94 134 H171 M183 134 H211" stroke="#187D94" fill="none" strokeWidth="7" strokeLinecap="round" />
      <path d="M201 64 Q220 56 237 74 Q251 50 270 54 M152 35 Q168 33 180 44 Q190 29 203 27" fill="none" stroke="#143353" strokeWidth="5" strokeLinecap="round" />
    </g>
  ),
});

const flower = (x: number, y: number, scale: number, fill: string) => (
  <g transform={`translate(${x} ${y}) scale(${scale})`}>
    {repeat(8, i => <ellipse cy="-43" rx="22" ry="38" transform={`rotate(${i * 45})`} fill={fill} />)}
    <circle r="28" fill="#FFC958" />
  </g>
);

const garden = card(7, "양귀비 정원", {
  title: ["#FFFAE6", "#004735"], top: 146, bottom: 678,
  shop: { colors: ["#FFFAE6", "#004735"], y: 87, width: 374 },
  price: { colors: ["#003B2D", "#FFD0DC"], plate: pill },
  art: () => (
    <g>
      {mirror(<g>
        <path d="M94 46 Q158 6 195 55 Q146 84 94 46 M51 122 Q93 149 64 204 Q24 180 51 122 M78 698 Q85 614 153 634 Q134 692 78 698 M168 782 Q223 694 295 727 Q275 776 168 782" fill="#8EBF60" />
        {flower(53, 53, 1.18, "#FE8EAD")}
        {flower(152, 114, 0.42, "#FFF7D5")}
        {flower(26, 690, 0.84, "#FFF7D5")}
        {flower(135, 779, 1.16, "#FD724F")}
        {flower(342, 746, 0.5, "#FDA6B5")}
      </g>)}
    </g>
  ),
});

const label = card(8, "스튜디오 라벨", {
  title: ["#12151A", "#FBFAF5"], align: "left", top: 170, bottom: 725,
  shop: { colors: ["#12151A", "#FBFAF5"], y: 99, width: 410 },
  price: {
    colors: ["#183ACB", "#FBFAF5"], align: "right", fixedBottom: true,
    plate: (_w, _h, _fill, x) => <path d={`M${80 - x} -8 h640`} stroke="#12151A" strokeWidth="4" />,
  },
  art: () => (
    <g>
      <path d="M80 152 H720 M80 749 H720" stroke="#12151A" strokeWidth="4" />
      {repeat(17, i => <rect x={539 + i * 11} y="63" width={[6, 2, 4, 7, 3][i % 5]} height="66" fill="#12151A" />)}
      <g transform="translate(99 660)" fill="#183ACB">
        {repeat(3, i => <rect x="-6" y="-25" width="12" height="50" transform={`rotate(${i * 60})`} />)}
      </g>
    </g>
  ),
});

const bubble = card(9, "핑크 토크", {
  title: ["#682049", "#FFFFFF"], top: 91, bottom: 626,
  shop: { colors: ["#581536", "#FF90C4"], y: 718, width: 416, align: "right" },
  price: { colors: ["#FFFFFF", "#A0175E"], plate: pill },
  art: () => (
    <g>
      <rect width="800" height="800" fill="#FF90C4" />
      <path d="M45 145 Q45 43 147 43 H653 Q755 43 755 145 V555 Q755 657 653 657 H300 Q240 724 98 743 Q177 686 175 657 H147 Q45 657 45 555Z" fill="#FFFFFF" />
      {repeat(3, i => <circle cx={603 + 43 * i} cy="46" r="24" fill={["#FECC5A", "#C62D7E", "#682049"][i]} />)}
    </g>
  ),
});

const deco = card(10, "아르데코", {
  title: ["#FFF7DE", "#10243E"], top: 152, bottom: 689,
  shop: { colors: ["#F9D49C", "#10243E"], y: 107, width: 392 },
  price: {
    colors: ["#F9D49C", "#10243E"],
    plate: (w) => (
      <g transform={`translate(${w / 2} 0)`}>
        <path d="M-114 0 H-25 M25 0 H114" stroke="#DEA455" strokeWidth="3" />
        <path d="M0 -9 L16 0 L0 9 L-16 0Z" fill="#F9D49C" />
      </g>
    ),
  },
  art: () => (
    <g>
      <g fill="none" stroke="#C7964E" strokeWidth="3">
        <rect x="31" y="31" width="738" height="738" />
        {repeat(4, i => (
          <g transform={`rotate(${i * 90} 400 400)`}>
            <path d="M31 160 H48 A112 112 0 0 0 160 48 V31 M48 640 V160 M31 31 L128 128 M31 31 L82 154 M31 31 L154 82" />
            <path d="M31 31 L100 67 L67 100Z" fill="#C7964E" />
          </g>
        ))}
      </g>
      {spark(400, 713, 24, "#F9D49C")}
      {spark(350, 713, 10, "#C7964E")}
      {spark(450, 713, 10, "#C7964E")}
    </g>
  ),
});

const record = card(11, "레트로 레코드", {
  title: ["#FFF4CC", "#B71630"], align: "left", top: 178, bottom: 700,
  shop: { colors: ["#FFF4CC", "#B71630"], y: 101, width: 413 },
  price: {
    colors: ["#7C1121", "#FFF4CC"], align: "left",
    plate: (w, h, fill, x) => x === 80
      ? <rect x="-160" width={w + 160} height={h} rx={h / 2} fill={fill} />
      : pill(w, h, fill, x),
  },
  art: () => (
    <g>
      <path d="M80 148 H244 M260 148 H329" stroke="#FF9276" strokeWidth="6" />
      <g transform="translate(651 76)">
        <circle r="90" fill="#291920" />
        {repeat(3, i => <circle r={49 + i * 14} stroke="#60454B" strokeWidth="2" fill="none" />)}
        <circle r="32" fill="#FFD46E" />
        <circle r="9" fill="#B71630" />
        <path d="M-75 -31 A82 82 0 0 1 -27 -78 M75 31 A82 82 0 0 1 27 78" fill="none" stroke="#FFF4CC" strokeWidth="5" strokeLinecap="round" />
      </g>
      {spark(530, 95, 18, "#FFF4CC")}
      {repeat(3, i => (
        <path transform={`translate(0 ${i * 22})`} d="M-24 730 Q76 684 176 730 T376 730 T576 730 T776 730 T976 730" fill="none" stroke={["#FF8E70", "#FFBB55", "#FFF4CC"][i]} strokeWidth="14" />
      ))}
    </g>
  ),
});

const cloud = (x: number, y: number, scale: number) => (
  <path transform={`translate(${x} ${y}) scale(${scale})`} fill="#FFFFFF"
    d="M-68 30 C-119 30 -108 -34 -64 -21 C-52 -75 23 -80 36 -26 C79 -41 116 24 63 30Z" />
);

const airMail = card(12, "종이비행기", {
  title: ["#143F81", "#C0ECFF"], align: "left", top: 168, bottom: 698,
  shop: { colors: ["#144D86", "#C0ECFF"], y: 86, width: 397 },
  price: { colors: ["#FFFFFF", "#164FAF"], plate: pill, align: "right" },
  art: () => (
    <g>
      <path d="M428 151 C504 178 547 56 506 59 C455 64 536 162 610 92" stroke="#447ACA" strokeWidth="4" strokeDasharray="10 9" fill="none" />
      <path d="M580 67 L739 23 L690 151 L648 106Z" fill="#FFFFFF" />
      <path d="M630 90 L739 23 L647 107 L620 135Z" fill="#69A2FF" />
      <path d="M647 107 L620 135 L661 122Z" fill="#2762C8" />
      {cloud(40, 774, 1.87)}
      {cloud(242, 792, 1.23)}
      {cloud(433, 829, 1.7)}
      {cloud(649, 831, 1.5)}
      {cloud(790, 742, 1.11)}
    </g>
  ),
});

const pixel = card(13, "픽셀 랜드", {
  title: ["#112D50", "#BEF6DD"], top: 147, bottom: 702,
  shop: { colors: ["#112D50", "#BEF6DD"], y: 93, width: 390 },
  price: {
    colors: ["#142F41", "#FFDD68"],
    plate: (w, h, fill) => (
      <path d={`M0 19 H19 V0 H${w - 19} V19 H${w} V${h - 19} H${w - 19} V${h} H19 V${h - 19} H0Z`} fill={fill} stroke="#142F41" strokeWidth="7" />
    ),
  },
  art: () => (
    <g>
      {mirror(<g>
        <path d="M65 72 H85 V52 H106 V72 H126 V92 H146 V113 H126 V134 H106 V154 H85 V134 H65 V113 H45 V92 H65Z" fill="#FF7F8D" />
        <rect x="85" y="92" width="21" height="21" fill="#FFFFFF" />
        <path d="M0 800 V621 H30 V659 H60 V696 H86 V740 H148 V768 H245 V800Z" fill="#48B894" />
        <path d="M0 800 V729 H62 V755 H94 V800Z" fill="#158475" />
        <path d="M146 752 V721 M167 763 V747 H187" fill="none" stroke="#158475" strokeWidth="13" />
        <path d="M133 721 H120 V696 H133 V683 H158 V696 H171 V721 H158 V734 H133Z" fill="#FFFFFF" />
        <rect x="135" y="698" width="21" height="21" fill="#FFAE46" />
      </g>)}
      {repeat(8, i => <rect x={100 * i} y="769" width="100" height="31" fill={i % 2 ? "#145973" : "#158475"} />)}
    </g>
  ),
});

const cinema = card(14, "시네마 티켓", {
  title: ["#281A2B", "#FFCF50"], top: 130, bottom: 664,
  shop: { colors: ["#5D2E23", "#FFCF50"], y: 725, width: 447 },
  price: {
    colors: ["#FFF9DE", "#AE2237"],
    plate: (w, h, fill) => (
      <g>
        <path d={`M0 0 H${w} V${h / 2 - 12} a12 12 0 0 0 0 24 V${h} H0 V${h / 2 + 12} a12 12 0 0 0 0 -24Z`} fill={fill} />
        <path d={`M32 9 V${h - 9} M${w - 32} 9 V${h - 9}`} stroke="#FFCF50" strokeWidth="3" strokeDasharray="7 6" />
      </g>
    ),
  },
  art: () => (
    <g>
      <rect width="800" height="84" fill="#281A2B" />
      {repeat(13, i => <rect x={i * 62 + 11} y="26" width="36" height="32" rx="5" fill="#FFCF50" />)}
      <path d="M0 674 H800" stroke="#885014" strokeWidth="3" strokeDasharray="12 11" />
      {mirror(<g>
        <circle cy="674" r="50" fill="#281A2B" />
        {spark(124, 726, 22, "#AE2237")}
      </g>)}
    </g>
  ),
});

const peaks = card(15, "온빛 산수", {
  title: ["#273D38", "#F7F0DC"], align: "left", top: 163, bottom: 703,
  shop: { colors: ["#733A25", "#F7F0DC"], y: 104, width: 390 },
  price: { colors: ["#FFFFFF", "#834125"], plate: rounded(12) },
  art: () => (
    <g>
      <circle cx="637" cy="94" r="62" fill="#E47146" />
      <path d="M489 117 H630 M529 131 H613 M655 81 H755" stroke="#F7F0DC" strokeWidth="7" />
      <path d="M483 96 Q494 89 511 102 Q519 86 535 85 M536 62 Q545 55 557 65 Q566 53 575 53" stroke="#4F7061" strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M0 800 V709 Q76 663 184 721 T456 720 Q531 678 599 681 Q707 669 800 550 V800Z" fill="#ABC2A8" />
      <path d="M0 800 V665 Q83 694 158 732 Q325 810 486 736 Q699 636 800 657 V800Z" fill="#6C9281" />
      <path d="M0 800 V738 Q102 703 288 765 Q572 852 800 690 V800Z" fill="#274940" />
    </g>
  ),
});

const gift = card(16, "라일락 선물", {
  title: ["#4B1F76", "#FCF5FF"], top: 158, bottom: 673,
  shop: { colors: ["#6B3993", "#FCF5FF"], y: 715, width: 409 },
  price: {
    colors: ["#FFFFFF", "#7139AD"],
    plate: (w, h, fill) => (
      <g>
        <path d={`M0 14 H-56 L-33 ${h / 2 + 14} L-56 ${h + 14} H34 V${h} H${w - 34} V${h + 14} H${w + 56} L${w + 33} ${h / 2 + 14} L${w + 56} 14 H${w}Z`} fill="#AD6AD6" />
        <rect width={w} height={h} rx="8" fill={fill} />
      </g>
    ),
  },
  art: () => (
    <g>
      {repeat(12, i => (
        <g fill="#CC9BFF" fillOpacity="0.48">
          <rect x={72 * i} width="36" height="800" />
          <rect y={72 * i} height="36" width="800" />
        </g>
      ))}
      <rect x="49" y="49" width="702" height="702" rx="62" fill="#FCF5FF" />
      <g transform="translate(400 86)">
        <path d="M0 0 C-141 -152 -181 75 -43 10 L-92 66 L-51 60 L0 10 L51 60 L92 66 L43 10 C181 75 141 -152 0 0" fill="#9962CE" />
        <path d="M-24 -6 Q-99 -64 -97 -15 M24 -6 Q99 -64 97 -15" fill="none" stroke="#E9CAFF" strokeWidth="6" strokeLinecap="round" />
        <rect x="-25" y="-31" width="50" height="54" rx="20" fill="#6432A3" />
      </g>
      {spark(207, 105, 17, "#E688B1")}
      {spark(593, 105, 17, "#E688B1")}
    </g>
  ),
});

const pop = card(17, "오렌지 스마일", {
  title: ["#2F1248", "#FF924B"], align: "left", top: 175, bottom: 719,
  shop: { colors: ["#2F1248", "#FF924B"], y: 104, width: 408 },
  price: { colors: ["#2F1248", "#FFF2BC"], plate: rounded(70, "#2F1248") },
  art: () => (
    <g>
      <g transform="translate(635 89) rotate(14)">
        <circle r="74" fill="#FFEB63" stroke="#2F1248" strokeWidth="6" />
        <ellipse cx="-23" cy="-13" rx="8" ry="18" fill="#2F1248" />
        <ellipse cx="23" cy="-13" rx="8" ry="18" fill="#2F1248" />
        <path d="M-41 16 Q0 70 41 16" fill="none" stroke="#2F1248" strokeWidth="8" strokeLinecap="round" />
      </g>
      <path d="M517 26 L544 53 M484 76 L529 87 M507 146 L539 125" stroke="#2F1248" strokeWidth="9" strokeLinecap="round" />
      {repeat(5, i => <path d="M0 0 L118 -90 L175 -24 L318 -120" transform={`translate(${i * 160 - 80} 826)`} stroke="#F25538" strokeWidth="26" fill="none" />)}
      {spark(743, 610, 36, "#FFF5D6")}
      {spark(643, 701, 20, "#FFF5D6")}
    </g>
  ),
});

const windowCard = card(18, "데스크톱", {
  title: ["#171F39", "#FFFFFF"], top: 172, bottom: 713,
  shop: { colors: ["#172149", "#C1D9FF"], y: 94, width: 433, align: "right" },
  price: { colors: ["#FFFFFF", "#2843BB"], plate: rounded(20) },
  art: () => (
    <g>
      <rect width="800" height="800" fill="#8DABFF" />
      <rect x="40" y="40" width="720" height="720" rx="44" fill="#C1D9FF" />
      <path d="M40 146 H760 V716 Q760 760 716 760 H84 Q40 760 40 716Z" fill="#FFFFFF" />
      <rect x="40" y="40" width="720" height="720" rx="44" stroke="#172149" strokeWidth="6" fill="none" />
      <path d="M40 146 H760" stroke="#172149" strokeWidth="6" />
      {repeat(3, i => <circle cx={97 + i * 53} cy="94" r="16" fill={["#FC7A78", "#FFE579", "#86E9AB"][i]} stroke="#172149" strokeWidth="4" />)}
      <path d="M699 667 L782 716 L750 723 L776 763 L753 779 L728 739 L705 769Z" fill="#FFFFFF" stroke="#172149" strokeWidth="7" strokeLinejoin="round" />
    </g>
  ),
});

const forms = card(19, "모던 폼", {
  title: ["#2B211C", "#FFF2D3"], top: 162, bottom: 714, align: "left",
  shop: { colors: ["#2B211C", "#FFF2D3"], y: 100, align: "right", width: 424 },
  price: {
    colors: ["#FFF6E4", "#183F9E"], fixedBottom: true, align: "left",
    plate: (w, h, fill, x) => x === 80
      ? <path d={`M-80 -8 H${w} A${h / 2 + 8} ${h / 2 + 8} 0 0 1 ${w} ${h + 8} H-80Z`} fill={fill} />
      : pill(w, h, fill, x),
  },
  art: () => (
    <g>
      <rect width="133" height="133" fill="#183F9E" />
      <path d="M0 133 A133 133 0 0 1 133 0 V133Z" fill="#F45F3F" />
      <path d="M133 133 A133 133 0 0 1 266 0 V133Z" fill="#FABB2F" />
      <path d="M800 758 H548 A252 192 0 0 1 800 566Z" fill="#FABB2F" />
      <path d="M800 758 H653 A147 112 0 0 1 800 646Z" fill="#F45F3F" />
      <rect y="758" width="800" height="42" fill="#2B211C" />
    </g>
  ),
});

const sound = card(20, "네온 파형", {
  title: ["#FAFCFF", "#171625"], top: 145, bottom: 687,
  shop: { colors: ["#7FF5D4", "#171625"], y: 726, width: 406 },
  price: { colors: ["#171625", "#7FF5D4"], plate: rounded(28) },
  art: () => (
    <g>
      {repeat(27, i => {
        const h = [14, 26, 56, 37, 17, 36, 68, 84, 47, 19, 28, 64, 102, 53][Math.abs(i - 13)];
        return <rect x={81 + 24 * i} y={80 - h / 2} width="14" height={h} rx="7" fill={Math.abs(i - 13) < 6 ? "#7FF5D4" : "#9E8AFC"} />;
      })}
      {mirror(<g>
        <circle cx="84" cy="725" r="12" fill="#9E8AFC" />
        <path d="M120 725 H164" stroke="#9E8AFC" strokeWidth="5" strokeLinecap="round" />
      </g>)}
    </g>
  ),
});

export const NAME_CARD_DESIGNS: NameCardDesign[] = [
  shoppingBag, storefront, loveLetter, sprint, moon,
  sea, garden, label, bubble, deco,
  record, airMail, pixel, cinema, peaks,
  gift, pop, windowCard, forms, sound,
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
