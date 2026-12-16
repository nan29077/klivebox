import "./live-break.css";

/** 방송 일시정지 중 영상 자리에 보여 주는 휴식 화면(2026-12-16). 찻잔 위로 김이 오른다. */
export default function LiveBreakScreen({ compact = false, children }: { compact?: boolean; children?: React.ReactNode }) {
  return (
    <div className={`klb-break${compact ? " klb-break--compact" : ""}`} role="status" aria-live="polite" data-testid="live-break-screen">
      <svg className="klb-break__cup" viewBox="0 0 120 120" aria-hidden="true">
        <g className="klb-break__steam">
          <path d="M44 34c-6-7 6-11 0-19" />
          <path d="M60 32c-6-7 6-11 0-19" />
          <path d="M76 34c-6-7 6-11 0-19" />
        </g>
        <path d="M26 50h62v20c0 17-14 30-31 30S26 87 26 70V50z" fill="#ffffff" />
        <path d="M88 56h6a12 12 0 0 1 0 24h-8" fill="none" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" />
        <path d="M34 58h46" stroke="#4D8EFF" strokeWidth="5" strokeLinecap="round" />
        <ellipse cx="57" cy="106" rx="40" ry="5" fill="rgba(255,255,255,0.35)" />
      </svg>
      <p className="klb-break__title">잠시 쉬어갈게요</p>
      <p className="klb-break__sub">잠시 후 방송이 이어져요</p>
      {children}
    </div>
  );
}
