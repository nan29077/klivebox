"use client";

import Image from "next/image";
import { useId } from "react";
import { Download } from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";
import css from "./Connect.module.css";

export function AppMark() {
  return (
    <span className={css.mark}>
      <Image width={26} height={26} unoptimized alt="" src="/klivebox/mark.svg" />
    </span>
  );
}

export default function AppDownload({ toolbar = true }: { toolbar?: boolean }) {
  const iosNoteId = useId();
  const { appAlert } = useAppDialog();
  return (
    <div className={toolbar ? css.downloadGroup + " " + css.toolbar : css.downloadGroup}>
      <button
        type="button"
        className={css.download}
        aria-describedby={iosNoteId}
        aria-haspopup="dialog"
        data-testid="klive-download"
        onClick={() => {
          void appAlert({
            title: "송출 앱 다운로드 준비 중",
            message: "K-LIVE 앱을 준비하고 있어요.\n지금은 PRISM 또는 OBS로 송출해 주세요.",
          });
        }}
      >
        <AppMark />
        <span>
          {toolbar ? "방송 앱 받기" : <><strong>K-LIVE</strong><small>APK 다운로드</small></>}
        </span>
        <Download size={17} />
      </button>
      <span id={iosNoteId} className={css.iosNote}>아이폰(iOS) 미지원</span>
    </div>
  );
}
