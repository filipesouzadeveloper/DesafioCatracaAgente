import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");
const STATUSES = ["pending", "spec_ready", "in_progress", "in_review", "done"];

type FeatureState = {
  name: string;
  wave: number;
  status: string;
  docs: string | null;
  branch: string | null;
  pr: string | null;
  latestReport: string | null;
};

const state = JSON.parse(readFileSync(resolve(ROOT, "project-state.json"), "utf8")) as {
  features: Record<string, FeatureState>;
};

describe("project-state.json", () => {
  it("lista exatamente as features F01 a F07", () => {
    expect(Object.keys(state.features).sort()).toEqual(["F01", "F02", "F03", "F04", "F05", "F06", "F07"]);
  });

  it.each(Object.entries(state.features))("%s tem status válido e caminhos que existem", (_id, feature) => {
    expect(feature.name).toBeTruthy();
    expect(STATUSES).toContain(feature.status);
    if (feature.docs !== null) expect(existsSync(resolve(ROOT, feature.docs))).toBe(true);
    if (feature.latestReport !== null) expect(existsSync(resolve(ROOT, feature.latestReport))).toBe(true);
  });

  it.each(Object.entries(state.features))("%s só fica done com relatório de avaliação", (_id, feature) => {
    if (feature.status === "done") {
      expect(feature.latestReport).toMatch(/^docs\/features\/F0\d-[a-z0-9-]+\/reports\/\d{4}-\d{2}-\d{2}-eval-\d{2}\.md$/);
    }
  });
});
