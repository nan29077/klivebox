import tsParser from "@typescript-eslint/parser";
import next from "@next/eslint-plugin-next";
import hooks from "eslint-plugin-react-hooks";

export default [
  { ignores: ["src/generated/**", ".next/**", "tmp/**", "public/**"] },
  {
    files: ["src/**/*.{js,jsx,ts,tsx}"],
    languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { "@next/next": next, "react-hooks": hooks },
    rules: {
      ...next.configs.recommended.rules,
      "no-dupe-keys": "error",
      "no-unreachable": "error",
      "react-hooks/rules-of-hooks": "error",
    },
  },
];
