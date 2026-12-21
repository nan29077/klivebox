require("../klivebox-sim-guard.cjs");
const assert = require("node:assert/strict");
const http = require("node:http");

// 요청은 로컬로만 보낸다. 내부 URL과 프록시의 공개 호스트가 다를 때의 리디렉션을 확인한다.
function redirect(path, headers) {
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: "127.0.0.1", port: 3099, path, headers }, res => {
      res.resume();
      if (res.statusCode !== 307) return reject(new Error(path + " → " + res.statusCode));
      resolve(res.headers.location);
    });
    req.on("error", reject);
  });
}
(async () => {
  const { encode } = await import("next-auth/jwt");
  const host = "preview-room-test.trycloudflare.com";
  const local = "localhost:3099";
  const proxy = { host: local, "x-forwarded-host": host, "x-forwarded-proto": "https" };
  for (const slot of [1, 4]) {
    const jwt = await encode({
      token: { channelBack: "qa", channelSlotNo: slot }, secret: process.env.AUTH_SECRET,
      salt: "klivebox.session", maxAge: 60,
    });
    const cookie = "klivebox.session=" + jwt;
    const path = slot === 1 ? "/seller/shop" : "/seller/live";
    assert.equal(await redirect("/seller", { ...proxy, cookie }), "https://" + host + path);
    assert.equal(await redirect("/seller/settings", { host, cookie, "x-forwarded-host": local, "x-forwarded-proto": "http" }), "https://" + host + path);
    const result = new URL(await redirect("/seller", { host: local, cookie }), "http://" + local);
    assert.equal(result.origin, "http://" + local);
    assert.equal(result.pathname, path);
  }
  assert.equal(await redirect("/live/preview/watch", proxy), "https://" + host + "/live/preview?login=watch");
  console.log("공개 터널과 로컬에서 대시보드·방송실·시청 로그인 주소 확인");
})().catch(e => { console.error(e.message); process.exitCode = 1; });
