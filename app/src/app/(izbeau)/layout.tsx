import IzbeauLayout from "@/components/izbeau/IzbeauLayout";
import { getIzbeauSettings, isLocalPreview } from "@/lib/izbeau/settings";
import { getFooterSettings } from "@/lib/settings";
import { getIzbeauMetadata } from "@/lib/izbeau/metadata";

export async function generateMetadata() {
  const { config } = await getIzbeauSettings();
  return getIzbeauMetadata(config.design);
}

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [{ config }, business] = await Promise.all([
    getIzbeauSettings(),
    getFooterSettings(),
  ]);
  return (
    <IzbeauLayout
      config={config}
      business={business}
      preview={isLocalPreview()}
    >
      {children}
    </IzbeauLayout>
  );
}
