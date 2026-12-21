"use client";
import { useSearchParams } from "next/navigation";
import { Output } from "@/components/games/Stage";
export default function GameOverlayClient({
  gameId,
  overlayStyle,
  overlayKey,
}: {
  gameId: string;
  overlayStyle?: "classic" | "card";
  overlayKey?: string | null;
}) {
  const preview = useSearchParams()?.get("overlay") !== "true";
  return (
    <Output
      legacy
      url={
        "/api/game/" + gameId + "?k=" + encodeURIComponent(overlayKey || "") + (preview ? "&seller=1" : "")
      }
      classic={overlayStyle === "classic"}
      preview={preview}
    />
  );
}
