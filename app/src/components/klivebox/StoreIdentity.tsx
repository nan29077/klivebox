import type { ReactNode } from "react";
import { shareSlogan } from "@/lib/klivebox/storefrontDisplay";

export function StoreAvatar({ name, image }: { name: string; image?: string | null }) {
  return <span className="ks-profile-avatar" aria-hidden="true">
    {image ? <img src={image} width={88} height={88} alt=""/> : Array.from(name.trim())[0] || "몰"}
  </span>;
}

export default function StoreIdentity({ name, image, description, preview, children }: {
  name: string; image?: string | null; description?: string | null; preview?: boolean; children?: ReactNode;
}) {
  const Title = preview ? "strong" : "h1";
  return <section className="ks-identity">
    <div className="ks-identity-person"><StoreAvatar name={name} image={image}/>
      <div><p className="ks-identity-label">셀러의 공동구매 몰</p><Title className="ks-identity-name">{name}</Title><p className="ks-identity-intro">{description || shareSlogan}</p></div>
    </div>
    {children}
  </section>;
}
