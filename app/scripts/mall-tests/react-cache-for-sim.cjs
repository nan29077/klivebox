// Next 14가 서버 렌더링 시 제공하는 React.cache를 독립 tsx 시뮬레이션에서도 사용한다.
const react = require("react");
if (typeof react.cache !== "function") {
  react.cache = require("next/dist/compiled/react").cache;
}
