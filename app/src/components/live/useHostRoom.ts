"use client";
import { createContext, useContext } from "react";
import { hostRoomPath } from "@/lib/live/roomClient";

export type Slot = { slotNo: number; sellerId: string };
export type HostRoom = {
  slot: Slot;
  title: string;
  studioId: string;
  panel: string;
  hostType: "PARTNER" | "AGENCY";
};
export const RoomContext = createContext<HostRoom | null>(null);
export const useHostRoom = () => useContext(RoomContext);

export function useRoomLinks() {
  const room = useHostRoom();
  return {
    tool: (panel: string, detail?: string) => {
      if (!room) return "/seller/" + panel + (detail ? "/" + detail : "");
      const id = ["shop", "shortform", "alimtalk"].includes(panel) ? room.studioId : room.slot.sellerId;
      return hostRoomPath(room.hostType, id, panel, detail);
    },
    connect: (path: string) => room ? path + (path.includes("?") ? "&" : "?") + "room=" + encodeURIComponent(room.studioId) : path,
  };
}
