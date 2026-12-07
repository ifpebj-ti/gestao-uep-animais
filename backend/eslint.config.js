import js from "@eslint/js";
import globals from "globals";

/* Mesmas regras do antigo .eslintrc.json, no formato que o ESLint 9+ exige. */
export default [
  { ignores: ["coverage/", "node_modules/"] },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: globals.node,
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "no-console": "off",
    },
  },
];
