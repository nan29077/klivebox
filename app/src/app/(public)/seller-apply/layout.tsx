import { getHqSettings } from "@/lib/hq/settings";
import { getHqMetadata } from "@/lib/hq/metadata";

export async function generateMetadata() {
  const { config } = await getHqSettings();
  return getHqMetadata(config.design, {
    title: "셀러 파트너 가입",
    path: "/seller-apply",
  });
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
