"use client";
import { useRoomLinks } from "@/components/live/useHostRoom";
import { roomFetch } from "@/lib/live/roomClient";
import { newGames, hands } from "@/lib/gameStudio";
import Studio from "@/components/games/Studio";

import { Flag, Grid3X3, Hand, Heart, ShoppingBag } from "lucide-react";
import { Icon as CustomIcon } from "@/components/shared/Icon";
import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Disc3,
  Network,
  Ticket,
  Monitor,
  Hash,
  Zap,
  HelpCircle,
  BarChart3,
  Target,
  Package,
  ListOrdered,
  Trophy,
} from "lucide-react";
import {
  GAME_TYPE_META,
  GAME_TYPE_GUIDE,
  defaultConfig,
  usesItems,
  usesParticipants,
  validateGameInput,
  type GameTypeId,
} from "@/lib/gameTypes";
import GameFields from "@/components/shared/GameFields";
import GameCouponManager from "@/components/shared/GameCouponManager";
import { copyText } from "@/lib/clipboard";
import { buttonClass } from "@/components/ui/Button";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";

interface Game {
  id: string;
  type: string;
  title: string;
  items: string[];
  config: Record<string, any> | null;
  result: Record<string, any> | null;
  status: string;
  participantCount: number;
  createdAt: string;
  /** 방송 화면(OBS) 전용 열쇠 — 게임화면 주소에 붙어 정답·확률을 받아온다 */
  owned?: boolean;
  overlayToken?: string | null;
}

interface Participant {
  id: string;
  name: string;
  entry: string | null;
  isMember: boolean;
  createdAt: string;
}

const ICONS: Record<
  string,
  React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>
> = {
  Flag,
  Grid3X3,
  Hand,
  Heart,
  ShoppingBag,
  Disc3,
  Network,
  Ticket,
  Zap,
  Hash,
  HelpCircle,
  BarChart3,
  Target,
  Package,
  ListOrdered,
};

export default function SellerGameDetailClient({ game: initial }: { game: Game }) {
  const links = useRoomLinks();
  const router = useRouter();
  const [game, setGame] = useState(initial);

  const toast = useToast();
  const [totals, setTotals] = useState<number[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [qr, setQr] = useState<string>("");
  const [origin, setOrigin] = useState("");
  const [showEdit, setShowEdit] = useState(false);
  const [editTitle, setEditTitle] = useState(initial.title);
  const [editItems, setEditItems] = useState<string[]>(initial.items);
  const [editConfig, setEditConfig] = useState<Record<string, any>>({});
  const [savingEdit, setSavingEdit] = useState(false);

  const meta = GAME_TYPE_META[game.type as GameTypeId] || GAME_TYPE_META.ROULETTE;
  const Icon = ICONS[meta.icon] || Disc3;
  const cfg = game.config || {};

  const isItem = usesItems(game.type);
  const isParticipation = usesParticipants(game.type);

  const isBox = game.type === "BOX_OPEN";

  const isKeyword = game.type === "KEYWORD";
  const isQuiz = game.type === "QUIZ";
  const isNumber = game.type === "NUMBER_GUESS";
  const isVote = game.type === "VOTE";

  const running = game.status === "RUNNING";
  const finished = game.status === "FINISHED";
  // 시청자 직접 참여가 필요 없는 게임(룰렛·사다리·제비뽑기) — QR 비활성화

  useEffect(() => {
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);

  // 방송 화면 주소에는 열쇠를 함께 담는다. 이 열쇠가 있어야 오버레이가
  // 정답·키워드·확률을 받아 화면에 띄울 수 있다(시청자용 API 는 못 받는다).
  const overlayKeyQuery = game.overlayToken ? `&k=${encodeURIComponent(game.overlayToken)}` : "";
  const previewKeyQuery = game.overlayToken ? `?k=${encodeURIComponent(game.overlayToken)}` : "";
  const overlayPath = `/game/${game.id}?overlay=true${overlayKeyQuery}`;
  const previewPath = `/game/${game.id}${previewKeyQuery}`;
  const overlayUrl = origin ? `${origin}${overlayPath}` : overlayPath;
  const previewUrl = origin ? `${origin}${previewPath}` : previewPath;
  const joinUrl = origin ? `${origin}/game/${game.id}/join` : `/game/${game.id}/join`;

  // GameCouponManager(onToast) 와 같은 (문구, 성공여부) 형태 유지 — 공용 토스트로 전달
  const showToast = (msg: string, ok = true) => {
    if (ok) toast.success(msg);
    else toast.error(msg);
  };

  // QR 코드 생성 (참여 URL)
  useEffect(() => {
    if (!origin) return;
    let active = true;
    import("qrcode")
      .then((m) =>
        m.toDataURL(joinUrl, { width: 240, margin: 1, color: { dark: "#0b2f6b", light: "#ffffff" } }),
      )
      .then((url) => {
        if (active) setQr(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [origin, joinUrl]);

  // 참여자 폴링 (참여형 게임)
  const loadParticipants = useCallback(async () => {
    if (!isParticipation) return;
    try {
      const res = await roomFetch(`/api/games/${game.id}/participate`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setParticipants(data.participants || []);
      setTotals(data.counts || []);
      setGame((g) => ({ ...g, participantCount: data.count ?? g.participantCount }));
    } catch {
      /* ignore */
    }
  }, [game.id, isParticipation]);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (!isParticipation) return;
    loadParticipants();
    pollRef.current = setInterval(loadParticipants, 3000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [isParticipation, loadParticipants]);

  const copy = async (text: string, label: string) => {
    const ok = await copyText(text);
    if (ok) showToast(`${label}을(를) 복사했습니다`);
    else showToast("복사에 실패했습니다", false);
  };

  // 설정 수정
  const openEdit = () => {
    setEditTitle(game.title);
    setEditItems(game.items.length ? game.items : ["", ""]);
    setEditConfig({ ...defaultConfig(game.type), ...(game.config || {}) });
    setShowEdit(true);
  };

  const saveEdit = async () => {
    const err = validateGameInput(game.type, editTitle, editItems, editConfig);
    if (err) return showToast(err, false);
    const cleanItems = usesItems(game.type) ? editItems.map((i) => i.trim()).filter(Boolean) : [];
    const payloadConfig: Record<string, any> = { ...editConfig };
    if (Array.isArray(payloadConfig.choices))
      payloadConfig.choices = payloadConfig.choices.map((c: string) => c.trim()).filter(Boolean);
    if (Array.isArray(payloadConfig.boxes))
      payloadConfig.boxes = payloadConfig.boxes
        .filter((b: any) => String(b.label).trim())
        .map((b: any) => ({ label: String(b.label).trim(), kind: b.kind, prob: Number(b.prob) || 0 }));

    setSavingEdit(true);
    try {
      const res = await roomFetch(`/api/seller/games/${game.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          title: editTitle.trim(),
          items: cleanItems,
          config: payloadConfig,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        // update 액션은 저장 후 대기(IDLE) 상태로 초기화하고 기존 결과를 지웁니다.
        setGame((g) => ({
          ...g,
          title: editTitle.trim(),
          items: cleanItems,
          config: payloadConfig,
          status: "IDLE",
          result: null,
        }));
        showToast("설정을 수정했습니다");
        setShowEdit(false);
        router.refresh();
      } else {
        showToast(data.error || "수정에 실패했습니다", false);
      }
    } catch {
      showToast("오류가 발생했습니다", false);
    } finally {
      setSavingEdit(false);
    }
  };

  // 선택지 실시간 집계 (VOTE·QUIZ 공용)
  const voteChoices: string[] = Array.isArray(cfg.choices) ? cfg.choices : [];
  const voteCounts = voteChoices.map((_, i) =>
    isVote ? (totals[i] ?? 0) : participants.filter((p) => Number((p.entry ?? "").trim()) === i).length,
  );
  const voteTotal = voteCounts.reduce((a, b) => a + b, 0);
  const quizAnswerIndex = Number(cfg.answerIndex);

  // KEYWORD 정답 판정 (대소문자 무시)
  const keywordAnswer = String(cfg.keyword ?? "")
    .trim()
    .toLowerCase();
  const isKeywordCorrect = (entry: string | null) =>
    keywordAnswer !== "" && (entry ?? "").trim().toLowerCase() === keywordAnswer;
  const keywordCorrectCount = isKeyword ? participants.filter((p) => isKeywordCorrect(p.entry)).length : 0;

  // BOX_OPEN 참여자별 오픈 결과 파싱
  const parseBox = (entry: string | null): { label: string; kind: string } | null => {
    if (!entry) return null;
    try {
      const v = JSON.parse(entry);
      if (v && typeof v === "object" && "label" in v)
        return { label: String(v.label), kind: String(v.kind ?? "MISS") };
    } catch {
      /* ignore */
    }
    return null;
  };

  return (
    <div>
      {/* 상단 내비게이션 */}
      <div className="flex items-center justify-between mb-4">
        <Link
          href={links.tool("games")}
          className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600"
        >
          <CustomIcon name="ArrowRight" size={14} className="rotate-180" /> 게임 관리로 돌아가기
        </Link>
        <Link href={links.tool("games")} className={buttonClass("secondary", "sm", { className: "gap-1.5" })}>
          <CustomIcon name="Home" size={13} /> 게임 홈으로 가기
        </Link>
      </div>

      {/* 헤더 */}
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <div className="w-11 h-11 shrink-0 rounded-2xl bg-gradient-to-br from-brand-400 to-brand-500 flex items-center justify-center shadow-sm shadow-brand-200">
          <Icon size={22} className="text-white" strokeWidth={2} />
        </div>
        <div className="min-w-0 flex-1 break-words">
          <h1 className="text-lg sm:text-xl font-bold text-gray-900">{game.title}</h1>
          <p className="text-xs text-gray-400 mt-0.5">
            {meta.label}
            {isItem ? ` · 항목 ${game.items.length}개` : ""}
            {isParticipation ? ` · 참여 ${game.participantCount}명` : ""}
          </p>
        </div>
        <div className="ml-auto flex flex-col items-end gap-1 shrink-0">
          <button
            hidden={game.owned === false}
            onClick={openEdit}
            disabled={running}
            title={running ? "진행 중에는 수정할 수 없습니다 (리셋 후 수정)" : "게임 설정 수정"}
            className={buttonClass("secondary", "sm", { className: "gap-1.5" })}
          >
            <CustomIcon name="Edit" size={13} /> 설정 수정
          </button>
          {running && game.owned !== false && (
            <p className="hidden sm:block text-xs text-gray-500 text-right">
              진행을 마친 뒤 수정할 수 있어요.
            </p>
          )}
        </div>
      </div>

      <Studio
        key={game.id}
        id={game.id}
        onState={(status, result) => setGame((g) => ({ ...g, status, result }))}
      />

      {/* 결과 발표 (종료 시) — 종료된 게임은 결과를 컨트롤 바로 아래에 먼저 보여준다 */}
      {finished && game.result && (
        <div className="bg-white rounded-xl border border-emerald-100 p-5 mb-5">
          <div className="flex items-center gap-2 mb-3">
            <Trophy size={16} className="text-emerald-500" />
            <h2 className="text-sm font-bold text-gray-900">결과</h2>
          </div>
          <ResultView type={game.type} result={game.result} />
        </div>
      )}

      {/* 게임 쿠폰 관리 (상태 무관) */}
      {game.owned !== false && (isParticipation || usesItems(game.type)) && !isVote && (
        <GameCouponManager gameId={game.id} onToast={showToast} />
      )}

      {/* 실시간 참여자 (참여형) */}
      {isParticipation && (
        <div className="bg-white rounded-xl border border-gray-100 p-5 mb-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <CustomIcon name="Users" size={16} className="text-brand-500" />
              <h2 className="text-sm font-bold text-gray-900">실시간 참여자</h2>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-brand-100 text-brand-700">
                {game.participantCount}명
              </span>
            </div>
            <button
              onClick={loadParticipants}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-400 hover:text-brand-700"
            >
              <CustomIcon name="Reorder" size={12} /> 새로고침
            </button>
          </div>

          {/* VOTE·QUIZ: 선택지별 실시간 바 차트 */}
          {(isVote || isQuiz) && (
            <div className="space-y-2 mb-3">
              {voteChoices.map((c, i) => {
                const cnt = voteCounts[i];
                const pct = voteTotal > 0 ? Math.round((cnt / voteTotal) * 100) : 0;
                const isAns = isQuiz && quizAnswerIndex === i;
                return (
                  <div key={i}>
                    <div className="flex items-center justify-between text-[12px] mb-1">
                      <span className={`font-semibold ${isAns ? "text-emerald-700" : "text-gray-700"}`}>
                        {String.fromCharCode(65 + i)}. {c}
                        {isAns && <span className="ml-1 text-[10px] font-bold text-emerald-600">정답</span>}
                      </span>
                      <span className="text-gray-400">
                        {cnt}
                        {isVote ? "표" : "명"} · {pct}%
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-gray-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${isAns ? "bg-gradient-to-r from-emerald-400 to-emerald-500" : "bg-gradient-to-r from-brand-400 to-brand-500"}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* KEYWORD: 정답자 수 요약 */}
          {isKeyword && participants.length > 0 && (
            <p className="text-[11px] text-gray-500 mb-2">
              정답 <b className="text-emerald-600">{keywordCorrectCount}명</b> · 전체 {participants.length}명
              {cfg.winnerCount ? ` (선착순 ${cfg.winnerCount}명 당첨)` : ""}
            </p>
          )}

          {game.participantCount === 0 ? (
            <p className="text-xs text-gray-400 text-center py-4">
              아직 참여자가 없어요. 선택한 방식으로 참여를 열어주세요.
            </p>
          ) : isVote ? (
            <p className="text-[11px] text-gray-400 text-center py-1">익명 투표 · 총 {voteTotal}표</p>
          ) : (
            <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
              {participants.map((p) => {
                // 타입별 참여자 표시
                let extra: React.ReactNode = null;
                if (isKeyword) {
                  const ok = isKeywordCorrect(p.entry);
                  extra = (
                    <b className={ok ? "text-emerald-600" : "text-gray-400"}>
                      · {p.entry}
                      {ok && <CustomIcon name="Check" size={11} className="ml-0.5 align-[-1px]" />}
                    </b>
                  );
                } else if (isNumber) {
                  extra = <b className="text-brand-700">· {p.entry}</b>;
                } else if (isQuiz && p.entry != null) {
                  const idx = Number(p.entry);
                  const ok = idx === quizAnswerIndex;
                  extra = (
                    <b className={ok ? "text-emerald-600" : "text-gray-400"}>
                      · {Number.isInteger(idx) ? String.fromCharCode(65 + idx) : "-"}
                      {ok && <CustomIcon name="Check" size={11} className="ml-0.5 align-[-1px]" />}
                    </b>
                  );
                } else if (isBox) {
                  const box = parseBox(p.entry);
                  if (box) {
                    const miss = box.kind === "MISS";
                    extra = <b className={miss ? "text-gray-400" : "text-brand-700"}>· {box.label}</b>;
                  }
                }
                return (
                  <span
                    key={p.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gray-50 border border-gray-100 text-[11px] text-gray-600"
                  >
                    {p.isMember && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                    {p.name}
                    {extra}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {game.owned !== false && (
        <>
          <div className="bg-white rounded-xl border border-gray-100 p-5 mb-5">
            <div className="flex items-center gap-2 mb-3">
              <Monitor size={16} className="text-brand-500" />
              <h2 className="text-sm font-bold text-gray-900">게임별 기존 주소 (OBS · 프리즘)</h2>
            </div>

            {/* 오버레이 URL */}
            <label className="block text-[11px] font-semibold text-gray-500 mb-1.5">
              오버레이 URL (투명 배경)
            </label>
            <div className="flex items-center gap-2 mb-2">
              <input
                readOnly
                value={overlayUrl}
                className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border border-gray-200 bg-gray-50 text-[12px] text-gray-600 font-mono truncate"
              />
              <button
                onClick={() => copy(overlayUrl, "오버레이 URL")}
                className={buttonClass("primary", "md", { className: "gap-1.5 shrink-0" })}
              >
                <CustomIcon name="Copy" size={14} /> 복사
              </button>
            </div>
            <div className="flex items-center gap-3 mb-4">
              <a
                href={overlayUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-brand-700 hover:text-brand-800"
              >
                <Monitor size={12} /> 게임화면 보기
              </a>
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-gray-500 hover:text-gray-700"
              >
                <CustomIcon name="ArrowRight" size={12} /> 미리보기 (일반 배경)
              </a>
            </div>

            {/* OBS 안내 */}
            <div className="rounded-xl bg-gray-50 border border-gray-100 p-4 mb-3">
              <div className="flex items-center gap-1.5 mb-2">
                <CustomIcon name="Video" size={14} className="text-gray-500" />
                <h3 className="text-[13px] font-bold text-gray-700">OBS Studio 설정 방법</h3>
              </div>
              <ol className="text-[12px] text-gray-600 leading-relaxed space-y-1 list-decimal pl-4">
                <li>
                  OBS 실행 → <b>소스</b> 추가(+) → <b>브라우저</b> 선택
                </li>
                <li>
                  URL에 위 <b>오버레이 URL</b> 붙여넣기
                </li>
                <li>
                  <b>투명 배경</b> 체크
                </li>
                <li>세로 1080×1920 또는 가로 1920×1080으로 설정</li>
                <li>
                  확인 후 게임 소스를 <b>최상단 레이어</b>로 이동
                </li>
              </ol>
            </div>

            {/* 프리즘 안내 */}
            <div className="rounded-xl bg-gray-50 border border-gray-100 p-4 mb-3">
              <div className="flex items-center gap-1.5 mb-2">
                <CustomIcon name="Video" size={14} className="text-gray-500" />
                <h3 className="text-[13px] font-bold text-gray-700">Prism Live Studio 설정 방법</h3>
              </div>
              <ol className="text-[12px] text-gray-600 leading-relaxed space-y-1 list-decimal pl-4">
                <li>
                  레이아웃 편집 → <b>소스 추가</b> → <b>웹 브라우저</b> 선택
                </li>
                <li>
                  위 <b>오버레이 URL</b> 입력, <b>투명 배경</b> 옵션 활성화
                </li>
                <li>화면에서 크기 및 위치 조정</li>
              </ol>
            </div>

            {/* 원리 */}
            <div className="flex items-start gap-2 bg-brand-50 border border-brand-100 rounded-xl px-4 py-3">
              <CustomIcon name="Warning" size={15} className="text-brand-500 mt-0.5 shrink-0" />
              <p className="text-[11px] text-brand-800 leading-relaxed">
                <b>투명 배경 작동 원리</b> — URL 뒤 <b>?overlay=true</b> 파라미터가 배경을 투명하게 처리해,
                크로마키 없이 게임 UI만 방송 화면에 오버레이됩니다. (권장 캔버스 1920×1080)
              </p>
            </div>
          </div>

          {isParticipation && cfg.modeJoin !== "click" && qr && (
            <div className="kbg-hub kbg-link">
              <img width="100" src={qr} alt="참여 QR" />
              <a download="qr.png" href={qr}>
                QR 다운로드
              </a>
              <button onClick={() => copy(joinUrl, "참여 링크")}>참여 링크 복사</button>
              <a href={joinUrl} target="_blank" rel="noreferrer">
                참여 화면 보기
              </a>
            </div>
          )}
        </>
      )}
      {/* 설정 요약 */}
      <div className="bg-white rounded-xl border border-gray-100 p-5">
        <h2 className="text-sm font-bold text-gray-900 mb-3">게임 설정</h2>
        <ConfigSummary type={game.type} items={game.items} config={cfg} />
      </div>

      {/* 설정 수정 모달 */}
      {/* 입력 폼 — 바깥 클릭으로 닫히지 않음(입력 보호), ESC·X·취소로 닫기 */}
      <Modal
        open={showEdit}
        onClose={() => setShowEdit(false)}
        title={`게임 설정 수정 · ${meta.label}`}
        size="lg"
        closeOnEsc={!savingEdit}
        footer={
          running ? undefined : (
            <ModalActions
              onCancel={() => setShowEdit(false)}
              onConfirm={saveEdit}
              confirmText="저장"
              confirmLoading={savingEdit}
              extra={
                <>
                  저장하면 게임이 <b>대기</b> 상태로 초기화되며 기존 결과는 지워집니다.
                </>
              }
            />
          )
        }
      >
        {running ? (
          <div className="flex items-start gap-2 bg-brand-50 border border-brand-100 rounded-lg px-4 py-3 text-xs text-brand-800 leading-relaxed">
            <CustomIcon name="Warning" size={15} className="text-brand-500 mt-0.5 shrink-0" />
            진행 중인 게임은 수정할 수 없습니다. 먼저 <b>리셋</b>한 뒤 수정하세요.
          </div>
        ) : (
          <>
            <div className="text-[11px] text-gray-500 leading-relaxed bg-brand-50/60 border border-brand-100 rounded-lg px-3 py-2 mb-4">
              {GAME_TYPE_GUIDE[game.type as GameTypeId]}
            </div>
            <GameFields
              type={game.type as GameTypeId}
              title={editTitle}
              items={editItems}
              config={editConfig}
              onTitle={setEditTitle}
              onItems={setEditItems}
              onConfig={setEditConfig}
            />
          </>
        )}
      </Modal>
    </div>
  );
}

/* ── 결과 표시 ── */
function ResultView({ type, result }: { type: string; result: Record<string, any> }) {
  const chip = (label: string, i?: number) => (
    <span
      key={label + i}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-100 text-[12px] font-bold text-emerald-800"
    >
      <Trophy size={12} className="text-emerald-500" /> {label}
    </span>
  );

  if (type === "VOTE") {
    const choices: string[] = result.choices || [];
    const counts: number[] = result.counts || [];
    const total = result.total || 0;
    return (
      <div>
        {result.winnerIndex >= 0 && (
          <p className="text-sm font-bold text-emerald-700 mb-3 flex items-center gap-1.5">
            <Trophy size={14} className="text-emerald-500" /> 최다 득표: {result.winnerLabel}
          </p>
        )}
        <div className="space-y-2">
          {choices.map((c, i) => {
            const pct = total > 0 ? Math.round((counts[i] / total) * 100) : 0;
            return (
              <div key={i}>
                <div className="flex justify-between text-[12px] mb-1">
                  <span className="font-semibold text-gray-700">{c}</span>
                  <span className="text-gray-400">
                    {counts[i]}표 · {pct}%
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-gray-100 overflow-hidden">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (type === "BOX_OPEN" && result.box) {
    const kindLabel: Record<string, string> = { PRODUCT: "상품", COUPON: "쿠폰", MISS: "꽝" };
    return (
      <p className="text-sm font-bold text-gray-800">
        열린 박스: <span className="text-brand-700">{result.box.label}</span>{" "}
        <span className="text-[11px] text-gray-400">({kindLabel[result.box.kind] || result.box.kind})</span>
      </p>
    );
  }

  if (type === "SEQUENTIAL" && Array.isArray(result.ranks)) {
    return (
      <div className="space-y-1.5">
        {result.ranks.map((r: any) => (
          <div key={r.rank} className="flex items-center gap-2 text-[13px]">
            <span className="w-6 h-6 rounded-full bg-brand-600 text-white text-[11px] font-bold flex items-center justify-center">
              {r.rank}
            </span>
            <b className="text-gray-800">{r.name}</b>
            {r.reward && <span className="text-[11px] text-gray-400">— {r.reward}</span>}
          </div>
        ))}
      </div>
    );
  }

  if (type === "GOAL_GAUGE")
    return <p>{result.achieved ? "목표 달성 · " + result.count + "건" : "목표 미달"}</p>;
  if (type === "LADDER" && result.order)
    return (
      <div className="flex flex-wrap gap-2">
        {result.order.map((v: string, i: number) => chip(i + 1 + "번 → " + v, i))}
      </div>
    );
  if (result.winner) return <div className="flex flex-wrap gap-2">{chip(result.winner)}</div>;

  const winners: string[] = Array.isArray(result.winners) ? result.winners : [];
  if (winners.length === 0) return <p className="text-xs text-gray-400">당첨자가 없습니다.</p>;
  return <div className="flex flex-wrap gap-2">{winners.map((w, i) => chip(w, i))}</div>;
}

/* ── 설정 요약 ── */
function ConfigSummary({
  type,
  items,
  config,
}: {
  type: string;
  items: string[];
  config: Record<string, any>;
}) {
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-start gap-3 text-[13px] py-1.5">
      <span className="text-gray-400 w-24 shrink-0">{label}</span>
      <span className="text-gray-800 font-medium">{value}</span>
    </div>
  );

  if (newGames.includes(type)) {
    return (
      <div>
        {row("당첨 인원", (config.winnerCount || 1) + "명")}
        {config.prize && row("당첨 경품", config.prize)}
        {type === "RPS" && row("첫 판", hands[config.hand])}
        {type === "BAG" && row("예산", config.budget.toLocaleString() + "원")}
      </div>
    );
  }
  if (usesItems(type)) {
    return (
      <div>
        <div className="flex flex-wrap gap-2">
          {items.map((item, i) => (
            <span
              key={i}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-brand-50 border border-brand-100 text-[12px] font-semibold text-brand-800"
            >
              <span className="w-4 h-4 rounded-full bg-brand-200 text-brand-800 text-[9px] font-bold flex items-center justify-center">
                {i + 1}
              </span>
              {item}
            </span>
          ))}
        </div>
        {type === "SEQUENTIAL" && (
          <div className="mt-3 pt-3 border-t border-gray-100">
            {row("당첨 순위", `1등 ~ ${config.rankCount ?? "-"}등`)}
          </div>
        )}
      </div>
    );
  }

  if (type === "KEYWORD")
    return (
      <div>
        {row("키워드", config.keyword || "-")}
        {row("당첨 인원", `${config.winnerCount ?? 1}명`)}
        {config.reward ? row("보상", config.reward) : null}
      </div>
    );

  if (type === "NUMBER_GUESS")
    return (
      <div>
        {row("정답", config.answer)}
        {row("범위", `${config.min} ~ ${config.max}`)}
        {row("당첨 방식", config.mode === "exact" ? "정답자" : "가장 가까운 N명")}
        {row("당첨 인원", `${config.winnerCount ?? 1}명`)}
      </div>
    );

  if (type === "QUIZ")
    return (
      <div>
        {row("문제", config.question || "-")}
        {row(
          "선택지",
          (config.choices || []).map((c: string, i: number) => (
            <span
              key={i}
              className={`inline-block mr-1.5 px-2 py-0.5 rounded ${Number(config.answerIndex) === i ? "bg-emerald-100 text-emerald-700 font-bold" : "bg-gray-100 text-gray-600"}`}
            >
              {c}
            </span>
          )),
        )}
        {row("제한시간", `${config.timeLimit ?? 30}초`)}
      </div>
    );

  if (type === "VOTE")
    return (
      <div>
        {row("주제", config.topic || "-")}
        {row("선택지", (config.choices || []).join(", "))}
        {row("제한시간", `${config.timeLimit ?? 30}초`)}
      </div>
    );

  if (type === "GOAL_GAUGE")
    return (
      <div>
        {row("목표 수량", `${config.target ?? 0}건`)}
        {config.reward ? row("달성 보상", config.reward) : null}
      </div>
    );

  if (type === "BOX_OPEN") {
    const kindLabel: Record<string, string> = { PRODUCT: "상품", COUPON: "쿠폰", MISS: "꽝" };
    return (
      <div className="space-y-1.5">
        {(config.boxes || []).map((b: any, i: number) => (
          <div key={i} className="flex items-center gap-2 text-[13px]">
            <b className="text-gray-800">{b.label}</b>
            <span className="text-[11px] text-gray-400">({kindLabel[b.kind] || b.kind})</span>
            <span className="ml-auto text-brand-700 font-bold">{b.prob}%</span>
          </div>
        ))}
        <p className="text-[11px] text-gray-400 mt-1">시청자가 각자 박스를 열어 확률대로 결과를 받습니다.</p>
      </div>
    );
  }

  if (type === "SEQUENTIAL") {
    const rewards: string[] = Array.isArray(config.rewards) ? config.rewards : [];
    const hasReward = rewards.some((r) => r && r.trim());
    return (
      <div>
        {row("당첨 순위", `1등 ~ ${config.rankCount ?? "-"}등`)}
        {hasReward &&
          row(
            "순위별 보상",
            <div className="flex flex-col gap-0.5">
              {rewards.map((r, i) =>
                r && r.trim() ? (
                  <span key={i}>
                    <span className="text-brand-700 font-bold">{i + 1}등</span> — {r}
                  </span>
                ) : null,
              )}
            </div>,
          )}
        <p className="text-[11px] text-gray-400 mt-2">시청자가 참여하면 참여자 풀에서 순위를 추첨합니다.</p>
      </div>
    );
  }

  return null;
}
