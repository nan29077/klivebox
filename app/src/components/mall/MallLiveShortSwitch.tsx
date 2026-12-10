import Link from "next/link";
import "./mall-shorts.css";

/** 라이브 | 숏폼 전환 탭. page: 모아보기 화면, full: 전체 화면(스와이프) 위 */
export default function MallLiveShortSwitch({
  active,
  variant = "page",
  tone = "dark",
}: {
  active: "live" | "shorts";
  variant?: "page" | "full";
  tone?: "dark" | "light";
}) {
  // 라이브는 2026-11-23 본 사이트(K 라이브 박스)로 옮겼고, 2026-11-24 사이트 분리로 몰에서는 본 사이트 라이브로 가는 탭을 없앴다(숏폼만)
  const shorts = variant === "full" ? "/mall/live?tab=shorts" : "/mall/shorts";
  return (
    <nav className={`msf-switch msf-switch-${variant} msf-tone-${tone}`} aria-label="숏폼">
      <Link href={shorts} className={active === "shorts" ? "active" : ""} aria-current={active === "shorts" ? "page" : undefined}>
        숏폼
      </Link>
    </nav>
  );
}
