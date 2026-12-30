// Next 14가 서버 렌더링 시 제공하는 React.cache를 독립 tsx 시뮬레이션에서도 사용한다.
const react = require("react");
if (typeof react.cache !== "function") {
  react.cache = require("next/dist/compiled/react").cache;
}
// Next가 빌드 때 처리하는 server-only 표시도 독립 실행에서는 빈 모듈로 바꾼다.
const Module = require("node:module");
const loadModule = Module._load;
Module._load = function (request, ...rest) {
  return request === "server-only" ? {} : loadModule.call(this, request, ...rest);
};
