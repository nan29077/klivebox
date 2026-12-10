import { getIzbeauSettings } from "@/lib/izbeau/settings";
import { getIzbeauMetadata } from "@/lib/izbeau/metadata";

export async function generateMetadata() {
  const { config } = await getIzbeauSettings();
  return getIzbeauMetadata(config.design, {
    title: "셀러 파트너 안내",
    path: "/become-seller",
  });
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
