// 지난 방송의 유튜브 영상이 내려갔을 때(삭제·비공개·퍼가기 금지) 영상 자리에 띄우는 "노시그널" 화면
const BARS = ["#c0c0c0", "#c0c000", "#00c0c0", "#00c000", "#c000c0", "#c00000", "#0000c0"];

export default function NoSignalScreen() {
  return (
    <div className="absolute inset-0 bg-black overflow-hidden">
      {/* 컬러바 */}
      <div className="absolute inset-0 flex opacity-40">
        {BARS.map((c) => (
          <div key={c} className="flex-1 h-full" style={{ backgroundColor: c }} />
        ))}
      </div>
      <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/50 to-black/80" />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
        <p className="font-mono text-[22px] font-black tracking-[0.35em] text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]">
          NO SIGNAL
        </p>
        <p className="text-white/70 text-[12px] leading-relaxed">
          방송 영상이 내려가 다시보기를 할 수 없습니다.
        </p>
      </div>
    </div>
  );
}
