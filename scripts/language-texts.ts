/** Prints every English text a language file in public/languages has: bun scripts/language-texts.ts > texts.json */
import { sw } from "../src/locales/sw";
import { SERVER_TEXTS } from "../supabase/functions/pixel-push/notices-sw";

console.log(JSON.stringify([...new Set([...Object.keys(sw), ...SERVER_TEXTS])], null, 1));
