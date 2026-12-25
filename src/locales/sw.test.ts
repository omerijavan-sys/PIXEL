import { afterEach, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { format, formatDistance, setDefaultOptions } from "date-fns";
import ts from "typescript";
import { setWords, tr, trRich, trText } from "@/lib/i18n";
import { buildPush } from "../../supabase/functions/pixel-push/payload";
import { sw } from "./sw";
import { swahiliDates, swNotice } from "./sw-setup";

setDefaultOptions({}); // sw-setup turned on Swahili dates; other tests expect English

/** Names and words that are the same in Swahili. */
const SAME = new Set([
  "{name} · {aura} Aura", "Reels", "Reel", "Nebula", "GIF", "Prime AI", "Standard", "Pro", "Max", "Ultra", "Primegram Premium {name}", "Prime Gold", "Prime Grey", "Founder Black", "Prime All Access", "Primegram Premium Standard", "Dim", "Glow", "Radiant", "Mythic", "Eternal", "PIXEL Lite", "Spark", "Nova", "Eclipse", "Pulse", "Orbit", "Corona", "Kind Soul", "Night Owl", "Dream Maker", "Main Character", "Living Legend", "Born to Glow", "Ember", "Ocean", "Bloom", "Aurora", "Pure Gold", "Dusk", "Deep Sea", "Galaxy", "Primegram X", "Aura", "KES {prices}", "Premier League", "La Liga", "Serie A", "Video", "reel",
]);

/** Every text passed to tr() and trRich(), and text in pages that nobody passed to them. */
async function scan() {
  const texts = new Map<string, string>(), loose: string[] = [];
  const root = `${import.meta.dir}/..`;
  for await (const file of new Glob("**/*.{ts,tsx}").scan(root)) {
    if (/\.test\.|integrations|components\/ui\/|pages\/(Admin|Legal|DeleteAccount)|AdminLayout|lib\/i18n/.test(file)) continue;
    const source = ts.createSourceFile(file, await Bun.file(`${root}/${file}`).text(), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const add = (node?: ts.Node) => {
      if (!node) return;
      if (ts.isStringLiteralLike(node)) texts.set(node.text.trim(), file);
      else if (ts.isConditionalExpression(node)) { add(node.whenTrue); add(node.whenFalse); }
    };
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ["tr", "trRich"].includes(node.expression.getText())) add(node.arguments[0]);
      const shown = ts.isJsxText(node) ? node.text
        : ts.isJsxAttribute(node) && ["placeholder", "aria-label", "title", "alt"].includes(node.name.getText()) && node.initializer && ts.isStringLiteral(node.initializer) ? node.initializer.text : "";
      if (/[A-Za-z]{3}/.test(shown)) loose.push(`${file}: ${shown.trim()}`);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { texts, loose };
}

describe("Swahili", () => {
  afterEach(() => setWords(null));

  test("covers every text in the app", async () => {
    const { texts } = await scan();
    expect(texts.size).toBeGreaterThan(1500);
    expect([...texts].filter(([text]) => !(text in sw) && !SAME.has(text)).map(([text, file]) => `${file}: ${text}`)).toEqual([]);
  });

  test("no visible text skips tr()", async () => {
    const { loose } = await scan();
    const names = /: (PIXEL|LIVE|Spotify|JAVA PRIME|JP7 ULTRA|Aurora|M-Pesa|Language · Lugha|Lite|&amp;|John Doe|you@example\.com|@?username|(?:&lrm;)?@|your-name|https?:.*|MP4.*|pixel\/profile\/)$/;
    expect(loose.filter((line) => !names.test(line))).toEqual([]);
  });

  test("keeps the {names} and <tags> of each text", () => {
    const parts = (text: string) => [...new Set(text.match(/\{\w+\}|<\/?\w+>/g) ?? [])].sort().join();
    expect(Object.entries(sw).filter(([english, swahili]) => parts(english) !== parts(swahili) || !swahili.trim())).toEqual([]);
  });

  test("English is unchanged, and unknown text falls back to it", () => {
    expect(tr("{count} posts", { count: 3 })).toBe("3 posts");
    expect(tr("Post##button")).toBe("Post");
    expect(tr("{going} going{invited}", { going: 0, invited: false })).toBe("0 going");
    setWords(sw, swNotice);
    expect(tr("Post##button")).toBe("Chapisha");
    expect(tr("Post")).toBe("Chapisho");
    expect(tr(" and ")).toBe(" na ");
    expect(tr("constructor")).toBe("constructor");
    expect(trText("Something nobody translated")).toBe("Something nobody translated");
  });

  test("names are never translated or read as instructions", () => {
    setWords(sw, swNotice);
    expect(tr("Block @{username}", { username: "Friends" })).toBe("Mzuie @Friends");
    expect(tr("Reel by {username}", { username: "{username} $& $1" })).toBe("Reel ya {username} $& $1");
    const html = JSON.stringify(trRich("Replying to <b>{name}</b>", { b: (text) => text }, { name: "<b>x</b>" }));
    expect(html).toContain("<b>x</b>");
  });

  test("database answers", () => {
    setWords(sw, swNotice);
    expect(trText("You need 12 more tokens")).toBe("Unahitaji tokeni 12 zaidi");
    expect(trText("This call is full. 4 people is the most for a video call.")).toBe("Simu hii imejaa. Simu ya video inaweza kuwa na watu 4 tu.");
    expect(trText("Amina K. commented on your post")).toBe("Amina K. ametoa maoni kwenye chapisho lako");
    expect(trText("Your plan lasts until 25 January 2027. Thank you for supporting PIXEL.")).toContain("25 Januari 2027");
    expect(trText("5 Aura Tokens are yours to keep, with number 1 in your league. A new season has started.")).toContain("nambari 1");
  });

  test("dates", () => {
    const now = new Date(2026, 11, 25, 12), locale = swahiliDates;
    const ago = (ms: number) => formatDistance(new Date(now.getTime() - ms), now, { addSuffix: true, locale });
    expect(ago(5 * 60e3)).toBe("dakika 5 zilizopita");
    expect(ago(60 * 60e3)).toBe("takriban saa 1 iliyopita");
    expect(ago(24 * 3600e3)).toBe("siku 1 iliyopita");
    expect(ago(35 * 24 * 3600e3)).toBe("takriban mwezi 1 uliopita");
    expect(ago(800 * 24 * 3600e3)).toBe("takriban miaka 2 iliyopita");
    expect(ago(-3 * 24 * 3600e3)).toBe("baada ya siku 3");
    expect(format(now, "EEE, d MMM · h:mm a", { locale })).toBe("Ijm, 25 Des · 12:00 PM");
    expect(format(now, "PPp", { locale })).toBe("25 Des 2026, 12:00 PM");
  });

  test("phone notifications", () => {
    const row = { id: "n", user_id: "a", from_user_id: "b", post_id: "p" };
    expect(buildPush({ ...row, type: "comment", title: "Amina commented on your post", body: "Video call" }, "Amina", "sw").body)
      .toBe("Amina ametoa maoni kwenye chapisho lako: Video call");
    expect(buildPush({ ...row, type: "group_call", title: "New message", body: "@ben started a video call", chat_group_id: "g" }, "Ben", "sw"))
      .toMatchObject({ title: "New message", body: "@ben ameanzisha simu ya video: gusa ili ujiunge" });
    expect(buildPush({ ...row, type: "message", title: "New message", body: "Send" }, "Amina", "sw").body).toBe("Send");
  });
});
