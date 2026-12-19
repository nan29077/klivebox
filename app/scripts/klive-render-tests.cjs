// DB에 연결하지 않는 렌더링 테스트. 카메라 입력은 합성 색상 텍스처로 대체한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const puppeteer = require("puppeteer");
const {
  blankScene,
  sceneSchema,
  layerSchema,
  librarySchema,
  beautyKeys,
  beautyPreset,
} = require("../src/lib/klive/model");
const {
  frameAt,
  sourceAt,
  selectSource,
  cycle,
} = require("../src/lib/klive/playback");
const clip = { src: "p", sheet: "s", delays: [100, 200, 300], cols: 2 };
const original = blankScene();
for (const k of beautyKeys.slice(10)) delete original.beauty[k];
delete original.lipColor;
delete original.blushColor;
delete original.beautyStrength;
assert.deepEqual(sceneSchema.parse(original), blankScene());
assert.equal(beautyKeys.length, 17);
for (let i = 0; i <= 10; i++)
  sceneSchema.parse({ ...blankScene(), beauty: beautyPreset(i) });
const prev = librarySchema.parse({ saved: [], images: [], favorites: [] });
assert.deepEqual(prev.clips, []);
const l = layerSchema.parse({
  id: "test",
  kind: "image",
  src: "p",
  clips: [clip],
});
const frames = (options) =>
  [0, 110, 310, 610, 810].map((ms) => frameAt(clip, { ...l, ...options }, ms));
assert.deepEqual(frames({}), [0, 1, 2, 0, 1]);
assert.deepEqual(frames({ playback: "왕복" }), [0, 1, 2, 1, 0]);
assert.deepEqual(frames({ playback: "역방향", loops: 1 }), [2, 2, 1, 0, 0]);
assert.equal(frameAt(clip, { ...l, playback: "정지", still: 90 }, 20), 2);
assert.equal(frameAt(clip, { ...l, playRate: 2 }, 160), 2);
assert.equal(sourceAt({ ...l, slides: ["p", "other"] }, 3).src, "other");
assert.deepEqual(sourceAt({ ...l, slides: ["other"] }, 6), {
  src: "p",
  clip,
  ms: 0,
});
assert.deepEqual(selectSource(l, "other", []).clips, []);
assert.deepEqual(selectSource(l, "other", [], ["p"]).clips, [clip]);
assert.equal(cycle({ ...l, repeat: 1, gap: 2 }, 7), 1);
assert.equal(cycle({ ...l, motion: 10, gap: 2 }, 5), 0);
for (const props of [
  { depth: 18 },
  { shade: "url(test)" },
  { playRate: -2 },
  { still: -1 },
  { clips: [clip, clip] },
  { clips: [{ ...clip, cols: 6 }] },
  { clips: [{ ...clip, delays: Array(91).fill(500) }] },
])
  assert(!layerSchema.safeParse({ ...l, ...props }).success);
console.log("구버전 설정 복원, 애니메이션 시간·순서·경계, 입력 검증 통과");

async function glTest() {
  const file = fs.readFileSync(
    "../android/src/main/java/com/klivebox/klive/Filter.kt",
    "utf8",
  );
  const vertex = file.split('val vertex="""')[1].split('"""')[0];
  const fragment = file
    .split('val fragment="""')[1]
    .split('"""')[0]
    .replace(/#extension .+/, "")
    .replace("samplerExternalOES", "sampler2D");
  const chrome =
    process.env.CHROME_PATH ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe";
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: fs.existsSync(chrome) ? chrome : undefined,
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  });
  try {
    const page = await browser.newPage();
    const result = await page.evaluate(
      (vs, fs) => {
        const canvas = document.createElement("canvas");
        canvas.width = 90;
        canvas.height = 160;
        const g = canvas.getContext("webgl", { preserveDrawingBuffer: true });
        if (!g) throw new Error("WebGL을 열지 못했습니다");
        const program = g.createProgram();
        for (const [type, src] of [
          [g.VERTEX_SHADER, vs],
          [g.FRAGMENT_SHADER, fs],
        ]) {
          const shader = g.createShader(type);
          g.shaderSource(shader, src);
          g.compileShader(shader);
          if (!g.getShaderParameter(shader, g.COMPILE_STATUS))
            throw new Error(g.getShaderInfoLog(shader));
          g.attachShader(program, shader);
        }
        g.linkProgram(program);
        if (!g.getProgramParameter(program, g.LINK_STATUS))
          throw new Error(g.getProgramInfoLog(program));
        g.useProgram(program);
        const pos = g.getAttribLocation(program, "pos");
        g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
        g.bufferData(
          g.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
          g.STATIC_DRAW,
        );
        g.enableVertexAttribArray(pos);
        g.vertexAttribPointer(pos, 2, g.FLOAT, false, 0, 0);
        const u = (name) => g.getUniformLocation(program, name);
        function texture(unit, name, rgba) {
          g.activeTexture(g.TEXTURE0 + unit);
          g.bindTexture(g.TEXTURE_2D, g.createTexture());
          g.texImage2D(
            g.TEXTURE_2D,
            0,
            g.RGBA,
            1,
            1,
            0,
            g.RGBA,
            g.UNSIGNED_BYTE,
            new Uint8Array(rgba),
          );
          g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST);
          g.uniform1i(u(name), unit);
        }
        texture(0, "video", [120, 90, 80, 255]);
        texture(1, "graphic", [0, 0, 0, 0]);
        g.uniformMatrix4fv(
          u("matrix"),
          false,
          [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        );
        g.uniform4f(u("adjust"), 0, 0, 1, 1);
        g.uniform4f(u("axis"), 0.8, 0.6, 1, 1);
        g.uniform4f(u("eyes"), -0.2, 0.2, -0.1, 0);
        g.uniform4f(u("lips"), 0, 0.23, 0.15, 0.06);
        g.uniform4f(u("profile"), 0, 0.06, 0.01, 0.5);
        g.uniform4f(u("details"), 0, 0, 1, -1);
        const read = () => {
          g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
          const pixel = (x, y) => {
            const b = new Uint8Array(4);
            g.readPixels(x, y, 1, 1, g.RGBA, g.UNSIGNED_BYTE, b);
            return [...b];
          };
          return {
            edge: pixel(5, 5),
            center: pixel(45, 80),
            error: g.getError(),
          };
        };
        const original = read();
        g.uniform4f(u("skin"), 0.5, 0.8, 0.2, 0.2);
        g.uniform4f(u("fine"), 0.5, 0.5, 0.5, 0.5);
        g.uniform4f(u("details"), 0.2, 0.15, 1.2, -1);
        g.uniform3f(u("tint"), 0.1, 0, 0);
        const noFace = read();
        g.uniform4f(u("oval"), 0.5, 0.5, 0.52, 0.4);
        const face = read();
        g.uniform1f(u("mode"), 1);
        const analysis = read();
        g.uniform1f(u("mode"), 0);
        g.uniform4f(u("details"), 0, 0, 1.2, 1);
        const global = read();
        texture(1, "graphic", [0, 100, 255, 255]);
        const overlay = read();
        return { original, noFace, face, analysis, global, overlay };
      },
      vertex,
      fragment,
    );
    for (const r of Object.values(result)) assert.equal(r.error, 0);
    assert.deepEqual(result.original.center, [120, 90, 80, 255]);
    assert.deepEqual(result.original, result.noFace);
    assert.deepEqual(result.original, result.analysis);
    assert.notDeepEqual(result.face.center, result.original.center);
    assert.deepEqual(result.face.edge, result.original.edge);
    assert.notDeepEqual(result.global.edge, result.original.edge);
    assert.deepEqual(result.overlay.center, [0, 100, 255, 255]);
    console.log(
      "얼굴 보정 셰이더 컴파일 및 원본·상품 보호·합성 검증 통과",
      result.face,
    );
  } finally {
    await browser.close();
  }
}
glTest().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
