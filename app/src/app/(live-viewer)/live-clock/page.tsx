import LatencyClock from "@/components/live/LatencyClock";

export default function LiveClockPage() {
  return (
    <main className="fixed inset-0 z-[2147483647] grid place-items-center bg-[#061833] text-center text-white">
      <div className="leading-none">
        <div className="mb-[4vmin] text-[min(6vw,13vh)] font-bold tracking-wide text-sky-300">K LIVE BOX · 송출 시계</div>
        <div className="text-[min(22vw,55vh)] font-bold"><LatencyClock /></div>
      </div>
    </main>
  );
}
