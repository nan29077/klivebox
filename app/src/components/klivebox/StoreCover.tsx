import { ArrowRight } from "lucide-react";
import type { CSSProperties } from "react";
import { bannerUrl, type BannerId } from "@/lib/klivebox/storefront";
import { shareSlogan } from "@/lib/klivebox/storefrontDisplay";

export default function StoreCover({ name, description, banner, preview }: {
  name: string; description?: string | null; banner: BannerId; preview?: boolean;
}) {
  const Title = preview ? "strong" : "h1";
  const image=bannerUrl(banner);
  return <div className="ks-hero" style={{"--shop-hero-image":`url("${image}")`} as CSSProperties}>
    <img src={image} alt="" width={1500} height={844} fetchPriority={preview ? "auto" : "high"}/>
    <div className="ks-hero-copy">
      <p>이웃과 함께 고르는 공동구매</p>
      <Title className="ks-hero-title">{name}</Title>
      <p>{description || shareSlogan}</p>
      {!preview && <a href="#shop-list" className="ks-button">공동구매 둘러보기 <ArrowRight size={18}/></a>}
    </div>
  </div>;
}
