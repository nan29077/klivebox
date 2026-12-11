import { bannerUrl, type BannerId } from "@/lib/klivebox/storefront";

export default function StoreCover({ banner, preview }: { banner: BannerId; preview?: boolean }) {
  return <div className="ks-hero">
    <img src={bannerUrl(banner)} alt="" width={1500} height={844} fetchPriority={preview ? "auto" : "high"}/>
  </div>;
}
