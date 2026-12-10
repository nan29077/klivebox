import { getIzbeauSettings } from "@/lib/izbeau/settings";
import { getIzbeauMetadata } from "@/lib/izbeau/metadata";

export async function generateMetadata() {
  const { config } = await getIzbeauSettings();
  return getIzbeauMetadata(config.design, {
    title: "셀러 파트너 가입",
    path: "/seller-apply",
  });
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
