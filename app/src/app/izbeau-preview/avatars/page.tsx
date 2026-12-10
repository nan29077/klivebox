import { notFound } from "next/navigation";
import { isLocalPreview } from "@/lib/izbeau/settings";
import { SELLER_AVATARS, ACCOUNT_AVATARS } from "@/lib/defaults";

export const dynamic = "force-dynamic";

export default function AvatarPreview() {
  if (!isLocalPreview()) notFound();
  return (
    <main
      style={{
        background: "#fff8f9",
        color: "#17233d",
        minHeight: "100vh",
        padding: "32px clamp(16px,4vw,64px)",
        fontFamily: "sans-serif",
      }}
    >
      <h1 style={{ color: "#0050c8", fontSize: 28 }}>
        K 라이브 박스 프로필 캐릭터
      </h1>
      <p>가입할 때 한 번 배정되며, 직접 등록한 사진이 우선 표시됩니다.</p>
      {[
        { title: "라이브 셀러 · 헤드셋 캐릭터 30종", images: SELLER_AVATARS },
        {
          title: "공통 계정 · 마이크 없는 캐릭터 50종",
          images: ACCOUNT_AVATARS,
        },
      ].map((group) => (
        <section key={group.title} style={{ marginTop: 36 }}>
          <h2 style={{ fontSize: 20 }}>{group.title}</h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit,minmax(110px,1fr))",
              gap: 16,
            }}
          >
            {group.images.map((src, index) => (
              <figure
                key={src}
                style={{
                  margin: 0,
                  padding: 12,
                  border: "1px solid #ffd2d7",
                  borderRadius: 20,
                  background: "white",
                  textAlign: "center",
                }}
              >
                {/* 정적 원본 파일을 검증하는 로컬 전용 갤러리. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={src}
                  alt={`${group.title} ${index + 1}`}
                  width={96}
                  height={96}
                  style={{
                    width: "100%",
                    maxWidth: 128,
                    height: "auto",
                    borderRadius: "50%",
                  }}
                />
                <figcaption
                  style={{ marginTop: 8, color: "#0050c8", fontSize: 13 }}
                >
                  {String(index + 1).padStart(2, "0")}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
