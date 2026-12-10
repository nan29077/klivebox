// 개발 서버와 Next 작업 프로세스에서 외부 연동 호출을 시작하기 전에 막는다.
const net = require("node:net");
const connect = net.Socket.prototype.connect;
const oauthHosts = {
  "kauth.kakao.com": "KAKAO",
  "kapi.kakao.com": "KAKAO",
  "nid.naver.com": "NAVER",
  "openapi.naver.com": "NAVER",
  "accounts.google.com": "GOOGLE",
  "oauth2.googleapis.com": "GOOGLE",
  "openidconnect.googleapis.com": "GOOGLE",
  "www.googleapis.com": "GOOGLE",
};
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  let host;
  let port;
  if (typeof first === "object" && first !== null && first.port != null) host = first.host || first.hostname || "localhost";
  if (typeof first === "number" || (typeof first === "string" && /^\d+$/.test(first))) host = typeof args[1] === "string" ? args[1] : "localhost";
  if (host) port = typeof first === "object" ? first.port : first;
  if (host && !["127.0.0.1", "::1", "localhost", "[::1]"].includes(host)) {
    const provider = oauthHosts[host.toLowerCase()];
    if (Number(port) !== 443 || !provider || !process.env[provider+"_CLIENT_ID"] || !process.env[provider+"_CLIENT_SECRET"]) {
      throw new Error("K 라이브 박스 개발 서버에 등록된 OAuth 연결이 아닙니다.");
    }
  }
  return connect.apply(this, args);
};
