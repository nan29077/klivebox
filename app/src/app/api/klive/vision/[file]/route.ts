import { readFile } from "node:fs/promises";
import { join } from "node:path";

// 사진과 얼굴 좌표를 받지 않는다. 설치된 패키지에서 브라우저 실행 파일 네 개만 제공한다.
export async function GET(
  _request: Request,
  { params }: { params: { file: string } },
) {
  const { file } = params;
  if (!/^vision_wasm(?:_nosimd)?_internal\.(?:wasm|js)$/.test(file))
    return new Response(null, { status: 404 });
  const path = join(
    process.cwd(),
    "node_modules",
    "@mediapipe",
    "tasks-vision",
    "wasm",
    file,
  );
  const body = await readFile(path).catch(() => null);
  if (!body) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": file.endsWith(".wasm")
        ? "application/wasm"
        : "text/javascript",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
