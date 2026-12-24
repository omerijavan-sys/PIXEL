import { readFileSync } from "node:fs";
import { expect, test } from "bun:test";
import { CREW_BONUSES, nextCrewBonus, SHOP_ITEMS } from "./shop";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const sql = read("../../supabase/migrations/20261227090000_pixel_shop_crews.sql");

test("everything on sale has a name and a look, and the other way round", () => {
  const onSale = [...sql.matchAll(/\('([a-z-]+)', '(name|title|sky)', \d+\)/g)].map(([, id, kind]) => [id, kind]);
  expect(Object.entries(SHOP_ITEMS).map(([id, item]) => [id, item.kind]).sort()).toEqual(onSale.sort());
  const css = read("../index.css");
  for (const [id, item] of Object.entries(SHOP_ITEMS)) if (item.kind !== "title") expect(css).toContain(`.${id} {`);
});

test("crew bonuses match the database", () => {
  for (const { from, tokens } of CREW_BONUSES) expect(sql).toContain(`WHEN _total >= ${from} THEN ${tokens}`);
  expect(nextCrewBonus(60)?.from).toBe(200);
  expect(nextCrewBonus(600)).toBeNull();
});
