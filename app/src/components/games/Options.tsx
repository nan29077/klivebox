"use client";
import { useState } from "react";
import { roomFetch } from "@/lib/live/roomClient";
import { usesItems, usesParticipants } from "@/lib/gameTypes";
import { modes, hands, newGames } from "@/lib/gameStudio";
import "./studio.css";
type Config = Record<string, any>;
export function Options({
  type,
  config: c,
  onConfig,
}: {
  type: string;
  config: Config;
  onConfig: (v: Config) => void;
}) {
  const [products, setProducts] = useState<any[]>([]);
  const [hint, message] = useState("");
  if (usesItems(type))
    return (
      <label className="kbg-hub kbg-options">
        당첨 경품
        <input
          value={c.prize || ""}
          maxLength={70}
          placeholder="예) 한정 선물 세트"
          onChange={(e) => onConfig({ ...c, prize: e.target.value })}
        />
        <small>추첨 결과를 저장한 뒤 회원 확인을 거쳐 지급합니다. 꽝은 지급하지 않아요.</small>
      </label>
    );
  if (!usesParticipants(type)) return null;
  const set = (v: Config) => onConfig({ ...c, ...v });
  const goods = c.goods || [];
  const field = (i: number, v: Config) =>
    set({ goods: goods.map((g: Config, k: number) => (k === i ? { ...g, ...v } : g)) });
  return (
    <div className="kbg-hub kbg-options">
      <b>참여 방식</b>
      <div className="kbg-row">
        {Object.entries(modes).map(([k, v]) => (
          <button
            type="button"
            key={k}
            aria-pressed={(c.modeJoin || "both") === k}
            onClick={() => set({ modeJoin: k })}
          >
            {v}
          </button>
        ))}
      </div>
      <small>
        {c.modeJoin === "qr"
          ? "방송에 참여 QR코드만 표시해요."
          : c.modeJoin === "click"
            ? "K 라이브 박스 시청 화면에서 바로 참여해요."
            : "방송 QR코드와 K 라이브 박스 참여 버튼을 함께 사용해요."}
      </small>
      {!["VOTE", "BOX_OPEN"].includes(type) && (
        <label>
          당첨 경품
          <input
            maxLength={70}
            value={c.prize || ""}
            placeholder="예) 블루밍 세럼 1개 · 선택 사항"
            onChange={(e) => set({ prize: e.target.value })}
          />
        </label>
      )}
      {(newGames.includes(type) || type === "QUIZ") && (
        <label>
          당첨 인원 {type === "QUIZ" && "· 0은 정답자 전원"}
          <input
            type="number"
            min={type === "QUIZ" ? 0 : 1}
            max={1000}
            value={c.winnerCount ?? 0}
            onChange={(e) => set({ winnerCount: Number(e.target.value) })}
          />
        </label>
      )}
      {type === "RPS" && (
        <label>
          첫 판에 셀러가 낼 손
          <select value={c.hand} onChange={(e) => set({ hand: Number(e.target.value) })}>
            {hands.map((v, i) => (
              <option key={i} value={i}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      {type === "BAG" && (
        <>
          <label>
            가상 쇼핑 예산 (원)
            <input
              type="number"
              min={1}
              value={c.budget}
              onChange={(e) => set({ budget: Number(e.target.value) })}
            />
          </label>
          {goods.map((g: Config, i: number) => (
            <div key={i} className="kbg-row">
              <input
                aria-label="상품명"
                value={g.name}
                maxLength={40}
                onChange={(e) => field(i, { name: e.target.value })}
              />
              <input
                aria-label="금액"
                type="number"
                value={g.price}
                min={1}
                onChange={(e) => field(i, { price: Number(e.target.value) })}
              />
              <button
                type="button"
                onClick={() => set({ goods: goods.filter((_: any, k: number) => k !== i) })}
              >
                삭제
              </button>
            </div>
          ))}
          <div className="kbg-row">
            <button
              type="button"
              disabled={goods.length >= 16}
              onClick={() => set({ goods: [...goods, { name: "", price: 10000 }] })}
            >
              상품 추가
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await roomFetch("/api/seller/available-products?type=live");
                  const d = await res.json();
                  setProducts(d.products || []);
                  message(d.products?.length ? "" : "상품이 없어요.");
                } catch {
                  message("상품 조회 실패");
                }
              }}
            >
              판매 상품 불러오기
            </button>
          </div>
          {hint}
          {products.length > 0 && (
            <select
              value=""
              disabled={goods.length >= 16}
              onChange={(e) => {
                const p = products.find((v) => v.id === e.target.value);
                if (p) set({ goods: [...goods, { id: p.id, name: p.name, price: p.basePrice }] });
              }}
            >
              <option value="">선택해 추가해 주세요</option>
              {products.map((v) => (
                <option disabled={goods.some((g: any) => g.id === v.id)} key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
        </>
      )}
    </div>
  );
}
