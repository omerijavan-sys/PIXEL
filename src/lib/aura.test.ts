import { readFileSync } from "node:fs";
import { expect, test } from "bun:test";
import { monthName, nextStage, stageOf, STAGES } from "./aura";

test("the app and the database agree on stages and tokens", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261226090000_pixel_aura.sql", import.meta.url), "utf8");
  for (const stage of STAGES.slice(1)) {
    expect(sql).toContain(`WHEN _aura >= ${stage.from} THEN '${stage.id}'`);
    expect(sql).toContain(`WHEN '${stage.id}' THEN ${stage.tokens}`);
  }
});

test("progress runs from one stage to the next", () => {
  expect(nextStage(0)).toEqual({ stage: STAGES[1], needs: 15, progress: 0 });
  expect(nextStage(15)?.stage.id).toBe("radiant");
  expect(nextStage(100)?.progress).toBe(0.5);
  expect(nextStage(400)).toBeNull();
  expect(stageOf("nonsense").id).toBe("dim");
  expect(monthName("2026-12-01")).toBe("December");
});
