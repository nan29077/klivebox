import HqLayout from "@/components/hq/HqLayout";
import { getHqSettings, isLocalPreview } from "@/lib/hq/settings";
import { getFooterSettings } from "@/lib/settings";
import { getHqMetadata } from "@/lib/hq/metadata";

export async function generateMetadata() {
  const { config } = await getHqSettings();
  return getHqMetadata(config.design);
}

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [{ config }, business] = await Promise.all([
    getHqSettings(),
    getFooterSettings(),
  ]);
  return (
    <HqLayout
      config={config}
      business={business}
      preview={isLocalPreview()}
    >
      {children}
    </HqLayout>
  );
}
