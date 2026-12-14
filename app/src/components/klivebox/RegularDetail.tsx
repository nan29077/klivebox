import Link from "next/link";
import { ArrowUpRight, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { floorQuestions } from "@/lib/klivebox/buildingV2Floors";
import {
  regularDesign,
  regularImage,
  regularPages,
  regularUrl,
  type RegularId,
} from "@/lib/klivebox/regular";
import ShowroomLinks from "./ShowroomLinks";
import css from "./regular.module.css";

const headings: Record<string, string> = {
  "live-sellers": "지금 방송 중인 라이브 셀러를 만나세요",
  "group-sellers": "취향에 맞는 공동구매를 찾아보세요",
  coupon: "셀러에게 받은 초대장을 사용하세요",
  "seller-support": "첫 판매를 함께 준비해요",
};

type Props = {
  id: RegularId;
  preview?: RegularId;
  floor: (typeof regularPages)[number];
  actions: { href: string; label: string }[];
  children: ReactNode;
};

export default function RegularDetail({ id, preview, floor, actions, children }: Props) {
  const design = regularDesign(id)!;
  const scene = (href: string) => regularPages.find((item) => item.actions[0].href === href)?.id;
  return (
    <>
      <section className={css.banner}>
        <img src={regularImage(id, floor.id === "about" ? "studio" : floor.id)} alt="" fetchPriority="high" />
        <div>
          <span className={css.kicker}>
            {design.edition} · {floor.label}
          </span>
          <h1>{headings[floor.id] ?? floor.title}</h1>
          <p>{floor.lead}</p>
          <div className={css.actions}>
            {actions.map(({ label, href }) => (
              <Link className={css.cta} key={href} href={href}>
                {label}
                <ArrowUpRight size={16} />
              </Link>
            ))}
          </div>
        </div>
      </section>
      <div className={css.inner}>
        {children && (
          <section className={css.finder} aria-label={floor.label + " 찾기"}>
            {children}
          </section>
        )}
        <section className={css.guide}>
          <h2>{floor.label} 이용 안내</h2>
          <div>
            {floor.features.map(([title, text], i) => (
              <article key={title}>
                <span>0{i + 1}</span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>
        <section className={css.faq}>
          <h2>자주 묻는 질문</h2>
          <div>
            {floorQuestions[floor.id].map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <Plus size={19} />
                </summary>
                <p>
                  {a.replace("루프탑의 셀러 시작하기 또는 7층의 입점 안내", "셀러 시작하기 또는 입점·상담")}
                </p>
              </details>
            ))}
          </div>
        </section>
        <section className={css.explore}>
          <ShowroomLinks
            current={floor.actions[0].href}
            imageFor={(href) => regularImage(id, scene(href) ?? "thumb")}
          />
          <nav aria-label="쇼룸 이동">
            {regularPages
              .filter(
                (item) =>
                  item !== floor &&
                  ["about", "live-sellers", "group-sellers", "brand-mall"].includes(item.id),
              )
              .map((item) => (
                <Link key={item.id} href={regularUrl(item.id, preview)}>
                  {item.label} <ArrowUpRight size={15} />
                </Link>
              ))}
          </nav>
        </section>
      </div>
    </>
  );
}
