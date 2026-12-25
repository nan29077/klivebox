"use client";
import { studioEventsPath } from "@/lib/live/roomClient";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  Copy,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Undo2,
  Redo2,
  Trash2,
  Play,
  Star,
  ArrowDown,
  ArrowUp,
  Maximize2,
  Minimize2,
  Pause,
  RotateCcw,
} from "lucide-react";
import {
  blankScene,
  emptyLibrary,
  type Scene,
  type Layer,
  type Library,
  type StudioShow,
  type Revision,
} from "@/lib/klive/model";
import { groups, templates } from "@/lib/klive/templates";
import { requestStudio } from "./Connect";
import { Host, Swatch } from "./Host";
import { PausedAt } from "./preview";
import { particleSource } from "@/lib/klive/art";
import { Artwork, useTimer } from "./Stage";
import { prepareMedia } from "./media";
import { selectSource } from "@/lib/klive/playback";
import { Inspector } from "./Inspector";
import c from "./Editor.module.css";

const uid = () => crypto.randomUUID();
export default function StudioEditor({ shows }: { shows: StudioShow[] }) {
  const options = shows.filter((s) => s.platform === "IVS");
  const [id, select] = useState(options[0]?.id ?? "draft");
  return (
    <div className={c.editor}>
      <div className={c.bar}>
        <img
          className={c.logo}
          src="/klivebox/logo-light.svg"
          alt="K-livebox"
        />
        <strong>방송 꾸미기</strong>
        <select
          value={id}
          aria-label="편집할 방송"
          onChange={(e) => select(e.target.value)}
        >
          {options.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
          <option value="draft">연습 화면 · 송출 안 함</option>
        </select>
        {id === "draft" && (
          <span>연습한 디자인을 저장한 뒤 본인 방송에서 불러오세요.</span>
        )}
      </div>
      <Workspace key={id} id={id} />
    </div>
  );
}
function Workspace({ id }: { id: string }) {
  const [scene, set] = useState(blankScene),
    [lib, setLib] = useState<Library>(emptyLibrary);
  const [selected, select] = useState<string[]>([]),
    [cat, category] = useState<string>("연출");
  const [safe, toggle] = useState(false),
    [instant, auto] = useState(false),
    [seed, setSeed] = useState(Date.now),
    [notice, say] = useState("");
  const [ready, load] = useState(false),
    [dirty, edit] = useState(false),
    [busy, working] = useState(false),
    [conflict, block] = useState(false);
  const [status, state] = useState("기기 연결 대기"),
    [preview, view] = useState(false),
    [name, title] = useState("");
  const [panel, showPanel] = useState("추가");
  const [multi, toggleMulti] = useState(false);
  const [paused, pause] = useState(0);
  const [large, enlarge] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const time = useTimer(seed, paused);
  const replay = (start: number) => {
    pause(0);
    setSeed(start);
  };
  function playPause() {
    if (paused) replay(seed + Date.now() - paused);
    else pause(Date.now());
  }
  const watching = preview || large;
  const past = useRef<Scene[]>([]),
    future = useRef<Scene[]>([]),
    copy = useRef<Layer[]>([]);
  const active = useRef(false),
    latest = useRef(scene),
    rev = useRef(-1),
    lr = useRef(-1),
    remote = useRef<Scene>(scene),
    modified = useRef(false);
  const seq = useRef(0);
  const refresh = useCallback(
    async (force = false) => {
      const ticket = ++seq.current;
      try {
        const d = await requestStudio(
          undefined,
          "?liveId=" + encodeURIComponent(id),
        );
        if (ticket !== seq.current) return;
        if (lr.current < d.library.revision) {
          lr.current = d.library.revision;
          setLib(d.library.data);
        }
        if ((force || rev.current < d.scene.revision) && !active.current) {
          if (!force && modified.current) {
            block(true);
            auto(false);
            say(
              "다른 기기가 설정을 변경했습니다. 내 작업은 보관함에 저장한 후 최신본을 받으세요.",
            );
          } else {
            remote.current = d.scene.data;
            rev.current = d.scene.revision;
            set(d.scene.data);
            latest.current = d.scene.data;
            edit(false);
            modified.current = false;
            block(false);
            past.current = [];
            future.current = [];
            if (force) say("최신 설정을 불러왔습니다.");
          }
        }
        state(
          d.lease?.id === id
            ? d.lease.applied === d.scene.revision
              ? "휴대폰 적용 완료"
              : "휴대폰 적용 대기"
            : "기기 연결 대기",
        );
        load(true);
      } catch (e) {
        say((e as Error).message);
      }
    },
    [id],
  );
  useEffect(() => {
    const es = new EventSource(studioEventsPath(id));
    es.onmessage = () => void refresh();
    es.onerror = () => state("연결 복구 중");
    void refresh();
    return () => es.close();
  }, [id, refresh]);
  const save = useCallback(async () => {
    if (active.current || !ready || conflict) return;
    const snapshot = latest.current;
    active.current = true;
    working(true);
    try {
      const res = await requestStudio({
        action: "scene",
        liveId: id,
        data: snapshot,
        revision: rev.current,
      });
      rev.current = res.revision;
      remote.current = res.data;
      if (snapshot === latest.current) {
        modified.current = false;
        edit(false);
      }
      say(
        id === "draft"
          ? "연습 화면을 저장했습니다."
          : "방송 설정을 전송했습니다.",
      );
    } catch (e) {
      say((e as Error).message);
      auto(false);
      if ((e as { status?: number }).status === 409) block(true);
    } finally {
      active.current = false;
      working(false);
      void refresh();
    }
  }, [id, ready, conflict, refresh]);
  useEffect(() => {
    if (!dirty || !instant || busy || conflict) return;
    const t = setTimeout(save, 450);
    return () => clearTimeout(t);
  }, [scene, dirty, instant, busy, conflict, save]);
  async function library(next: Library) {
    try {
      const res: Revision<Library> = await requestStudio({
        action: "library",
        data: next,
        revision: lr.current,
      });
      lr.current = res.revision;
      setLib(res.data);
      say("내 보관함을 저장했습니다.");
    } catch (e) {
      say((e as Error).message);
      void refresh();
    }
  }
  const current = scene.layers.find((x) => x.id === selected[0]);
  const replace = (next: Scene, hist = true) => {
    if (hist) {
      past.current = [...past.current.slice(-39), latest.current];
      future.current = [];
    }
    latest.current = next;
    set(next);
    modified.current = true;
    edit(true);
    if (!conflict) say("");
  };
  function change(v: Partial<Scene>) {
    replace({ ...latest.current, ...v });
  }
  function update(fn: (l: Layer) => Layer) {
    change({
      layers: scene.layers.map((l) => (selected.includes(l.id) ? fn(l) : l)),
    });
  }
  const patch = (p: Partial<Layer>) =>
    update((l) => (l.locked ? l : { ...l, ...p }));
  function insert(layers: Layer[], reset = false) {
    const old = reset ? [] : latest.current.layers;
    if (old.length + layers.length > 40) {
      say("요소는 최대 40개입니다.");
      return;
    }
    const group = uid();
    const items = layers.map((l) => ({
      ...l,
      id: uid(),
      group: l.group ? group : "",
      start: 0,
    }));
    change({ layers: [...old, ...items] });
    select(items.slice(0, 1).map((l) => l.id));
    view(false);
    showPanel("편집");
    replay(Date.now());
  }
  function history(back: boolean) {
    const to = back ? past : future,
      from = back ? future : past;
    const s = to.current.pop();
    if (s) {
      from.current.push(latest.current);
      replace(s, false);
    }
  }
  function move(direction: number) {
    if (!current || current.locked) return;
    const arr = scene.layers.slice(),
      index = arr.indexOf(current);
    arr.splice(index, 1);
    arr.splice(Math.max(0, index + direction), 0, current);
    change({ layers: arr });
  }
  const mark = (l: Layer, multi: boolean) => {
    const ids = l.group
      ? scene.layers.filter((a) => a.group === l.group).map((a) => a.id)
      : [l.id];
    select(
      multi
        ? selected.includes(l.id)
          ? selected.filter((id) => !ids.includes(id))
          : [...selected, ...ids]
        : ids,
    );
  };
  const drag = useRef<
    | {
        x: number;
        y: number;
        scene: Scene;
        resize: boolean;
        l: Layer;
        ids: string[];
        width: number;
        height: number;
      }
    | undefined
  >(undefined);
  const [snap, guides] = useState({ x: false, y: false });
  function start(e: PointerEvent<HTMLDivElement>, l: Layer) {
    if (watching) return;
    if (
      e.shiftKey ||
      (multi && window.matchMedia("(max-width: 660px)").matches)
    ) {
      mark(l, true);
      return;
    }
    const ids = selected.includes(l.id)
      ? selected
      : l.group
        ? scene.layers.filter((a) => a.group === l.group).map((a) => a.id)
        : [l.id];
    select(ids);
    if (e.pointerType === "touch") showPanel("편집");
    if (l.locked) return;
    const rect = e.currentTarget.parentElement!.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      resize: (e.target as HTMLElement).hasAttribute("data-resize"),
      scene,
      l,
      ids,
      width: rect.width,
      height: rect.height,
    };
  }
  function track(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    let x = ((e.clientX - d.x) * 100) / d.width,
      y = ((e.clientY - d.y) * 100) / d.height;
    const align = (a: number, len: number) =>
      [50, len / 2, 100 - len / 2].find((v) => Math.abs(v - a) < 1.1);
    const sx = align(d.l.x + x, d.l.w),
      sy = align(d.l.y + y, d.l.h);
    if (sx != null) x = sx - d.l.x;
    if (sy != null) y = sy - d.l.y;
    guides({ x: sx === 50, y: sy === 50 });
    const clamp = (n: number) => Math.min(180, Math.max(2, n));
    replace(
      {
        ...d.scene,
        layers: d.scene.layers.map((l) => {
          if (l.locked || !d.ids.includes(l.id)) return l;
          if (d.resize) {
            const w = clamp(l.w + x * 2);
            return {
              ...l,
              w,
              h: clamp(l.ratio ? (l.h * w) / l.w : l.h + y * 2),
            };
          }
          return {
            ...l,
            x: Math.min(120, Math.max(-20, l.x + x)),
            y: Math.min(120, Math.max(-20, l.y + y)),
          };
        }),
      },
      latest.current === d.scene,
    );
  }
  const [uploading, setUploading] = useState(false);
  async function upload(file: File) {
    if (uploading || !current || current.locked) return;
    setUploading(true);
    say("이미지를 확인하고 있어요.");
    try {
      const { src, clip } = await prepareMedia(file);
      const images = [src, ...lib.images].slice(0, 80);
      const clips = [...(clip ? [clip] : []), ...lib.clips].filter((c) =>
        images.includes(c.src),
      );
      change({
        layers: latest.current.layers.map((l) =>
          l.id === current.id && !l.locked
            ? { ...l, ...selectSource(l, src, clips), still: 1 }
            : l,
        ),
      });
      await library({ ...lib, images, clips });
    } catch (e) {
      say((e as Error).message);
    } finally {
      setUploading(false);
    }
  }
  const clip = () => {
    copy.current = scene.layers.filter((l) => selected.includes(l.id));
    say("선택한 요소를 복사했습니다.");
  };
  const paste = () =>
    insert(
      copy.current.map((l) => ({
        ...l,
        x: Math.min(100, l.x + 3),
        y: Math.min(100, l.y + 3),
      })),
    );
  const remove = () =>
    change({
      layers: scene.layers.filter((l) => l.locked || !selected.includes(l.id)),
    });
  const monitor = (
    <PausedAt.Provider value={paused}>
      <div
        className={c.monitor}
        onPointerMove={track}
        onLostPointerCapture={() => {
          drag.current = undefined;
          guides({ x: false, y: false });
        }}
      >
        <Host look={scene} />
        {scene.layers.map((l) =>
          l.hidden ? null : (
            <div
              key={l.id}
              onPointerDown={(e) => start(e, l)}
              className={c.handle}
              aria-selected={!watching && selected.includes(l.id)}
              style={{
                width: l.w + "%",
                height: l.h + "%",
                left: l.x + "%",
                top: l.y + "%",
                transform: "translate(-50%,-50%) rotate(" + l.angle + "deg)",
                pointerEvents:
                  l.locked ||
                  watching ||
                  (l.kind === "effect" && !l.src && !selected.includes(l.id))
                    ? "none"
                    : "auto",
              }}
            >
              <Artwork l={l} elapsed={time} preview={preview} epoch={seed} />
              {!watching && selected.includes(l.id) && (
                <span data-resize className={c.resize} />
              )}
            </div>
          ),
        )}
        {safe && !watching && <div className={c.safe}>안전 영역</div>}
        {snap.x && (
          <div className="absolute inset-y-0 left-1/2 w-px bg-cyan-300 pointer-events-none" />
        )}
        {snap.y && (
          <div className="absolute inset-x-0 top-1/2 h-px bg-cyan-300 pointer-events-none" />
        )}
      </div>
    </PausedAt.Provider>
  );
  const playback = (
    <>
      <button onClick={playPause}>
        {paused ? <Play size={14} /> : <Pause size={14} />}
        {paused ? "재생" : "정지"}
      </button>
      <button
        title="처음부터 재생"
        aria-label="처음부터 재생"
        onClick={() => replay(Date.now())}
      >
        <RotateCcw size={14} />
      </button>
    </>
  );
  return (
    <section
      data-panel={panel}
      onKeyDown={(e) => {
        if (
          ["INPUT", "SELECT", "TEXTAREA"].includes(
            (e.target as HTMLElement).tagName,
          )
        )
          return;
        if (e.ctrlKey || e.metaKey) {
          const func = (
            {
              c: clip,
              v: paste,
              z: () => history(!e.shiftKey),
              y: () => history(false),
            } as Record<string, () => void>
          )[e.key.toLowerCase()];
          if (func) {
            e.preventDefault();
            func();
          }
        } else if (e.key === "Delete") remove();
      }}
      tabIndex={0}
    >
      <div className={c.state} role="status">
        {!ready
          ? notice || "내 설정을 불러오는 중입니다."
          : (id === "draft" ? "연습 모드" : status) +
            (dirty ? " · 미적용 변경" : "") +
            "  " +
            notice}{" "}
        {conflict && <button onClick={() => refresh(true)}>최신본 받기</button>}
      </div>
      <div className={c.bar}>
        <button disabled={!past.current.length} onClick={() => history(true)}>
          <Undo2 size={14} />
          취소
        </button>
        <button
          disabled={!future.current.length}
          onClick={() => history(false)}
        >
          <Redo2 size={14} />
          다시
        </button>
        <button onClick={() => replace(remote.current)}>
          <RotateCcw size={14} />
          적용본 복원
        </button>
        <button
          className={c.danger}
          onClick={() => {
            replay(Date.now());
            replace(blankScene());
            select([]);
          }}
        >
          전체 해제
        </button>
        <label>
          <input
            type="checkbox"
            checked={instant}
            onChange={(e) => auto(e.target.checked)}
          />
          즉시 적용
        </label>
        <button
          disabled={busy || !ready || conflict}
          className={c.primary}
          onClick={save}
        >
          <Play size={13} />
          {busy ? "전송 중" : id === "draft" ? "연습 화면 저장" : "방송에 적용"}
        </button>
      </div>
      <div className={c.grid}>
        <div className={c.side}>
          <h3>요소 추가</h3>
          <div className={c.row}>
            {[
              "연출",
              ...groups.filter((g) => g !== "연출"),
              "즐겨찾기",
              "보관함",
            ].map((a) => (
              <button
                key={a}
                aria-pressed={cat === a}
                onClick={() => category(a)}
              >
                {a === "연출"
                  ? "장면"
                  : a === "방송 효과"
                    ? "화면 효과"
                    : a === "텍스트"
                      ? "자막"
                      : a === "프레임"
                        ? "이미지 프레임"
                        : a}
              </button>
            ))}
          </div>
          {cat === "보관함" ? (
            <>
              <h4>내 디자인</h4>
              <input
                value={name}
                placeholder="새 디자인 이름"
                maxLength={48}
                onChange={(e) => title(e.target.value)}
              />
              <button
                className={c.primary}
                disabled={!ready || !name.trim() || lib.saved.length >= 30}
                onClick={() =>
                  library({
                    ...lib,
                    saved: [...lib.saved, { name: name.trim(), scene }],
                  })
                }
              >
                현재 디자인 저장
              </button>
              {lib.saved.map((s, i) => (
                <div className={c.row} key={i}>
                  <button
                    onClick={() => {
                      replace(s.scene);
                      select([]);
                      replay(Date.now());
                    }}
                  >
                    <Swatch layers={s.scene.layers} scene={s.scene} />
                    {s.name}
                  </button>
                  <button
                    onClick={() =>
                      library({
                        ...lib,
                        saved: lib.saved.filter((_, k) => k !== i),
                      })
                    }
                  >
                    삭제
                  </button>
                </div>
              ))}
            </>
          ) : (
            <div className={c.pick}>
              {cat === "즐겨찾기" && !lib.favorites.length && (
                <p>별을 누르면 여기에 표시됩니다.</p>
              )}
              {templates.map((d, i) => {
                const key = d.group + "-" + d.name,
                  fav = lib.favorites.includes(key);
                if (cat === "즐겨찾기" ? !fav : d.group !== cat) return null;
                return (
                  <div key={i} className={c.tile}>
                    <button
                      className={c.sample}
                      onClick={() => insert(d.layers, d.group === "연출")}
                    >
                      <div>
                        {d.layers.some((l) => l.src || particleSource(l)) ? (
                          <Swatch layers={d.layers} />
                        ) : d.layers[0].kind === "image" ? (
                          <div
                            className={c.frame}
                            style={{
                              borderColor: d.layers[0].line,
                              borderRadius: d.layers[0].radius / 7,
                              aspectRatio:
                                (d.layers[0].w * 9) / (d.layers[0].h * 16),
                              rotate: d.layers[0].angle + "deg",
                            }}
                          >
                            <Host look={{}} />
                          </div>
                        ) : (
                          <Artwork l={d.layers[0]} small />
                        )}
                      </div>
                      {d.name}
                    </button>
                    <button
                      className={c.fav}
                      aria-label={d.name + " 즐겨찾기"}
                      aria-pressed={fav}
                      onClick={() =>
                        library({
                          ...lib,
                          favorites: fav
                            ? lib.favorites.filter((a) => a !== key)
                            : [...lib.favorites, key],
                        })
                      }
                    >
                      <Star size={12} fill={fav ? "#feb92a" : "none"} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className={c.stage}>
          <div className={c.tools}>
            <button aria-pressed={safe} onClick={() => toggle(!safe)}>
              안전 영역
            </button>
            <button
              onClick={() => {
                view(!preview);
                replay(Date.now());
              }}
            >
              {preview ? "편집으로" : "미리보기"}
            </button>
            {playback}
            <button
              onClick={() => {
                enlarge(true);
                dialog.current?.showModal();
              }}
            >
              <Maximize2 size={13} />
              크게
            </button>
          </div>
          {!large && monitor}
          <dialog
            ref={dialog}
            className={c.large}
            aria-label="방송 크게 보기"
            onClose={() => enlarge(false)}
          >
            {large && monitor}
            <div className={c.tools}>
              {playback}
              <button onClick={() => dialog.current?.close()}>
                <Minimize2 size={14} />
                작게
              </button>
            </div>
          </dialog>
          <small>예시 사진 · 송출되지 않습니다</small>
          <div className={c.tools}>
            <button disabled={!current} onClick={clip}>
              <Copy size={14} />
              복사
            </button>
            <button onClick={paste}>붙여넣기</button>
            <button
              disabled={!current}
              onClick={() => {
                clip();
                paste();
              }}
            >
              복제
            </button>
            <button onClick={remove}>
              <Trash2 size={14} />
              삭제
            </button>
          </div>
        </div>
        <div className={c.mobileNav} role="group" aria-label="모바일 편집 메뉴">
          {["추가", "편집", "레이어"].map((t) => (
            <button
              key={t}
              aria-pressed={panel === t}
              onClick={() => showPanel(t)}
            >
              {t}
            </button>
          ))}
        </div>
        <Inspector
          key={current?.id}
          layer={current}
          lib={lib}
          scene={scene}
          change={change}
          patch={patch}
          uploading={uploading}
          upload={upload}
        />
      </div>
      <div className={c.bottom}>
        <h3>레이어 · 앞쪽부터</h3>
        <button onClick={() => move(1)} disabled={!current}>
          <ArrowUp size={14} />앞
        </button>
        <button onClick={() => move(-1)} disabled={!current}>
          <ArrowDown size={14} />뒤
        </button>
        <button
          disabled={!current}
          onClick={() => update((l) => ({ ...l, locked: !current?.locked }))}
        >
          {current?.locked ? <Unlock size={14} /> : <Lock size={14} />}잠금
        </button>
        <button
          disabled={!current}
          onClick={() => update((l) => ({ ...l, hidden: !current?.hidden }))}
        >
          {current?.hidden ? <EyeOff size={14} /> : <Eye size={14} />}숨김
        </button>
        <button
          disabled={!current || selected.length < 2}
          onClick={() => patch({ group: current?.group ? "" : uid() })}
        >
          {current?.group ? "그룹 해제" : "그룹화"}
        </button>
        <small>Shift + 클릭으로 여러 개 선택</small>
        <button
          className={c.multi}
          aria-pressed={multi}
          onClick={() => toggleMulti(!multi)}
        >
          여러 개 선택
        </button>
        <div className={c.row} style={{ width: "100%" }}>
          {[...scene.layers].reverse().map((l) => (
            <button
              style={{ flex: "0 1 auto" }}
              key={l.id}
              aria-pressed={selected.includes(l.id)}
              onClick={(e) =>
                mark(
                  l,
                  e.shiftKey ||
                    (multi && window.matchMedia("(max-width: 660px)").matches),
                )
              }
            >
              {l.locked && <Lock size={12} />}
              {l.hidden && <EyeOff size={12} />}
              {(l.src || particleSource(l)) && (
                <img
                  className={c.mini}
                  alt=""
                  src={l.src || particleSource(l)}
                />
              )}
              {particleSource(l)
                ? templates.find(
                    (t) => particleSource(t.layers[0]) === particleSource(l),
                  )?.name
                : l.text.slice(0, 12) || l.label || "이미지·도형"}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
