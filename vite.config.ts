import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";
import { configDefaults } from "vite-plus/test/config";

export default defineConfig({
  plugins: [cloudflare()],
  test: {
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      // Vitest cannot trace the D1 subprocess's imports or SQL reads.
      "**/tests/d1-bootstrap-fixture.mjs",
      "**/src/db.ts",
      "**/migrations/**",
      "**/cloudflare.config.ts",
      "**/pnpm-lock.yaml",
      "**/pnpm-workspace.yaml",
      "**/tsconfig.json",
    ],
  },
  staged: {
    "*": "vp check --fix",
  },
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
