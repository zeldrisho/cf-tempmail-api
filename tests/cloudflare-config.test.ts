import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vite-plus/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const run = promisify(execFile);

type BuildVariables = Record<"ALLOW_PUBLIC_API" | "DEFAULT_DOMAIN" | "RETENTION_HOURS", string>;

async function expectBuildBindings(
  mode: string,
  expected: BuildVariables,
  overrides?: BuildVariables,
) {
  // Build outside the checkout so we don't overwrite anyone's local output.
  const cwd = mkdtempSync(join(tmpdir(), "tempmail-config-"));
  try {
    for (const path of [
      "cloudflare.config.ts",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "src",
      "tsconfig.json",
      "vite.config.ts",
    ]) {
      cpSync(join(root, path), join(cwd, path), { recursive: true });
    }
    symlinkSync(join(root, "node_modules"), join(cwd, "node_modules"), "junction");
    const args = mode === "development" ? ["--mode", mode] : [];
    await run("vp", ["exec", "cf", "build", ...args], {
      cwd,
      timeout: 20_000,
      env: {
        ...process.env,
        ALLOW_PUBLIC_API: undefined,
        DEFAULT_DOMAIN: undefined,
        RETENTION_HOURS: undefined,
        ...overrides,
      },
    });

    const manifest = join(cwd, ".cloudflare/output/v1/workers/default/worker.config.json");
    const { env } = JSON.parse(readFileSync(manifest, "utf8")) as { env: unknown };
    expect(env).toMatchObject(
      Object.fromEntries(
        Object.entries(expected).map(([name, value]) => [name, { type: "text", value }]),
      ),
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe.concurrent.each([
  { mode: "development", publicDefault: "true", publicOverride: "false" },
  { mode: "production", publicDefault: "", publicOverride: "true" },
])("Worker build variables in $mode mode", ({ mode, publicDefault, publicOverride }) => {
  it(
    "uses the mode-specific defaults when no build variables are set",
    { timeout: 25_000 },
    async () => {
      await expectBuildBindings(mode, {
        ALLOW_PUBLIC_API: publicDefault,
        DEFAULT_DOMAIN: "",
        RETENTION_HOURS: "24",
      });
    },
  );

  it(
    "passes all three build-variable overrides through as text bindings",
    { timeout: 25_000 },
    async () => {
      const overrides = {
        ALLOW_PUBLIC_API: publicOverride,
        DEFAULT_DOMAIN: "example.com",
        RETENTION_HOURS: "48",
      };
      await expectBuildBindings(mode, overrides, overrides);
    },
  );
});
