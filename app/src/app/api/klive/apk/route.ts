import { NextRequest, NextResponse } from "next/server";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { identify, StudioError } from "@/lib/klive/auth";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const local =
    process.env.NODE_ENV === "development" && !process.env.KLIVE_APK_VERSION;
  const version = local ? "0.1.0" : process.env.KLIVE_APK_VERSION;
  const code = local ? 1 : Number(process.env.KLIVE_APK_CODE);
  const path = local
    ? join(process.cwd(), "../android/build/outputs/apk/debug/K-LIVE-debug.apk")
    : join(process.cwd(), ".klivebox/releases/K-LIVE-" + code + ".apk");
  const file =
    version &&
    /^\d+\.\d+\.\d+$/.test(version) &&
    Number.isSafeInteger(code) &&
    code > 0
      ? await stat(path).catch(() => null)
      : null;
  const ready = !!file?.isFile() && file.size > 0;
  if (req.nextUrl.searchParams.has("version"))
    return NextResponse.json(
      { ready, version, code, local, size: file?.size },
      { headers: { "Cache-Control": "no-store" } },
    );
  try {
    await identify(req);
  } catch (e) {
    return NextResponse.json(
      { error: "셀러 로그인 후 다운로드해 주세요." },
      { status: e instanceof StudioError ? e.status : 503 },
    );
  }
  if (!ready || !file)
    return NextResponse.json(
      { error: "공식 APK 배포를 준비하고 있습니다." },
      { status: 404 },
    );
  return new Response(
    Readable.toWeb(createReadStream(path)) as ReadableStream,
    {
      headers: {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition":
          'attachment; filename="K-LIVE-' +
          version +
          (local ? "-test" : "") +
          '.apk"',
        "X-Content-Type-Options": "nosniff",
        "Content-Length": String(file.size),
        "Cache-Control": "private, no-store",
      },
    },
  );
}
