// Windows에서 Next 14의 OG 모듈은 file: URL을 path.join에 넘겨 역슬래시 경로로 바꾼다.
// 로컬 실행·미리보기에서 이 모듈이 URL을 조합할 때만 구분자(/)를 유지한다.
if (process.platform === "win32") {
  require("node:module").registerHooks?.({
    resolve(specifier, context, next) {
      if (specifier === "path" && context.parentURL?.endsWith("/next/dist/compiled/@vercel/og/index.node.js")) {
        return next("node:path/posix", context);
      }
      return next(specifier, context);
    },
  });
}
