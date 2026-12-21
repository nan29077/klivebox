import { Output } from "@/components/games/Stage";
export const dynamic = "force-dynamic";
export default async function GameOutput({ searchParams }: { searchParams: Promise<{ k?: string }> }) {
  const key = (await searchParams).k || "";
  return <Output url={"/api/overlay/game?k=" + encodeURIComponent(key)} />;
}
