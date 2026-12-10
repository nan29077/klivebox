import Link from "next/link";
import ShowroomLinks from "@/components/klivebox/ShowroomLinks";
import { getHqSettings } from "@/lib/hq/settings";
import { MessageSquareText, Radio, PanelsTopLeft } from "lucide-react";
export const metadata = { title: "회사소개" };
export default async function About() {
  const { config } = await getHqSettings();
  const company = config.company;
  return (
    <main className="sub-main" data-page="about">
      <div className="detail">
        <img src={company.image} alt="K LIVE BOX 파트너 플랫폼" />
        <div>
          <h1>{company.title}</h1>
          <p className="sub-lead">{company.intro}</p>
          {company.sections.map((section, i) => (
            <section className="sub-info" key={i}>
              <h2>{section.title}</h2>
              <p>{section.description}</p>
            </section>
          ))}
          <div className="actions">
            <Link className="button primary" href="/partners">
              파트너 가입
            </Link>
            {company.pdf && (
              <a className="button primary" href={company.pdf} download>
                소개서 다운로드
              </a>
            )}
          </div>
        </div>
      </div>
      <section
        id="features"
        className="platform-guide"
        aria-labelledby="platform-guide-title"
      >
        <h2 id="platform-guide-title">라이브에 필요한 운영을 한 곳에서</h2>
        <div className="platform-guide-grid">
          {[
            {
              Icon: MessageSquareText,
              title: "셀러 고유번호 문자주문",
              description:
                "셀러마다 부여된 고유번호를 고객에게 홍보하고, 해당 번호로 고객의 문자 주문을 받습니다.",
            },
            {
              Icon: Radio,
              title: "여러 채널로 동시 송출",
              description:
                "한 번의 라이브를 여러 채널로 연결해 더 많은 고객과 만나세요.",
            },
            {
              Icon: PanelsTopLeft,
              title: "맞춤 플랫폼 무료 제공",
              description:
                "셀러에게 맞는 라이브 커머스 플랫폼에서 상품과 방송, 주문·정산을 함께 관리하세요.",
            },
          ].map(({ Icon, title, description }) => (
            <article key={title}>
              <Icon size={24} aria-hidden="true" />
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>
      <ShowroomLinks/>
    </main>
  );
}
