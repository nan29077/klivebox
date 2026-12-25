import { NextRequest, NextResponse } from "next/server";
import { assistantSettings, hearAllowed, requireAssistantSeller } from "@/lib/live/assistantServer";
import { transcribeVoice, understandVoice } from "@/lib/live/voiceAi";
import { VOICE_FIELDS, findWake, isVoiceConfirmation, resolveAnswer, ruleParse } from "@/lib/live/voiceCommand";
import { isNoise, withoutRegistrationCue } from "@/lib/live/voiceOptions";
import { issueVoiceApproval } from "@/lib/live/voiceApproval";

export const dynamic = "force-dynamic";

/**
 * AI 비서 듣기(2026-12-24) — POST multipart { audio(WAV), mode: "wake"|"button", awake: "1"|"0", asking?(지금 묻는 항목), draft? }
 *  1) 소리를 글로 바꾼다(녹음은 저장하지 않는다)
 *  2) 부르는 말 모드: 글에 부르는 말이 없고, 방금 부른 상태(awake)도 아니면 버린다
 *  3) 글을 명령으로 바꿔 돌려준다. 상품을 만들거나 고치는 일은 화면이 확인을 받은 뒤 따로 요청한다.
 */
const MAX_BYTES = 1_500_000; // 16kHz 모노 WAV 약 45초
const MIN_BYTES = 6_000; // 0.2초 미만은 말이 아니다

export async function POST(req: NextRequest) {
  try {
    const { seller, error } = await requireAssistantSeller();
    if (error) return error;
    if (!hearAllowed(seller.id)) return NextResponse.json({ error: "잠시 쉬었다가 다시 말해 주세요." }, { status: 429 });

    const form = await req.formData().catch(() => null);
    const audio = form?.get("audio");
    if (!(audio instanceof Blob)) return NextResponse.json({ error: "소리가 전달되지 않았어요." }, { status: 400 });
    if (audio.size > MAX_BYTES) return NextResponse.json({ error: "말이 너무 길어요. 조금 짧게 나눠 말해 주세요." }, { status: 400 });
    if (audio.size < MIN_BYTES) return NextResponse.json({ heard: false });
    const mode = form?.get("mode") === "wake" ? "wake" : "button";
    const asking = form?.get("asking");
    const field = VOICE_FIELDS.find(f => f === asking);
    const awake = form?.get("awake") === "1" || !!field || asking === "options";

    const {cfg, wakeWord} = await assistantSettings(seller.id);
    if (!cfg.apiKey) {
      return NextResponse.json({ error: "음성 인식에 쓸 AI 키가 아직 등록되지 않았어요. K 라이브 박스 고객센터로 문의해 주세요." }, { status: 503 });
    }
    const heard = await transcribeVoice(cfg.apiKey, new Uint8Array(await audio.arrayBuffer()), req.signal);
    if (!heard.ok) {
      console.error("[assistant/hear] 음성 인식 실패", heard.error);
      return NextResponse.json({ error: "지금은 말을 알아듣지 못했어요. 잠시 뒤 다시 말해 주세요." }, { status: 502 });
    }
    let text = heard.text;
    if (form?.get("testWake") === "1") {
      return NextResponse.json({ text, woke: findWake(text, wakeWord).found && !isNoise(text) });
    }
    const previous = form?.get("completionName");
    if ((field === "name" || previous) && text) {
      text = withoutRegistrationCue(text, typeof previous === "string" ? previous.slice(0, 190) : "");
      if (!text || /^(?:등록|완료)[.!,\s]*$/.test(text)) return NextResponse.json({ heard: false, cue: true });
    }
    if (!text || isNoise(text)) return NextResponse.json({ heard: false, ...(awake && {text}) });

    let woke = false;
    // 버튼을 누르고도 습관처럼 부르는 말을 붙일 수 있다 — 상품명에 섞이지 않게 떼어 낸다.
    const wake = findWake(text, wakeWord);
    if (wake.found) { woke = true; text = wake.rest; }
    else if (mode === "wake" && !awake) return NextResponse.json({ heard: false });
    if (text && isNoise(text)) return NextResponse.json({ heard: false, ...(awake && {text}) });
    if (!text || (woke && /^(?:상품\s*)?등록(?:하기|할게|해\s*줘)?[.!]*$/.test(text))) return NextResponse.json({ heard: true, woke, text: "", command: { kind: "unknown" } });

    // 상품명·가격·재고·배송비를 하나씩 묻는 중이면 그 질문의 대답으로 먼저 읽는다(빠르고 AI 비용이 들지 않는다).
    if (asking === "options") return NextResponse.json({ heard: true, woke, text, command: ruleParse(text), by: "rule" });
    const answer = field ? resolveAnswer(field, text, ruleParse(text)) : form?.has("draft") ? ruleParse(text) : null;
    const { command, by } = answer
      ? { command: answer, by: "rule" as const }
      : await understandVoice(text, { apiKey: cfg.apiKey, model: cfg.model }, req.signal);
    // 화면에 표시한 상품과 확인 답변이 모두 있어야 등록할 수 있다.
    const approval = !field && command.kind === "confirm" && isVoiceConfirmation(text)
      ? issueVoiceApproval(seller.id, form?.get("draft"), Date.now(), wakeWord) : null;
    return NextResponse.json({ heard: true, woke, text, command, by, ...(approval ? { approval } : {}) });
  } catch (e: any) {
    console.error("[assistant/hear]", { message: e?.message });
    return NextResponse.json({ error: "지금은 말을 알아듣지 못했어요. 잠시 뒤 다시 말해 주세요." }, { status: 500 });
  }
}
