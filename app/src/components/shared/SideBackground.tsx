import { findSideBackground } from "@/lib/sideBackgrounds";

const PHOTO_WIDTH = 2172;
const PHOTO_HEIGHT = 724;
const PHOTO_HALF = PHOTO_WIDTH / 2;

export default function SideBackground({ imageId }: { imageId: string }) {
  const image = findSideBackground(imageId);

  if (image.category === "photo") {
    // 세로로 긴 좌우 여백에 3:1 파노라마를 꽉 채우면 가로가 절반 이상 잘린다.
    // → 맨 뒤에 같은 사진을 흐리게 깔아 화면 전체를 채우고,
    //   선명한 사진은 화면 높이의 약 80%로만 맞춘 뒤 위아래를 부드럽게 녹여 덜 잘리게 한다.
    const fade = "linear-gradient(to bottom, transparent 0%, #000 14%, #000 86%, transparent 100%)";
    return (
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 hidden overflow-hidden bg-[#f6efe2] lg:block">
        {/* 1) 흐린 바탕: 빈 곳 없이 화면 전체를 사진 톤으로 채움 */}
        <div
          className="absolute -inset-16 bg-cover bg-center"
          style={{
            backgroundImage: `url("${image.src}")`,
            filter: "blur(36px) saturate(0.9)",
            opacity: 0.55,
          }}
        />
        <div className="absolute inset-0 bg-[#fdf8ee]/35" />

        {/* 2) 선명한 사진: 좌/우 칸에 파노라마의 각 절반 */}
        <div className="absolute inset-0 grid grid-cols-[minmax(0,1fr)_var(--app-w)_minmax(0,1fr)]">
          {[
            { column: "col-start-1", x: 0, edge: "to left" },
            { column: "col-start-3", x: PHOTO_HALF, edge: "to right" },
          ].map(({ column, x, edge }) => (
            <div key={column} className={`relative row-start-1 h-full overflow-hidden ${column}`}>
              <div
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                style={{
                  width: "max(100%, 120vh)",
                  aspectRatio: `${PHOTO_HALF} / ${PHOTO_HEIGHT}`,
                  maskImage: fade,
                  WebkitMaskImage: fade,
                  // 은은하게 흐리고 밝게: 사진이 본문보다 튀지 않도록
                  opacity: 0.92,
                  filter: "blur(1px) saturate(0.95)",
                }}
              >
                <svg
                  viewBox={`${x} 0 ${PHOTO_HALF} ${PHOTO_HEIGHT}`}
                  preserveAspectRatio="xMidYMid slice"
                  className="absolute inset-0 h-full w-full"
                >
                  <image href={image.src} width={PHOTO_WIDTH} height={PHOTO_HEIGHT} />
                </svg>
              </div>
              {/* 본문 쪽 경계를 살짝 밝혀 쇼핑몰 화면과 자연스럽게 이어지게 */}
              <div
                className="absolute inset-0"
                style={{ background: `linear-gradient(${edge}, rgba(253,248,238,0.5) 0%, rgba(253,248,238,0.15) 25%, rgba(253,248,238,0.08) 100%)` }}
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const commonStyle = {
    backgroundImage: `url("${image.src}")`,
    backgroundSize: "auto 100%",
    opacity: 0.4,
    filter: "saturate(0.75)",
  };

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 hidden bg-[#f8faff] lg:block">
      <div
        className="absolute inset-y-0 left-0 bg-left bg-no-repeat"
        style={{
          ...commonStyle,
          right: "calc(50% + var(--app-half) + clamp(64px, 6vw, 140px))",
          maskImage: "linear-gradient(to right, #000 0%, #000 78%, transparent 100%)",
          WebkitMaskImage: "linear-gradient(to right, #000 0%, #000 78%, transparent 100%)",
        }}
      />
      <div
        className="absolute inset-y-0 right-0 bg-right bg-no-repeat"
        style={{
          ...commonStyle,
          left: "calc(50% + var(--app-half) + clamp(64px, 6vw, 140px))",
          maskImage: "linear-gradient(to left, #000 0%, #000 78%, transparent 100%)",
          WebkitMaskImage: "linear-gradient(to left, #000 0%, #000 78%, transparent 100%)",
        }}
      />
    </div>
  );
}
