"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";
import {
  MAX_SETTLE_RULE_SELECTION,
  normalizeRule,
  ruleLabel,
  SETTLE_TARGET_LABEL,
  SETTLE_TARGETS,
  type SettleMode,
  type SettleRule,
  type SettleTarget,
} from "@/lib/settleRuleShared";

type Member = {
  id: string;
  name: string;
  sub: string;
  active: boolean;
  group: string;
  rule: SettleRule | null;
};
type Data = {
  tableReady: boolean;
  defaults: Record<SettleTarget, SettleRule>;
  members: Record<SettleTarget, Member[]>;
};
type DraftRule = { mode: SettleMode; value: string };
type Change =
  | { kind: "default"; target: SettleTarget; rule: SettleRule }
  | {
      kind: "own";
      target: SettleTarget;
      targetIds: string[];
      rule: SettleRule | null;
    };

const PAGE_SIZE = 20;
const MODE_OPTIONS = [
  {
    mode: "BIZ_DAYS",
    label: "결제 후 영업일",
    presets: [0, 3, 5, 7, 10],
    min: 0,
    max: 60,
    unit: "영업일",
  },
  {
    mode: "MONTHLY",
    label: "매월 지정일",
    presets: [1, 5, 10, 15, 25, 31],
    min: 1,
    max: 31,
    unit: "일",
  },
] as const;
const primary =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-[#0050c8] px-4 py-2 text-sm font-bold text-white hover:bg-[#003e9b] disabled:opacity-50";
const secondary =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const checkbox = "h-4 w-4 shrink-0 rounded border-slate-300 accent-[#0050c8]";
const grid =
  "md:grid md:grid-cols-[1.5rem_minmax(0,1.55fr)_minmax(0,1fr)_minmax(0,1.2fr)_5.5rem] md:items-center md:gap-x-3";

function toDraft(rule: SettleRule): DraftRule {
  return { mode: rule.mode, value: String(rule.value) };
}

function validRule(draft: DraftRule | null) {
  return draft && /^\d+$/.test(draft.value) ? normalizeRule(draft) : null;
}

function RuleEditor({
  draft,
  onChange,
  target,
  disabled,
}: {
  draft: DraftRule;
  onChange: (draft: DraftRule) => void;
  target: SettleTarget;
  disabled: boolean;
}) {
  const id = useId();
  const option = MODE_OPTIONS.find(({ mode }) => mode === draft.mode)!;
  const invalid = !validRule(draft);
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3">
      <legend className="sr-only">일정 계산 방식과 날짜</legend>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:max-w-sm">
        {MODE_OPTIONS.map(({ mode, label, min, max }) => (
          <button
            key={mode}
            type="button"
            aria-pressed={draft.mode === mode}
            onClick={() => {
              if (mode !== draft.mode)
                onChange({
                  mode,
                  value: String(
                    Math.min(max, Math.max(min, Number(draft.value))),
                  ),
                });
            }}
            className={
              draft.mode === mode
                ? "min-h-10 rounded-lg bg-white px-2 text-sm font-bold text-[#0046ae] shadow-sm"
                : "min-h-10 rounded-lg px-2 text-sm font-semibold text-slate-600 hover:bg-white"
            }
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-slate-600">
        {draft.mode === "MONTHLY"
          ? "지난달분을 지정한 날짜에 확정해요. 해당 날짜가 없는 달은 말일에 확정해요."
          : target === "AGENCY"
            ? "주말과 공휴일은 건너뛰어요. 월 단위 에이전시 수수료는 해당 월 말일부터 계산해요."
            : "결제일 이후 주말과 공휴일을 건너뛰어요. 0영업일은 결제 당일이에요."}
      </p>
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label="자주 쓰는 일정"
      >
        {option.presets.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={draft.value === String(value)}
            onClick={() => onChange({ ...draft, value: String(value) })}
            className={
              draft.value === String(value)
                ? "min-h-10 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-bold text-[#0046ae]"
                : "min-h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            }
          >
            {value === 0
              ? "당일"
              : value === 31 && draft.mode === "MONTHLY"
                ? "말일"
                : value + option.unit}
          </button>
        ))}
      </div>
      <label className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-700">
        직접 입력
        <input
          className="h-11 w-20 rounded-lg border border-slate-300 bg-white px-3 text-right tabular-nums"
          inputMode="numeric"
          pattern="[0-9]*"
          value={draft.value}
          aria-invalid={invalid}
          aria-describedby={id}
          onChange={(event) =>
            onChange({ ...draft, value: event.target.value.replace(/\D/g, "") })
          }
        />
        <span
          id={id}
          className={
            "text-xs " +
            (invalid ? "font-semibold text-rose-700" : "text-slate-500")
          }
        >
          {option.min}~{option.max}
          {option.unit}
        </span>
      </label>
    </fieldset>
  );
}

export default function AdminSettleRulesClient() {
  const { appConfirm } = useAppDialog();
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [saveError, setSaveError] = useState("");
  const [tab, setTab] = useState<SettleTarget>("SELLER");
  const [defaultDraft, setDefaultDraft] = useState<DraftRule | null>(null);
  const [ownDraft, setOwnDraft] = useState<DraftRule | null>(null);
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const ownEditor = useRef<HTMLDivElement>(null);
  const ownEditorOpen = ownDraft !== null;

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const response = await fetch("/api/admin/settle-rules", {
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "일정을 불러오지 못했어요.");
      setData(result);
    } catch (error) {
      setLoadError((error as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (ownEditorOpen) {
      ownEditor.current?.focus({ preventScroll: true });
      ownEditor.current?.scrollIntoView({ block: "nearest" });
    }
  }, [ownEditorOpen]);

  useEffect(() => {
    if (!selection.size) setOwnDraft(null);
  }, [selection.size]);

  const members = data?.members[tab];
  const label = SETTLE_TARGET_LABEL[tab];
  const matching = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (
      members?.filter(
        (member) =>
          !term ||
          [member.name, member.sub, member.group].some((text) =>
            text.toLowerCase().includes(term),
          ),
      ) ?? []
    );
  }, [members, query]);
  const pageCount = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const rows = matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const ownSelected =
    members?.filter((member) => selection.has(member.id) && member.rule) ?? [];
  const selectedHere = rows.filter((member) => selection.has(member.id)).length;
  const allHere = rows.length > 0 && selectedHere === rows.length;
  const defaultRule = data?.defaults[tab] ?? null;
  const editingDefault = defaultDraft ?? (defaultRule && toDraft(defaultRule));
  const newDefault = validRule(editingDefault);
  const newOwn = validRule(ownDraft);
  const defaultChanged =
    newDefault &&
    defaultRule &&
    (newDefault.value !== defaultRule.value ||
      newDefault.mode !== defaultRule.mode);

  function selectTab(next: SettleTarget) {
    if (next === tab) return;
    setTab(next);
    setDefaultDraft(null);
    setOwnDraft(null);
    setQuery("");
    setPage(1);
    setSelection(new Set());
    setNotice("");
    setSaveError("");
  }

  function toggleMembers(ids: string[], checked: boolean) {
    setSelection((current) => {
      const next = new Set(current);
      ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
      return next.size <= MAX_SETTLE_RULE_SELECTION ? next : current;
    });
    setNotice("");
    setSaveError("");
  }

  async function save(change: Change) {
    setBusy(true);
    setSaveError("");
    setNotice("");
    const isDefault = change.kind === "default";
    const restoring = !isDefault && change.rule === null;
    const title = isDefault
      ? "기본 일정 저장"
      : restoring
        ? "기본 일정으로 되돌리기"
        : "개별 일정 적용";
    try {
      const summary = isDefault
        ? label +
          " 기본 일정을 " +
          ruleLabel(change.rule) +
          "(으)로 변경해요. 개별 일정을 쓰는 회원은 기존 개별 일정을 따릅니다."
        : restoring
          ? "개별 일정이 있는 " +
            change.targetIds.length +
            "명의 일정을 지우고, " +
            label +
            " 기본 일정을 적용해요."
          : change.targetIds.length +
            "명에게 " +
            ruleLabel(change.rule!) +
            " 일정을 적용해요.";
      if (
        !(await appConfirm({
          title,
          message: summary + "\n지급 전 금액의 출금 가능일이 달라질 수 있어요.",
          confirmText: title,
        }))
      )
        return;
      const response = await fetch("/api/admin/settle-rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "일정을 저장하지 못했어요.");

      if (change.kind === "default") {
        setData(
          (current) =>
            current && {
              ...current,
              defaults: { ...current.defaults, [change.target]: result.rule },
            },
        );
        setDefaultDraft(null);
        setNotice(label + " 기본 일정을 저장했어요.");
      } else {
        const ids = new Set(change.targetIds);
        setData(
          (current) =>
            current && {
              ...current,
              members: {
                ...current.members,
                [change.target]: current.members[change.target].map((member) =>
                  ids.has(member.id)
                    ? { ...member, rule: change.rule }
                    : member,
                ),
              },
            },
        );
        setSelection(new Set());
        setOwnDraft(null);
        setNotice(
          change.targetIds.length +
            (restoring
              ? "명을 기본 일정으로 되돌렸어요."
              : "명의 개별 일정을 저장했어요."),
        );
      }
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!data || !defaultRule || !editingDefault) {
    return loadError ? (
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 rounded-xl bg-rose-50 p-4">
        <p role="alert" className="text-sm text-rose-800">
          {loadError}
        </p>
        <button type="button" className={secondary} onClick={() => void load()}>
          다시 불러오기
        </button>
      </div>
    ) : (
      <p role="status" className="py-10 text-center text-sm text-slate-500">
        정산 일정을 불러오는 중…
      </p>
    );
  }

  return (
    <div
      className="mx-auto max-w-5xl space-y-4 sm:space-y-5"
      data-testid="admin-settle-rules"
    >
      <header className="rounded-2xl border border-blue-100 bg-gradient-to-br from-white to-blue-50/80 p-4 sm:p-6">
        <div className="flex items-center gap-2.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-100 text-[#0050c8]">
            <CalendarDays size={21} aria-hidden />
          </span>
          <h1 className="text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
            정산 확정일
          </h1>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          셀러·파트너·에이전시의 기본 일정을 관리합니다. 개별 일정이 있는 회원은
          본인의 일정을 우선 적용하며, 확정일 낮 12시(한국 시간)부터 출금할 수
          있습니다.
        </p>
      </header>

      <nav
        aria-label="정산 대상"
        className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1 sm:max-w-sm"
      >
        {SETTLE_TARGETS.map((target) => (
          <button
            key={target}
            type="button"
            disabled={busy}
            aria-pressed={tab === target}
            className={
              tab === target
                ? "min-h-11 rounded-lg bg-[#0050c8] px-2 text-sm font-bold text-white"
                : "min-h-11 rounded-lg px-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            }
            data-strong={tab === target ? "" : undefined}
            data-testid={"settle-tab-" + target}
            onClick={() => selectTab(target)}
          >
            {SETTLE_TARGET_LABEL[target]}
          </button>
        ))}
      </nav>
      {!data.tableReady && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          회원별 일정 저장을 사용할 수 없어요. 기본 일정은 저장할 수 있습니다.
        </p>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="mb-4 border-b border-slate-100 pb-3">
          <h2 className="font-bold text-slate-950">{label} 기본 일정</h2>
          <p className="mt-1 text-sm text-slate-600">
            현재 적용 중{" "}
            <strong className="font-semibold text-slate-900">
              {ruleLabel(defaultRule)}
            </strong>
          </p>
        </div>
        <div className="space-y-4">
          <RuleEditor
            target={tab}
            draft={editingDefault}
            disabled={busy}
            onChange={setDefaultDraft}
          />
          <button
            type="button"
            className={primary + " w-full sm:w-auto"}
            data-strong=""
            data-testid="settle-default-save"
            disabled={busy || !defaultChanged}
            onClick={() =>
              newDefault &&
              void save({ kind: "default", target: tab, rule: newDefault })
            }
          >
            기본 일정 저장
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-slate-950">{label}별 적용 일정</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              {matching.length.toLocaleString()}명
              {query.trim() ? " 검색됨" : ""}
            </p>
          </div>
          <label className="relative w-full sm:max-w-xs">
            <span className="sr-only">회원 검색</span>
            <Search
              size={16}
              aria-hidden
              className="pointer-events-none absolute left-3 top-3.5 text-slate-500"
            />
            <input
              type="search"
              value={query}
              placeholder="이름·이메일·코드·소속 검색"
              className="h-11 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm"
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
            />
          </label>
        </div>

        {selection.size > 0 && (
          <div
            className={
              (ownEditorOpen ? "" : "sticky top-16 z-20 lg:static ") +
              "mb-3 space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm"
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="mr-auto font-bold text-blue-900"
                aria-live="polite"
              >
                {selection.size.toLocaleString()}명 선택
              </span>
              <button
                type="button"
                className="min-h-10 px-2 text-xs font-semibold text-blue-800 underline underline-offset-2"
                disabled={busy}
                onClick={() => {
                  setSelection(new Set());
                  setOwnDraft(null);
                }}
              >
                선택 해제
              </button>
              {!ownDraft && (
                <button
                  type="button"
                  className={secondary}
                  disabled={busy || !data.tableReady}
                  onClick={() =>
                    setOwnDraft(
                      toDraft(
                        selection.size === 1
                          ? (ownSelected[0]?.rule ?? defaultRule)
                          : defaultRule,
                      ),
                    )
                  }
                >
                  <SlidersHorizontal size={15} aria-hidden />
                  개별 일정 설정
                </button>
              )}
              {!!ownSelected.length && (
                <button
                  type="button"
                  className={secondary}
                  disabled={busy || !data.tableReady}
                  onClick={() =>
                    void save({
                      kind: "own",
                      target: tab,
                      targetIds: ownSelected.map((member) => member.id),
                      rule: null,
                    })
                  }
                >
                  <RotateCcw size={15} aria-hidden />
                  기본 일정으로 되돌리기
                </button>
              )}
            </div>
            {ownDraft && (
              <div
                ref={ownEditor}
                tabIndex={-1}
                className="scroll-mt-20 space-y-3 rounded-lg border border-blue-100 bg-white p-3"
              >
                <RuleEditor
                  draft={ownDraft}
                  onChange={setOwnDraft}
                  target={tab}
                  disabled={busy}
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={primary}
                    data-strong=""
                    data-testid="settle-own-save"
                    disabled={busy || !newOwn}
                    onClick={() =>
                      newOwn &&
                      void save({
                        kind: "own",
                        target: tab,
                        targetIds: [...selection],
                        rule: newOwn,
                      })
                    }
                  >
                    선택 회원에 적용
                  </button>
                  <button
                    type="button"
                    className={secondary}
                    disabled={busy}
                    onClick={() => setOwnDraft(null)}
                  >
                    취소
                  </button>
                </div>
              </div>
            )}
            {selection.size === MAX_SETTLE_RULE_SELECTION && (
              <p className="text-xs text-blue-900">
                한 번에 최대 {MAX_SETTLE_RULE_SELECTION}명까지 적용할 수 있어요.
              </p>
            )}
          </div>
        )}

        {rows.length ? (
          <>
            <div
              className={
                grid +
                " mb-2 flex items-center gap-2 rounded-lg bg-slate-100 px-3 text-xs font-semibold text-slate-700 md:bg-white"
              }
            >
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  className={checkbox}
                  aria-label="현재 페이지 전체 선택"
                  checked={allHere}
                  disabled={
                    busy ||
                    !data.tableReady ||
                    (!allHere &&
                      selection.size + rows.length - selectedHere >
                        MAX_SETTLE_RULE_SELECTION)
                  }
                  ref={(input) => {
                    if (input)
                      input.indeterminate = selectedHere > 0 && !allHere;
                  }}
                  onChange={(event) =>
                    toggleMembers(
                      rows.map(({ id }) => id),
                      event.target.checked,
                    )
                  }
                />
                <span className="md:sr-only">현재 페이지 전체 선택</span>
              </label>
              <span className="hidden md:block">회원</span>
              <span className="hidden md:block">소속</span>
              <span className="hidden md:block">적용 일정</span>
              <span className="hidden md:block">설정 상태</span>
            </div>
            <ul className="space-y-2 md:divide-y md:divide-slate-100 md:space-y-0 md:overflow-hidden md:rounded-xl md:border md:border-slate-200">
              {rows.map((member) => {
                const checked = selection.has(member.id);
                return (
                  <li
                    key={member.id}
                    data-testid="settle-member"
                    className="min-w-0"
                  >
                    <label
                      className={
                        grid +
                        " grid cursor-pointer grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-2 gap-y-1 rounded-xl border p-3 text-sm md:rounded-none md:border-0 " +
                        (checked
                          ? "border-blue-300 bg-blue-50"
                          : "border-slate-200 bg-white hover:bg-slate-50")
                      }
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={member.name + " 선택"}
                        disabled={
                          busy ||
                          !data.tableReady ||
                          (!checked &&
                            selection.size >= MAX_SETTLE_RULE_SELECTION)
                        }
                        className={checkbox + " mt-0.5 md:mt-0"}
                        onChange={(event) =>
                          toggleMembers([member.id], event.target.checked)
                        }
                      />
                      <span className="min-w-0">
                        <span className="block break-words font-bold text-slate-950">
                          {member.name}
                        </span>
                        {member.sub && (
                          <span className="block break-words text-xs text-slate-600">
                            {member.sub}
                          </span>
                        )}
                        {!member.active && (
                          <span className="text-xs font-semibold text-amber-800">
                            비활성·승인 대기
                          </span>
                        )}
                      </span>
                      <span className="col-start-2 break-words text-xs text-slate-600 md:col-start-auto">
                        {member.group || (
                          <span className="hidden md:inline">—</span>
                        )}
                      </span>
                      <span className="col-start-2 mt-1 font-semibold text-slate-800 md:col-start-auto md:mt-0">
                        {ruleLabel(member.rule ?? defaultRule)}
                      </span>
                      <span
                        className={
                          "col-start-2 w-fit rounded-md px-2 py-1 text-xs font-semibold md:col-start-auto " +
                          (member.rule
                            ? "bg-blue-100 text-blue-800"
                            : "bg-slate-100 text-slate-600")
                        }
                      >
                        {member.rule ? "개별 일정" : "기본 일정"}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            {pageCount > 1 && (
              <nav
                aria-label="회원 목록 페이지"
                className="mt-3 flex items-center justify-center gap-3"
              >
                <button
                  type="button"
                  aria-label="이전 페이지"
                  disabled={page <= 1}
                  className={secondary}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft size={17} aria-hidden />
                </button>
                <span
                  className="text-sm tabular-nums text-slate-700"
                  aria-live="polite"
                >
                  {page} / {pageCount}
                </span>
                <button
                  type="button"
                  aria-label="다음 페이지"
                  disabled={page >= pageCount}
                  className={secondary}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight size={17} aria-hidden />
                </button>
              </nav>
            )}
          </>
        ) : (
          <p className="py-8 text-center text-sm text-slate-600">
            {query.trim() ? "검색 결과가 없어요." : "등록된 회원이 없어요."}
          </p>
        )}
      </section>

      {(notice || saveError) && (
        <div
          className={
            "sticky bottom-3 z-10 rounded-lg border p-3 text-sm font-semibold shadow-sm " +
            (saveError
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-900")
          }
          role={saveError ? "alert" : "status"}
        >
          {saveError || notice}
        </div>
      )}
    </div>
  );
}
