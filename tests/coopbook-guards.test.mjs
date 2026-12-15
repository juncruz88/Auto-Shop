import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const workflow = readFileSync(".github/workflows/build.yml", "utf8");

// The Tests job's own steps, between its header and the next job in the file.
const testsJob = workflow
  .split("\n  test:\n")[1]
  .split("\n  scanner-smoke-test:")[0];

const guardsIn = (text) =>
  [...text.matchAll(/npm run (check:coopbook-[a-z0-9-]+)/g)].map(
    (match) => match[1],
  );

const guardedInTestsJob = guardsIn(testsJob);
const guardedByUmbrella = guardsIn(pkg.scripts["check:coopbook"] ?? "");

describe("npm run check:coopbook", () => {
  it("runs the offline guards the Tests job runs, in the same order", () => {
    expect(guardedInTestsJob.length).toBeGreaterThan(0);
    expect(guardedByUmbrella).toEqual(guardedInTestsJob);
  });

  it("stops at the first guard that fails", () => {
    const script = pkg.scripts["check:coopbook"] ?? "";
    expect(script.split(" && ")).toHaveLength(guardedInTestsJob.length);
    expect(script).not.toMatch(/;/);
  });

  it("names a npm script that exists for every guard it runs", () => {
    for (const guard of guardedByUmbrella) {
      expect(pkg.scripts[guard], `${guard} is missing from package.json`).toBeTruthy();
    }
  });
});
