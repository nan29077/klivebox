import { LiveEntryProvider } from "@/components/live/LiveEntry";

export default function LiveViewerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <LiveEntryProvider>{children}</LiveEntryProvider>;
}
