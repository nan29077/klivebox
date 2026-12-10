// 사용자가 입력한 HTML(상품 상세 등)을 화면에 넣기 전에 거른다 (2026-11-26)
//  - 허용한 태그·속성만 남기고 나머지는 지운다(스크립트·이벤트 속성·javascript: 주소 차단).
//  - 동영상 삽입은 유튜브·비메오·네이버TV·카카오TV 주소의 iframe 만 남긴다.
//  - 서버·브라우저 어디서나 같은 결과가 나오도록 외부 라이브러리 없이 문자열로 처리한다.

const ALLOWED_TAGS = new Set([
  "a", "abbr", "b", "blockquote", "br", "caption", "center", "code", "col", "colgroup", "dd", "del", "div", "dl", "dt",
  "em", "figcaption", "figure", "font", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "ins", "li", "mark",
  "ol", "p", "picture", "pre", "q", "s", "small", "source", "span", "strike", "strong", "sub", "sup", "table", "tbody",
  "td", "tfoot", "th", "thead", "tr", "u", "ul", "video", "iframe",
  "section", "article", "header", "footer", "main", "aside", "nav", "label", "time", "cite", "big", "wbr", "ruby", "rt", "rp", "kbd", "var", "samp",
]);
const VOID_TAGS = new Set(["br", "hr", "img", "col", "source", "wbr"]);
// 내용까지 통째로 지우는 태그
const DROP_WITH_CONTENT = new Set([
  "script", "style", "iframe-blocked", "object", "embed", "applet", "form", "noscript", "template", "textarea",
  "select", "svg", "math", "frameset", "frame", "title", "head", "xmp", "noembed", "noframes", "plaintext",
]);
const ALLOWED_ATTRS = new Set([
  "align", "alt", "bgcolor", "border", "cellpadding", "cellspacing", "class", "color", "colspan", "face", "height",
  "href", "rel", "rowspan", "size", "span", "src", "srcset", "style", "target", "title", "valign", "width",
  "controls", "muted", "loop", "playsinline", "poster", "type", "allow", "allowfullscreen", "frameborder", "loading",
]);
const URL_ATTRS = new Set(["href", "src", "poster"]);
const VIDEO_HOSTS = [
  "www.youtube.com", "youtube.com", "www.youtube-nocookie.com", "player.vimeo.com", "tv.naver.com",
  "play-tv.kakao.com", "tv.kakao.com",
];

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&colon;/gi, ":")
    .replace(/&tab;/gi, "\t")
    .replace(/&newline;/gi, "\n")
    // 2026-11-26 저녁: 속성 값의 따옴표·꺾쇠 표기도 풀어 둔다(출력할 때 다시 한 번만 바꾼다 — 두 번 바뀌어 글꼴 지정이 풀리던 문제)
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, "\u00a0")
    .replace(/&amp;/gi, "&");
}

export function escapeHtml(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeUrl(raw: string, attr: string): string | null {
  const v = decodeEntities(raw).replace(/[\u0000- \u007f-\u009f]/g, "").trim();
  if (!v) return null;
  if (/^(https?:)?\/\//i.test(v) || /^\//.test(v) || /^#/.test(v) || /^mailto:/i.test(v) || /^tel:/i.test(v)) return raw.trim();
  if ((attr === "src" || attr === "poster") && /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(v)) return raw.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null; // javascript:, data:, vbscript: 등 다른 주소 형식
  return raw.trim(); // 상대 주소
}

function safeStyle(raw: string): string | null {
  const v = decodeEntities(raw).replace(/\\/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  if (/expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding|@import/i.test(v)) return null;
  if (/url\s*\(/i.test(v) && !/url\s*\(\s*['"]?\s*(https?:\/\/|\/)/i.test(v)) return null;
  return raw;
}

function cleanAttrs(tag: string, attrText: string): string {
  const out: string[] = [];
  const re = /([^\s"'=<>\/`]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  let iframeOk = tag !== "iframe";
  while ((m = re.exec(attrText))) {
    const name = m[1].toLowerCase();
    const value = m[3] ?? m[4] ?? m[5] ?? "";
    if (!ALLOWED_ATTRS.has(name) || name.startsWith("on")) continue;
    let v: string | null = value;
    if (URL_ATTRS.has(name)) v = safeUrl(value, name);
    else if (name === "srcset") v = value.split(",").every((part) => safeUrl(part.trim().split(/\s+/)[0] || "", "src") !== null) ? value : null;
    else if (name === "style") v = safeStyle(value);
    if (v === null) continue;
    if (tag === "iframe" && name === "src") {
      try {
        const u = new URL(decodeEntities(v).trim(), "https://x.invalid");
        iframeOk = u.protocol === "https:" && VIDEO_HOSTS.includes(u.hostname.toLowerCase());
      } catch {
        iframeOk = false;
      }
      if (!iframeOk) continue;
    }
    out.push(m[2] === undefined ? ` ${name}` : ` ${name}="${escapeHtml(decodeEntities(v))}"`);
  }
  if (tag === "a" && out.some((a) => a.startsWith(' target="_blank"')) && !out.some((a) => a.startsWith(" rel="))) {
    out.push(' rel="noopener noreferrer"');
  }
  if (!iframeOk) return "\u0000DROP";
  return out.join("");
}

/**
 * 태그 끝(">") 위치표 — 따옴표 안의 ">" 는 건너뛴다.
 * 2026-11-26 저녁: 예전에는 태그마다 정규식으로 끝까지 훑어, 닫히지 않은 따옴표가 많은 입력에서 시간이 크게 늘었다.
 * 뒤에서부터 한 번만 계산해 두고 태그마다 바로 찾는다(결과는 예전 정규식과 같다).
 */
function buildTagEnds(html: string) {
  const n = html.length;
  const OUT = new Int32Array(n + 1);
  const DQ = new Int32Array(n + 1);
  const SQ = new Int32Array(n + 1);
  OUT[n] = DQ[n] = SQ[n] = -1;
  for (let k = n - 1; k >= 0; k--) {
    const c = html.charCodeAt(k);
    if (c === 62 /* > */) OUT[k] = k;
    else if (c === 34 /* " */) OUT[k] = DQ[k + 1];
    else if (c === 39 /* ' */) OUT[k] = SQ[k + 1];
    else OUT[k] = OUT[k + 1];
    DQ[k] = c === 34 ? OUT[k + 1] : DQ[k + 1];
    SQ[k] = c === 39 ? OUT[k + 1] : SQ[k + 1];
  }
  return OUT;
}

const isAsciiLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isNameChar = (c: number) => isAsciiLetter(c) || (c >= 48 && c <= 57) || c === 45;
const escText = (s: string) => s.replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** 허용한 태그·속성만 남긴 HTML */
export function sanitizeHtml(input: unknown): string {
  const html = String(input ?? "");
  if (!html) return "";
  const n = html.length;
  let tagEnds: Int32Array | null = null;
  let out = "";
  let i = 0; // 아직 내보내지 않은 글자의 시작
  let pos = 0; // 다음 "<" 를 찾을 곳
  const openStack: string[] = [];
  const skipTo = (end: number) => {
    i = end;
    pos = end;
  };
  while (pos < n) {
    const lt = html.indexOf("<", pos);
    if (lt < 0) break;
    // 주석·CDATA·선언·처리 지시는 지운다
    if (html.startsWith("<!--", lt)) {
      out += escText(html.slice(i, lt));
      const e = html.indexOf("-->", lt + 4);
      skipTo(e < 0 ? n : e + 3);
      continue;
    }
    if (html.startsWith("<![CDATA[", lt)) {
      out += escText(html.slice(i, lt));
      const e = html.indexOf("]]>", lt + 9);
      skipTo(e < 0 ? n : e + 3);
      continue;
    }
    const c1 = html.charCodeAt(lt + 1);
    if (c1 === 33 /* ! */ || c1 === 63 /* ? */) {
      out += escText(html.slice(i, lt));
      const e = html.indexOf(">", lt + 2);
      skipTo(e < 0 ? n : e + 1);
      continue;
    }
    const closing = c1 === 47; /* / */
    const nameStart = lt + (closing ? 2 : 1);
    if (!isAsciiLetter(html.charCodeAt(nameStart))) {
      pos = lt + 1; // 태그가 아니다 — 글자로 남긴다
      continue;
    }
    let nameEnd = nameStart + 1;
    while (nameEnd < n && isNameChar(html.charCodeAt(nameEnd))) nameEnd++;
    if (!tagEnds) tagEnds = buildTagEnds(html);
    const gt = tagEnds[nameEnd];
    if (gt < 0) {
      pos = lt + 1; // 닫히지 않은 태그 — 글자로 남긴다
      continue;
    }
    out += escText(html.slice(i, lt));
    skipTo(gt + 1);
    const tag = html.slice(nameStart, nameEnd).toLowerCase();
    const attrText = html.slice(nameEnd, gt);
    if (DROP_WITH_CONTENT.has(tag)) {
      if (!closing && !/\/\s*$/.test(attrText)) {
        // 같은 태그의 닫는 태그까지 통째로 건너뛴다(없으면 끝까지)
        const endRe = new RegExp(`<\\/\\s*${tag}\\s*>`, "ig");
        endRe.lastIndex = i;
        const end = endRe.exec(html);
        skipTo(end ? endRe.lastIndex : n);
      }
      continue;
    }
    if (!ALLOWED_TAGS.has(tag)) continue; // 모르는 태그는 태그만 지우고 내용은 남긴다
    if (closing) {
      if (VOID_TAGS.has(tag)) continue;
      const idx = openStack.lastIndexOf(tag);
      if (idx < 0) continue;
      while (openStack.length > idx) out += `</${openStack.pop()}>`;
      continue;
    }
    const attrs = cleanAttrs(tag, attrText);
    if (attrs === "\u0000DROP") {
      // 허용하지 않은 주소의 iframe 은 내용까지 지운다
      const endRe = /<\/\s*iframe\s*>/gi;
      endRe.lastIndex = i;
      const end = endRe.exec(html);
      skipTo(end ? endRe.lastIndex : n);
      continue;
    }
    out += `<${tag}${attrs}>`;
    if (!VOID_TAGS.has(tag)) openStack.push(tag);
  }
  out += escText(html.slice(i));
  while (openStack.length) out += `</${openStack.pop()}>`;
  return out;
}
