import Link from "next/link";
import { getIzbeauSettings } from "@/lib/izbeau/settings";
export const metadata = { title: "쇼룸" };
export default async function Showroom() {
  const { config } = await getIzbeauSettings();
  const spaces = config.showroom.spaces.filter((space) => space.enabled);
  return (
    <main className="sub-main" data-page="showroom">
      <h1>{config.showroom.title}</h1>
      <p className="sub-lead">{config.showroom.intro}</p>
      <div className="actions">
        <Link className="button primary" href="/partners/seller">
          셀러로 가입
        </Link>
        <Link className="button primary" href="/products">
          브랜드 상품 보기
        </Link>
      </div>
      <div className="sub-grid">
        {spaces.map((space) => (
          <Link
            className="sub-tile"
            href={`/showroom/${space.id}`}
            key={space.id}
          >
            <img src={space.image} alt={space.title} />
            <div className="sub-tile-copy">
              <p>{space.region}</p>
              <h2>{space.title}</h2>
              <p>{space.description}</p>
            </div>
          </Link>
        ))}
      </div>
      {!spaces.length && (
        <p className="iz-empty">쇼룸 소식을 준비하고 있습니다.</p>
      )}
    </main>
  );
}
