import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

// Bun module mocks are global; run each scenario file in its own process.
function runScenario(file: string) {
  const result = Bun.spawnSync([process.execPath, file], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
  });
  expect(result.stderr.toString()).toBe("");
  expect(result.exitCode).toBe(0);
}

test("single sign-on gets a Jellyfin token for the proxied user through Quick Connect", () => {
  runScenario("lib/__tests__/sso-login-scenarios.ts");
});

test("the proxy sends proxied browsers without a session to single sign-on", () => {
  runScenario("lib/__tests__/proxy-sso-scenarios.ts");
});
