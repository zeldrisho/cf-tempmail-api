import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

const fixture = fileURLToPath(new URL("./d1-bootstrap-fixture.mjs", import.meta.url).href);

describe("local D1 schema bootstrap", () => {
  it("writes and reads a message on a fresh database without migrations", () => {
    expect(() => {
      execFileSync(process.execPath, [fixture], { stdio: "inherit" });
    }).not.toThrow();
  });
});
