import { getHqSettings } from "@/lib/hq/settings";
import { getHqMetadata } from "@/lib/hq/metadata";

export async function generateMetadata() {
  const { config } = await getHqSettings();
  return getHqMetadata(config.design, {
    title: "이용 안내",
    path: "/support/terms",
  });
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
