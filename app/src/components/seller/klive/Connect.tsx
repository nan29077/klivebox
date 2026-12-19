"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import {
  Download,
  BookOpen,
  ChevronRight,
  ChevronLeft,
  Smartphone,
  ShieldCheck,
  ScanLine,
  Radio,
  Monitor,
  RotateCw,
  Check,
  CloudDownload,
  LogOut,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import css from "./Connect.module.css";

const steps = [
  {
    name: "설치",
    icon: Download,
    headline: "안드로이드에 K-LIVE 설치하기",
    items: [
      [
        "안드로이드에서 셀러 대시보드를 열어 주세요.",
        "방송에 쓸 휴대폰으로 로그인하고 K-LIVE APK 다운로드를 누르세요. PC에서 받았다면 USB로 본인 휴대폰의 다운로드 폴더에 옮겨도 됩니다.",
      ],
      [
        "내 파일에서 설치 파일을 열어 주세요.",
        "내 파일 → 다운로드에서 K-LIVE로 시작하는 .apk 파일을 선택하세요. K 라이브 박스에서 직접 받은 파일인지 먼저 확인하세요. PC와 iPhone은 방송 카드의 송출 설정을 이용하세요. iPhone 앱은 추후 출시 예정입니다.",
      ],
      [
        "출처를 확인하고 설치를 허용하세요.",
        "설치가 차단되면 설정 → 이 출처 허용을 켜고 뒤로 돌아와 설치를 누르세요. 설치 후에는 해당 브라우저 또는 내 파일의 설치 허용을 다시 꺼 두세요. 기기마다 메뉴 이름이 다를 수 있습니다.",
      ],
    ],
  },
  {
    name: "연결",
    icon: ScanLine,
    headline: "내 방송과 휴대폰 연결하기",
    items: [
      [
        "PC에서 방송을 먼저 만드세요.",
        "라이브 커머스 → 새 라이브 → 자체 송출을 선택하고 상품과 시간을 정한 뒤 저장하세요.",
      ],
      [
        "두 가지 QR 중 하나를 선택하세요.",
        "로그인 QR은 내 계정만 연결합니다. 방송 카드의 송출 설정 → K-LIVE 앱 → 방송 연결 QR은 로그인과 해당 방송 선택을 함께 진행합니다.",
      ],
      [
        "휴대폰과 PC의 번호를 대조하세요.",
        "K-LIVE 앱에서 QR 스캔을 눌러 읽고 두 화면의 여섯 자리가 같을 때만 PC에서 승인하세요. 앱에서 연결 완료를 누르세요. QR은 60초 동안 한 번만 쓸 수 있어요. 휴대폰 한 대만 있다면 이메일과 비밀번호로 로그인하세요.",
      ],
    ],
  },
  {
    name: "방송",
    icon: Radio,
    headline: "카메라를 확인하고 방송 시작하기",
    items: [
      [
        "미리보기로 먼저 확인하세요.",
        "예정 방송을 고르고 카메라·마이크 사용을 허용하세요. 전후면 카메라, 확대, 반전, 밝기와 음소거 상태를 확인하세요.",
      ],
      [
        "송출 중인 다른 기기를 확인하세요.",
        "같은 채널에는 K-LIVE 앱과 PRISM·OBS 중 한 곳에서만 영상을 보내세요. 기존 방송과 송출을 종료하고 신호가 사라지면 다음 방송에서 전환할 수 있습니다. 앱 송출 중에도 PC에서 채팅·상품·효과를 관리할 수 있어요.",
      ],
      [
        "방송 중 표시를 확인하세요.",
        "방송 시작을 누르면 신호 확인 후 시청 화면이 열립니다. 마칠 때는 방송 종료를 누르고 휴대폰과 PC 양쪽에서 종료를 확인하세요. 영상 전송 중에는 포인트가 사용됩니다.",
      ],
    ],
  },
  {
    name: "효과",
    icon: Monitor,
    headline: "내 방송 디자인을 바꾸는 방법",
    items: [
      [
        "PC에서 세밀하게 편집하세요.",
        "라이브 커머스 → 오버레이 관리 → K-LIVE 편집기에서 방송을 고르고 자막, 띠배너, 스티커를 추가하세요. 채팅과 구매 영역은 가리지 마세요.",
      ],
      [
        "자막과 움직이는 이미지도 편집할 수 있어요.",
        "고급 문자 효과에서 입체·네온·물결 등을 고르세요. 프레임에 GIF나 움직이는 WebP를 올리면 배속과 반복을 설정할 수 있습니다. 뷰티 탭의 보정 결과는 연결한 휴대폰에서 확인하세요.",
      ],
      [
        "방송에 적용을 누르세요.",
        "미리보기에서 위치와 순서를 확인한 뒤 적용하세요. 즉시 적용을 켜면 편집 내용이 바로 전송됩니다. 기기 적용 상태도 확인해 주세요.",
      ],
      [
        "녹화에 남는 정보를 확인하세요.",
        "영상 합성 효과는 녹화와 동시 송출에도 남습니다. 일시적인 할인이나 구매자 알림은 웹 전용을 권장합니다. OBS에 같은 구매 소스를 쓰는 경우 외부 소스를 선택하세요.",
      ],
    ],
  },
  {
    name: "도움말",
    icon: RotateCw,
    headline: "업데이트와 문제 해결",
    items: [
      [
        "새 버전 안내를 받았어요.",
        "방송을 끝낸 뒤 같은 대시보드에서 새 APK를 받아 설치하세요. 서명 불일치가 뜨면 삭제하거나 보안 설정을 바꾸지 말고 관리자에게 문의하세요.",
      ],
      [
        "연결이 끊기거나 화면이 멈춰요.",
        "인터넷과 포인트, 카메라·마이크 권한을 확인하세요. 다른 카메라 앱을 닫고 화면 잠금을 풀어 주세요. 발열이 심하면 효과를 줄이고 기기를 식혀 주세요.",
      ],
      [
        "휴대폰을 바꿨거나 분실했어요.",
        "연결 기기에서 해당 휴대폰을 해제하세요. 로그인 권한이 회수됩니다. 키 유출이 의심되면 진행 중인 방송을 확인한 뒤 송출 설정에서 키를 재발급하세요.",
      ],
    ],
  },
];
export async function requestStudio(body?: unknown, query = "") {
  const r = await fetch(
    "/api/klive" + query,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await r.json();
  if (!r.ok)
    throw Object.assign(new Error(data.error || "연결을 확인해 주세요."), {
      status: r.status,
    });
  return data;
}
function Mark() {
  return (
    <span className={css.mark}>
      <img width="26" height="26" alt="" src="/klivebox/mark.svg" />
    </span>
  );
}
export function GetApp({ compact = false }: { compact?: boolean }) {
  const [info, setInfo] = useState<{
    ready: boolean;
    version?: string;
    size: number;
    local: boolean;
  }>();
  const [page, go] = useState(-1);
  const [notice, show] = useState(false);
  const navigation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (navigation.current?.parentElement)
      navigation.current.parentElement.scrollTop = 0;
  }, [page]);
  useEffect(() => {
    fetch("/api/klive/apk?version", { cache: "no-store" })
      .then((r) => r.json())
      .then(setInfo)
      .catch(() => {});
  }, []);
  const step = steps[page] || steps[0],
    Icon = step.icon;
  const close = () => {
    go(-1);
    show(false);
  };
  const apk = (
    <a
      className={css.download}
      href="/api/klive/apk"
      download
      onClick={(e) => {
        if (!info?.ready || (info.local && page < 0)) {
          e.preventDefault();
          show(true);
          go(0);
        }
      }}
    >
      <Mark />
      <span>
        <strong>K-LIVE</strong>
        <small>APK 다운로드</small>
      </span>
      <Download size={17} />
    </a>
  );
  return (
    <div className={css.actions}>
      {apk}
      <button type="button" className={css.guide} onClick={() => go(0)}>
        <BookOpen size={17} />
        사용법 보기
      </button>
      {!compact && (
        <button type="button" className={css.link} onClick={() => go(1)}>
          <ScanLine size={16} /> 로그인 QR · 기기 관리
        </button>
      )}
      <Modal
        open={page >= 0}
        onClose={close}
        title={
          <span className={css.title}>
            <Mark />
            K-LIVE 사용 가이드
          </span>
        }
        size="xl"
        bodyClassName={css.body}
        footer={
          <div className={css.foot}>
            <span>{page + 1} / 5</span>
            {page > 0 && (
              <button
                type="button"
                className={css.light}
                onClick={() => go(page - 1)}
              >
                <ChevronLeft size={15} />
                이전
              </button>
            )}
            <button
              type="button"
              className={css.blue}
              onClick={() => (page === 4 ? close() : go(page + 1))}
            >
              {page === 4 ? "닫기" : "다음 단계"}
              <ChevronRight size={16} />
            </button>
          </div>
        }
      >
        <div className={css.nav} ref={navigation}>
          {steps.map((s, i) => (
            <button
              type="button"
              key={s.name}
              aria-pressed={i === page}
              onClick={() => go(i)}
            >
              {s.name}
            </button>
          ))}
        </div>
        <div className={css.hero}>
          <Icon size={25} />
          <div>
            <small>STEP 0{page + 1}</small>
            <h3>{step.headline}</h3>
          </div>
        </div>
        {page === 0 && (
          <div className={css.meta}>
            <CloudDownload size={19} />
            <div>
              {info?.ready ? (
                <>
                  <b>
                    {info.local
                      ? "개발 기기용 테스트 APK"
                      : "안드로이드용 K-LIVE"}{" "}
                    · v{info.version}
                  </b>{" "}
                  ·{" "}
                  <span style={{ whiteSpace: "nowrap" }}>
                    {(info.size / 1048576).toFixed(1)} MB
                  </span>
                  {info.local && (
                    <p>
                      로컬 시험용입니다. PC와 USB로 연결한 뒤 개발 PC에서 adb
                      reverse tcp:3099 tcp:3099를 실행하세요. 운영 방송에는
                      사용하지 마세요.
                    </p>
                  )}
                </>
              ) : (
                <b>
                  {notice
                    ? "아직 설치 파일이 준비되지 않았습니다."
                    : "정식 서명 APK를 준비하고 있습니다."}
                </b>
              )}
            </div>
            {info?.ready && (
              <a className={css.blue} href="/api/klive/apk" download>
                받기 <Download size={15} />
              </a>
            )}
          </div>
        )}
        {page === 1 && <PairPanel />}
        <ol className={css.steps}>
          {step.items.map(([name, text], i) => (
            <li key={name}>
              <span>{i + 1}</span>
              <div>
                <b>{name}</b>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </Modal>
    </div>
  );
}
type PairState = { id: string; code: string; expiresAt: number };
type State = {
  devices: { id: string; name: string; updatedAt: string }[];
  pairs: { id: string; match: string; name: string; approved: boolean }[];
  lease?: { id: string; connected: boolean };
};
export function PairPanel({ liveId }: { liveId?: string }) {
  const [pair, setPair] = useState<PairState>();
  const [qr, setQr] = useState(""),
    [left, setLeft] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [state, setState] = useState<State>();
  const previous = useRef(""),
    claimed = useRef("");
  const refresh = useCallback(async () => {
    try {
      const res = await requestStudio();
      setState(res);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  const pending = state?.pairs.find((p) => p.id === pair?.id);
  useEffect(() => {
    const es = new EventSource("/api/klive?events");
    es.onmessage = () => void refresh();
    return () => {
      es.close();
      if (previous.current)
        void requestStudio({ action: "cancel", id: previous.current }).catch(
          () => {},
        );
    };
  }, [refresh]);
  useEffect(() => {
    if (!pair) return;
    const tick = () => {
      const remaining = Math.max(
        0,
        Math.ceil((pair.expiresAt - Date.now()) / 1000),
      );
      setLeft(remaining);
      if (!remaining) {
        setPair(undefined);
        setQr("");
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [pair]);
  async function act(action: string, id?: string) {
    setBusy(true);
    setError("");
    try {
      const res = await requestStudio({ action, id, liveId });
      if (action === "pair") {
        const lib = await import("qrcode");
        setQr(
          await lib.toDataURL(res.code, {
            width: 240,
            margin: 2,
            color: { dark: "#102246" },
          }),
        );
        previous.current = res.id;
        setPair(res);
      } else if (action === "cancel") {
        setPair(undefined);
        setQr("");
      }
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (pending) {
      claimed.current = pending.id;
    } else if (pair && claimed.current === pair.id) {
      setPair(undefined);
      setQr("");
      claimed.current = "";
    }
  }, [pending, pair]);
  return (
    <div className={css.panel}>
      <div className={css.status}>
        <Smartphone size={18} />
        <b>{liveId ? "방송 연결" : "셀러 로그인"}</b>
        <small>
          {state?.lease?.id === liveId && liveId
            ? state?.lease?.connected
              ? "송출 중"
              : "연결 준비 중"
            : state?.devices.length
              ? "등록 기기 " + state.devices.length + "대"
              : "연결 대기"}
        </small>
      </div>
      {!pair ? (
        <button
          type="button"
          className={css.blue}
          disabled={busy}
          onClick={() => act("pair")}
        >
          <ScanLine size={17} />
          {liveId ? "방송 연결 QR" : "로그인 QR"} 만들기
        </button>
      ) : (
        <div className={css.pair}>
          {pending ? (
            <div>
              <strong>
                {pending.name} · {pending.match}
              </strong>
              <p>휴대폰의 확인 번호와 같은지 확인해 주세요.</p>
              {pending.approved ? (
                <b>앱에서 연결 완료를 눌러 주세요.</b>
              ) : (
                <button
                  disabled={busy}
                  type="button"
                  className={css.blue}
                  onClick={() => act("approve", pending.id)}
                >
                  <Check size={16} />
                  번호 일치 · 승인
                </button>
              )}
            </div>
          ) : (
            <>
              <img
                src={qr}
                width="158"
                height="158"
                alt="K-LIVE 일회용 연결 QR"
              />
              <p>앱에서 QR을 스캔하세요. 다른 사람과 공유하지 마세요.</p>
            </>
          )}
          <div className={css.status}>
            <ShieldCheck size={16} />
            {left}초 남음
            <button
              type="button"
              className={css.link}
              onClick={() => act("cancel", pair.id)}
            >
              취소
            </button>
          </div>
        </div>
      )}
      {state?.devices.map((d) => (
        <div className={css.device} key={d.id}>
          <Smartphone size={15} />
          {d.name}
          <button
            type="button"
            className={css.link}
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  d.name +
                    " 기기의 로그인을 해제할까요? 방송 중인 기기는 전송이 중단될 수 있습니다.",
                )
              )
                void act("revoke", d.id);
            }}
          >
            <LogOut size={14} />
            해제
          </button>
        </div>
      ))}
      {error && (
        <p role="alert" className={css.error}>
          {error}
        </p>
      )}
    </div>
  );
}
