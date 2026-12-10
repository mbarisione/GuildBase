import js from "@eslint/js";
import tseslint from "typescript-eslint";
import { importBoundariesPlugin } from "./scripts/lint/import-boundaries.ts";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", ".wrangler/**", "**/*.d.mts", "**/*.mjs"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts", "scripts/**/*.ts"],
    languageOptions: { parserOptions: { projectService: false } },
    plugins: { guildbase: importBoundariesPlugin },
    rules: {
      "guildbase/import-boundaries": "error",
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "separate-type-imports" }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-restricted-syntax": [
        "error",
        { selector: "ExportDefaultDeclaration", message: "Use named exports in src/." },
      ],
    },
  },
  {
    files: ["src/platform/workers/index.ts", "src/testing/**/*.ts", "scripts/**/*.ts", "**/*.test.ts"],
    rules: { "no-restricted-syntax": "off" },
  },
);
