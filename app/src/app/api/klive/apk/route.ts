import { NextRequest, NextResponse } from "next/server";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { checkSeller, identify, StudioError } from "@/lib/klive/auth";
import { apkNoticePage, isPageRequest, signApkLink, verifyApkLink } from "@/lib/klive/apkLink";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const local =
    process.env.NODE_ENV === "development" && !process.env.KLIVE_APK_VERSION;
  const debugDir = join(process.cwd(), "../android/build/outputs/apk/debug");
  const debug = local ? await readFile(join(debugDir, "output-metadata.json"), "utf8")
    .then(raw => JSON.parse(raw).elements.find((entry: { outputFile: string }) => entry.outputFile === "K-LIVE-debug.apk"))
    .catch(() => null) : null;
  const version: string | undefined = local ? debug?.versionName : process.env.KLIVE_APK_VERSION;
  const code = Number(local ? debug?.versionCode : process.env.KLIVE_APK_CODE);
  const path = local ? join(debugDir, "K-LIVE-debug.apk") : join(process.cwd(), ".klivebox/releases/K-LIVE-" + code + ".apk");
  const file =
    version &&
    /^\d+\.\d+\.\d+$/.test(version) &&
    Number.isSafeInteger(code) &&
    code > 0
      ? await stat(path).catch(() => null)
      : null;
  const ready = !!file?.isFile() && file.size > 0;
  if (req.nextUrl.searchParams.has("version")) {
    const wireless = !local || (await readFile(join(debugDir, "connection.txt"), "utf8").catch(() => "")).trim() === "https";
    // 로그인한 셀러 화면에는 다른 브라우저로 넘어가도 받을 수 있는 30분짜리 서명 링크를 같이 준다
    let href: string | null = null;
    if (ready) {
      const me = await identify(req).catch(() => null);
      const token = me ? signApkLink(me.sellerId) : null;
      if (token) href = "/api/klive/apk?t=" + token;
    }
    return NextResponse.json(
      { ready, version, code, local, wireless, size: file?.size, href },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  // 2026-12-19: 휴대폰 브라우저로 직접 열었을 때 {"error":…} 글자만 보이던 문제 → 안내 화면으로 보여 준다
  const page = isPageRequest(req);
  const signed = verifyApkLink(req.nextUrl.searchParams.get("t"));
  try {
    if (signed) await checkSeller({ id: signed });
    else await identify(req);
  } catch (e) {
    const status = e instanceof StudioError ? e.status : 503;
    if (page)
      return apkNoticePage(
        "셀러 로그인이 필요해요",
        signed || req.nextUrl.searchParams.has("t")
          ? "다운로드 링크가 만료됐거나 이 계정으로는 받을 수 없어요.\n셀러 계정으로 로그인한 뒤 라이브 커머스 화면에서 [APK 다운로드]를 다시 눌러 주세요."
          : "K-LIVE 설치 파일은 승인된 라이브 셀러만 받을 수 있어요.\n카카오톡 등 앱 안에서 열면 다른 브라우저로 넘어가며 로그인이 풀릴 수 있어요. 이 브라우저에서 로그인한 뒤 다시 눌러 주세요.",
        { href: "/auth/login?callbackUrl=" + encodeURIComponent("/seller/live"), label: "로그인하고 다시 받기" },
        status,
      );
    return NextResponse.json(
      { error: "셀러 로그인 후 다운로드해 주세요." },
      { status },
    );
  }
  if (!ready || !file) {
    if (page)
      return apkNoticePage(
        "설치 파일을 준비하고 있어요",
        "K-LIVE 공식 설치 파일(APK)을 준비하고 있어요.\n준비되면 라이브 커머스 화면의 [APK 다운로드]로 받을 수 있어요.",
        { href: "/seller/live", label: "라이브 커머스로 돌아가기" },
        404,
      );
    return NextResponse.json(
      { error: "공식 APK 배포를 준비하고 있습니다." },
      { status: 404 },
    );
  }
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
