import Link from "next/link";
import { notFound } from "next/navigation";
import { getIzbeauSettings } from "@/lib/izbeau/settings";
export default async function Space({ params }: { params: { id: string } }) {
  const { config } = await getIzbeauSettings();
  const space = config.showroom.spaces.find(
    (space) => space.id === params.id && space.enabled,
  );
  if (!space) notFound();
  return (
    <main className="sub-main">
      <div className="detail">
        <img src={space.image} alt={space.title} />
        <div>
          <p className="eyebrow">{space.region}</p>
          <h1>{space.title}</h1>
          <p className="sub-lead">{space.description}</p>
          <div className="actions">
            <Link className="button primary" href="/partners/seller">
              셀러로 가입
            </Link>
            <Link className="button primary" href="/showroom">
              전체 쇼룸
            </Link>
          </div>
        </div>
      </div>
      {space.video && (
        <video
          className="iz-space-video"
          src={space.video}
          poster={space.image}
          controls
          playsInline
          preload="none"
        />
      )}
      <div className="iz-photo-row">
        {space.photos.map((photo, index) => (
          <img
            key={index}
            src={photo}
            alt={`${space.title} 공간 사진 ${index + 1}`}
            loading="lazy"
          />
        ))}
      </div>
    </main>
  );
}
