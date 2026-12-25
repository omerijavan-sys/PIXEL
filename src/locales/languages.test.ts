import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { format, formatDistance, setDefaultOptions } from "date-fns";
import { setWords, tr, trText } from "@/lib/i18n";
import { closestLanguage, LANGUAGES } from "@/lib/languages";
import { buildPush, testPush } from "../../supabase/functions/pixel-push/payload";
import { SERVER_TEXTS } from "../../supabase/functions/pixel-push/notices-sw";
import { datesIn, serverWords } from "./setup";
import { sw } from "./sw";

const folder = `${import.meta.dir}/../../public/languages/`;
const files = readdirSync(folder).filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5));
const read = (code: string) => JSON.parse(readFileSync(`${folder}${code}.json`, "utf8")) as Record<string, string>;
const parts = (text: string) => (text.match(/\{\w+\}|<\/?\w+>/g) ?? []).sort().join();
const texts = new Set([...Object.keys(sw), ...SERVER_TEXTS]);

describe("other languages", () => {
  afterEach(() => setWords(null));

  test("every language on the list has its file, and no file is left over", () => {
    expect(files.sort()).toEqual(Object.keys(LANGUAGES).filter((code) => code !== "en" && code !== "sw").sort());
  });

  test("keep the {names} and <tags> of each text, and translate nothing PIXEL doesn't have", () => {
    const wrong = files.flatMap((code) => Object.entries(read(code))
      .filter(([english, other]) => !texts.has(english) || !other.trim() || parts(english) !== parts(other) || /[<>{}]/.test(other.replace(/\{\w+\}|<\/?\w+>/g, "")))
      .map(([english, other]) => `${code}: ${english} → ${other}`));
    expect(wrong).toEqual([]);
  });

  test("the words load before everything else, so they lean on nothing that needs them", () => {
    // lite.ts uses tr(): importing it from i18n.ts stopped Lite from starting.
    expect([...readFileSync(`${import.meta.dir}/../lib/i18n.ts`, "utf8").matchAll(/^import .* from "@\/(.*)"/gm)].map((match) => match[1])).toEqual(["lib/languages"]);
  });

  test("dates work in all of them", () => {
    const now = new Date(2026, 11, 25, 15);
    for (const code of files) {
      const locale = datesIn(code);
      for (const text of [format(now, "PPp", { locale }), format(now, "EEE, d MMM · h:mm a", { locale }), formatDistance(new Date(now.getTime() - 3e5), now, { addSuffix: true, locale })]) {
        expect(text).toMatch(/\d/);
        expect(text).not.toMatch(/[٠-٩۰-۹०-९০-৯]/);
      }
    }
    setDefaultOptions({});
    const french = datesIn("fr");
    expect(format(now, "PP", { locale: french })).toBe("25 déc. 2026");
    expect(formatDistance(new Date(now.getTime() - 3e5), now, { addSuffix: true, locale: french })).toBe("il y a 5 minutes");
    expect(formatDistance(new Date(now.getTime() - 3e5), now, { locale: french })).toBe("5 minutes");
    expect(format(now, "PP", { locale: datesIn("ja") })).toBe("2026年12月25日");
  });

  test("the phone's language finds the nearest one", () => {
    expect(["fr-FR", "fr-CA", "pt-BR", "pt-AO", "zh-Hant-HK", "zh-TW", "zh", "nb-NO", "tl-PH", "sw-KE", "xx-YY", "constructor"].map(closestLanguage))
      .toEqual(["fr", "fr-CA", "pt", "pt-PT", "zh-HK", "zh-TW", "zh-CN", "no", "fil", "sw", "en", "en"]);
  });

  test("notices from the database, in the app and on the phone", () => {
    const words = { "{name} commented on your post": "{name} a commenté votre publication", "Your plan lasts until {date}. Thank you for supporting PIXEL.": "Valable jusqu'au {date}.",
      "We removed your {thing}": "Nous avons supprimé {thing}", "your post": "votre publication", "Push notifications are working ✅": "Ça marche ✅", Save: "Enregistrer" };
    const server = serverWords("fr", words);
    setWords(words, server.text);
    expect(tr("Save")).toBe("Enregistrer");
    expect(tr("Send")).toBe("Send");
    expect(trText("Amina commented on your post")).toBe("Amina a commenté votre publication");
    expect(trText("Your plan lasts until 25 January 2027. Thank you for supporting PIXEL.")).toBe("Valable jusqu'au 25 janvier 2027.");
    expect(trText("We removed your post")).toBe("Nous avons supprimé votre publication");
    const row = { id: "n", user_id: "a", from_user_id: "b", post_id: "p", type: "comment", title: "Amina commented on your post", body: "Save" };
    expect(buildPush(row, "Amina", "fr", words).body).toBe("Amina a commenté votre publication: Save");
    expect(buildPush(row, "Amina", "fr", null).body).toBe("Amina commented on your post: Save");
    expect(testPush("fr", words).body).toBe("Ça marche ✅");
    expect(testPush("sw").body).toContain("Arifa");
  });
});
