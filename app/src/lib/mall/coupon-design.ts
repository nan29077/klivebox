// 쿠폰 디자인·렌더링 공용 코드. SVG는 사용자 문구를 모두 이스케이프하며 외부 이미지를 불러오지 않는다.
export const COUPON_TEMPLATES = [
  {
    id: "signature",
    name: "시그니처",
    mood: "브랜드를 담은 단정한 초대",
    pattern: "seal",
  },
  {
    id: "ribbon",
    name: "리본 기프트",
    mood: "마음을 전하는 선물",
    pattern: "ribbon",
  },
  {
    id: "minimal",
    name: "미니멀 티켓",
    mood: "여백으로 완성한 멤버십",
    pattern: "grid",
  },
  {
    id: "bloom",
    name: "블룸 레터",
    mood: "꽃처럼 기분 좋은 시작",
    pattern: "flower",
  },
  {
    id: "orbit",
    name: "오빗 클럽",
    mood: "우리만의 취향이 만나는 곳",
    pattern: "orbit",
  },
  {
    id: "atelier",
    name: "아틀리에",
    mood: "감각적인 일상 큐레이션",
    pattern: "arch",
  },
  {
    id: "wave",
    name: "소프트 웨이브",
    mood: "부드럽게 이어지는 혜택",
    pattern: "wave",
  },
  {
    id: "classic",
    name: "클래식 패스",
    mood: "오래 간직하고 싶은 초대장",
    pattern: "frame",
  },
  {
    id: "spark",
    name: "스파클 모먼트",
    mood: "지금의 특별함을 담아",
    pattern: "spark",
  },
  {
    id: "garden",
    name: "프라이빗 가든",
    mood: "나를 위한 작은 쉼표",
    pattern: "leaf",
  },
] as const;
export type CouponTemplateId = (typeof COUPON_TEMPLATES)[number]["id"];
export type CouponDesign = {
  templateId: CouponTemplateId;
  title: string;
  message: string;
  footer: string;
};
export const DEFAULT_COUPON_DESIGN: CouponDesign = {
  templateId: "signature",
  title: "좋은 취향을 나누는 초대",
  message: "당신을 위한 특별한 쇼핑 혜택.\n우리의 새로운 일상을 만나보세요.",
  footer: "좋은 선택이 모이는 우리만의 공간",
};
export function validateCouponDesign(raw: unknown): CouponDesign {
  const b =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (!COUPON_TEMPLATES.some((t) => t.id === b.templateId))
    throw new Error("쿠폰 디자인을 선택해 주세요.");
  const text = (key: string, max: number, required = false) => {
    if (typeof b[key] !== "string")
      throw new Error("쿠폰 문구를 확인해 주세요.");
    const v = (b[key] as string)
      .trim()
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
    if ((required && !v) || Array.from(v).length > max)
      throw new Error("쿠폰 문구의 길이를 확인해 주세요.");
    return v;
  };
  const message = text("message", 100);
  if (
    message
      .split(/\r?\n/)
      .reduce(
        (n, line) => n + Math.max(1, Math.ceil(Array.from(line).length / 25)),
        0,
      ) > 5
  )
    throw new Error(
      "메시지는 쿠폰 안에 들어가도록 줄바꿈과 길이를 줄여 주세요.",
    );
  return {
    templateId: b.templateId as CouponTemplateId,
    title: text("title", 32, true),
    message,
    footer: text("footer", 40),
  };
}
export type CouponArtwork = CouponDesign & {
  brand: string;
  issuer: string;
  discountRate: number;
  expiresAt?: string;
  serial?: string;
  qrDataUrl?: string;
  preview?: boolean;
};
export const escapeSvg = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c]!,
  );
function lines(v: string, limit: number, max: number) {
  return v
    .split(/\r?\n/)
    .flatMap((s) => {
      const a = Array.from(s);
      return a.length
        ? Array.from({ length: Math.ceil(a.length / limit) }, (_, i) =>
            a.slice(i * limit, (i + 1) * limit).join(""),
          )
        : [""];
    })
    .slice(0, max);
}
export function couponSvg(v: CouponArtwork): string {
  const index = Math.max(
      0,
      COUPON_TEMPLATES.findIndex((t) => t.id === v.templateId),
    ),
    template = COUPON_TEMPLATES[index];
  const warm = v.brand.includes("바이브릭스");
  const accents = warm
    ? [
        "#765132",
        "#82522e",
        "#4b4035",
        "#946854",
        "#746245",
        "#77523e",
        "#6c6047",
        "#573c2b",
        "#8c6c30",
        "#52644b",
      ]
    : [
        "#0050c8",
        "#746085",
        "#235473",
        "#9b6578",
        "#334dad",
        "#5b6d84",
        "#357e90",
        "#24487a",
        "#736096",
        "#527768",
      ];
  const accent = accents[index],
    paper = warm ? "#fff9ef" : "#f7faff",
    ink = warm ? "#382b23" : "#17283d";
  const tx = (
    text: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    weight = 400,
    extra = "",
  ) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="' +
    size +
    '" fill="' +
    color +
    '" font-weight="' +
    weight +
    '" ' +
    extra +
    ">" +
    escapeSvg(text) +
    "</text>";
  const pattern = (() => {
    const pre =
      '<g fill="none" stroke="' + accent + '" stroke-width="3" opacity=".32">';
    const end = "</g>";
    switch (template.pattern) {
      case "ribbon":
        return (
          pre +
          '<path d="M720 98v260m-102-159h295M720 199c-155-139-133 52 0 0 148-127 136 76 0 0"/><path d="m720 199-58 108 59-33 40 35-41-110"/>' +
          end
        );
      case "grid":
        return (
          pre +
          '<rect x="654" y="116" width="218" height="218" rx="30"/><path d="M727 116v218m73-218v218m-146-145h218m-218 73h218"/>' +
          end
        );
      case "flower":
        return (
          pre +
          '<path d="M768 143c-120-104-153 52-58 70-130 35-55 160 30 76 0 140 150 102 100 0 120 95 169-55 56-78 118-54 7-177-66-69-17-91-111-90-62 1Z"/><circle cx="780" cy="235" r="23"/>' +
          end
        );
      case "orbit":
        return (
          pre +
          '<ellipse cx="769" cy="230" rx="152" ry="65" transform="rotate(-35 769 230)"/><circle cx="769" cy="230" r="99"/><circle cx="884" cy="163" r="16" fill="' +
          accent +
          '"/>' +
          end
        );
      case "arch":
        return (
          pre +
          '<path d="M639 358V221a128 128 0 0 1 256 0v137Zm37 0V221a91 91 0 0 1 182 0v137Zm37 0V221a54 54 0 0 1 108 0v137Z"/>' +
          end
        );
      case "wave":
        return (
          pre +
          '<path d="M605 160q83-87 165 0t165 0M605 210q83-87 165 0t165 0M605 260q83-87 165 0t165 0M605 310q83-87 165 0t165 0"/>' +
          end
        );
      case "frame":
        return (
          pre +
          '<rect x="629" y="107" width="268" height="245" rx="5"/><rect x="649" y="127" width="228" height="205" rx="3"/><path d="m763 159 15 45 47 3-37 28 12 46-37-27-38 27 12-46-37-28 47-3Z"/>' +
          end
        );
      case "spark":
        return (
          pre +
          '<path d="m773 90 23 104 105 26-105 24-23 104-25-104-104-24 104-26Z"/><path d="m913 108 7 28 29 7-29 7-7 28-7-28-28-7 28-7Z"/>' +
          end
        );
      case "leaf":
        return (
          pre +
          '<path d="M741 359q-23-112 64-237M755 290q-97 5-114-78 87-9 114 78Zm26-72q98 5 117-78-87-9-117 78Z"/>' +
          end
        );
      default:
        return (
          pre +
          '<circle cx="770" cy="223" r="119"/><circle cx="770" cy="223" r="99" stroke-dasharray="3 9"/><path d="m737 223 23 23 45-49"/>' +
          end
        );
    }
  })();
  const title = lines(v.title, 14, 3)
    .map((s, i) => tx(s, 80, 475 + i * 77, 61, ink, 700))
    .join("");
  const message = lines(v.message, 25, 5)
    .map((s, i) => tx(s, 82, 745 + i * 40, 29, ink, 400))
    .join("");
  const date =
    v.expiresAt && Number.isFinite(Date.parse(v.expiresAt))
      ? new Date(v.expiresAt).toLocaleDateString("ko-KR", {
          timeZone: "Asia/Seoul",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }) + "까지 등록"
      : "발급 후 선택한 기간 동안 등록";
  const qr =
    v.qrDataUrl && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v.qrDataUrl)
      ? '<image href="' +
        v.qrDataUrl +
        '" x="790" y="1180" width="184" height="184"/>'
      : '<rect x="790" y="1180" width="184" height="184" rx="16" fill="' +
        paper +
        '"/>' +
        tx("발급 후 QR", 809, 1281, 23, accent, 600);
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440" role="img" aria-label="' +
    escapeSvg(v.title) +
    '"><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="' +
    paper +
    '"/><stop offset="1" stop-color="' +
    accent +
    '" stop-opacity=".10"/></linearGradient><pattern id="grain" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".45" fill="' +
    accent +
    '" opacity=".07"/></pattern></defs><rect width="1080" height="1440" fill="' +
    paper +
    '" /><rect x="2" y="2" width="1076" height="1436" rx="42" fill="url(#bg)" stroke="' +
    accent +
    '" stroke-opacity=".2"/><rect x="2" y="2" width="1076" height="1436" rx="42" fill="url(#grain)"/><g font-family="Arial, &quot;Noto Sans KR&quot;, &quot;Malgun Gothic&quot;, sans-serif">' +
    tx(v.brand, 80, 128, 33, accent, 700) +
    tx("PRIVATE INVITATION", 82, 179, 17, accent, 600, 'letter-spacing="4"') +
    pattern +
    tx(
      "A LITTLE GIFT, JUST FOR YOU",
      82,
      366,
      18,
      accent,
      600,
      'letter-spacing="3"',
    ) +
    title +
    tx("회원 전용 쇼핑 혜택", 82, 690, 25, accent, 600) +
    message +
    '<rect x="80" y="970" width="920" height="124" rx="25" fill="' +
    accent +
    '"/>' +
    tx(
      Number.isFinite(v.discountRate) && v.discountRate > 0
        ? v.discountRate + "% 회원 할인"
        : "나만의 멤버십 혜택",
      119,
      1045,
      42,
      "white",
      700,
    ) +
    tx("현재 본사 설정 기준 · 상품별 조건 적용", 82, 1132, 21, ink) +
    '<path d="M24 1162h1032" stroke="' +
    accent +
    '" stroke-opacity=".23" stroke-dasharray="7 9"/>' +
    tx(Array.from(v.issuer).slice(0, 22).join(""), 82, 1236, 30, ink, 700) +
    tx(date, 82, 1282, 24, ink) +
    tx("지정 수신자 · 인증한 번호로 1회 등록", 82, 1327, 21, accent, 600) +
    tx(lines(v.footer, 45, 1)[0] || "", 82, 1388, 19, ink) +
    qr +
    (v.preview
      ? '<rect x="767" y="58" width="238" height="48" rx="24" fill="white" fill-opacity=".85"/>' +
        tx("디자인 미리보기", 800, 90, 22, accent, 600)
      : "") +
    "</g></svg>"
  );
}
