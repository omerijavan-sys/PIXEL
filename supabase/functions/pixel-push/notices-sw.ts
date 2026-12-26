// Swahili for the notices the database writes, which are stored in English and shown in the
// language of whoever reads them. Shared by pixel-push and the app (src/locales/sw-setup.ts).
// When a migration adds a notice, add it here too; the other languages take the English from here
// (see SERVER_TEXTS) and keep their words in public/languages.

const MONTHS: Record<string, string> = {
  January: "Januari", February: "Februari", March: "Machi", April: "Aprili", May: "Mei", June: "Juni",
  July: "Julai", August: "Agosti", September: "Septemba", October: "Oktoba", November: "Novemba", December: "Desemba",
};
const REMOVED: Record<string, string> = {
  post: "chapisho lako", reel: "reel yako", story: "stori yako", comment: "maoni yako", "reel comment": "maoni yako",
  message: "ujumbe wako", "group message": "ujumbe wako", listing: "bidhaa yako", job: "tangazo lako la kazi",
  fundraiser: "mchango wako", event: "tukio lako", page: "ukurasa wako", group: "kikundi chako", crew: "kikosi chako",
  "group post": "chapisho lako", "page post": "chapisho lako", "community comment": "maoni yako", profile: "wasifu wako", "live stream": "matangazo yako", "live replay": "marudio ya matangazo yako", "live message": "ujumbe wako", series: "mfululizo wako", song: "wimbo wako",
};
// Why Aurora AI (or the team) removed something, as the moderation check writes it.
const REASONS: Record<string, string> = {
  "content that may sexualise a child": "maudhui yanayoweza kumdhalilisha mtoto kingono",
  "instructions for self-harm": "maelekezo ya kujidhuru", "help with weapons or violent crime": "msaada wa silaha au uhalifu wa vurugu",
  "graphic violence or gore": "vurugu au damu kali", "threatening hate speech": "matamshi ya chuki yenye vitisho",
  "threats against someone": "vitisho dhidi ya mtu", "sexual content or nudity": "maudhui ya ngono au uchi", "hate speech": "matamshi ya chuki",
  "threats of violence": "vitisho vya vurugu", "harassment or bullying": "unyanyasaji au uonevu", "it breaks the community rules": "inavunja kanuni za jumuiya",
};
const ROLES: Record<string, string> = { owner: "mmiliki", admin: "msimamizi mkuu", moderator: "msimamizi" };

/** English as the database writes it, and the Swahili. {thing}, {month}, {date} and {role} are translated as well. */
const NOTICES: [string, string][] = [
  ["{name} reacted {emoji} to your post", "{name} ameonyesha hisia {emoji} kwenye chapisho lako"],
  ["{name} replied to your comment", "{name} amejibu maoni yako"],
  ["{name} commented on your post", "{name} ametoa maoni kwenye chapisho lako"],
  ["{name} liked your reel", "{name} amependa reel yako"],
  ["{name} commented on your reel", "{name} ametoa maoni kwenye reel yako"],
  ["{name} reacted {emoji} to your comment", "{name} ameonyesha hisia {emoji} kwenye maoni yako"],
  ["{name} tagged you in a post", "{name} amekutagi kwenye chapisho"],
  ["{name} commented on your group post", "{name} ametoa maoni kwenye chapisho lako la kikundi"],
  ["{name} commented on your Page post", "{name} ametoa maoni kwenye chapisho la ukurasa wako"],
  ["{name} reacted {emoji} to your group post", "{name} ameonyesha hisia {emoji} kwenye chapisho lako la kikundi"],
  ["{name} reacted {emoji} to your Page post", "{name} ameonyesha hisia {emoji} kwenye chapisho la ukurasa wako"],
  ["Your event is within a day", "Tukio lako ni ndani ya siku moja"],
  ["Your event starts within an hour", "Tukio lako linaanza ndani ya saa moja"],
  ["{name} accepted your follow request", "{name} amekubali ombi lako la kufuata"],
  ["{name} started following you", "{name} ameanza kukufuata"],
  ["{name} asked to follow you", "{name} ameomba kukufuata"],
  ["{name} sent you a friend request", "{name} amekutumia ombi la urafiki"],
  ["{name} accepted your friend request", "{name} amekubali ombi lako la urafiki"],
  ["{name} invited you to an event", "{name} amekualika kwenye tukio"],
  ["{name} called you", "{name} amekupigia"],
  ["{name} wants to message you", "{name} anataka kukutumia ujumbe"],
  ["{name} invited you to a group chat", "{name} amekualika kwenye kikundi cha gumzo"],
  ["{name} invited you to their crew", "{name} amekualika kwenye kikosi chake"],
  ["{name} gave you Aura", "{name} amekupa Aura"],
  ["{name} started a video call", "{name} ameanzisha simu ya video"],
  ["{name} started a voice call", "{name} ameanzisha simu ya sauti"],
  ["Someone reacted to your story", "Mtu ameonyesha hisia kwenye stori yako"],
  ["New story reaction", "Hisia mpya kwenye stori yako"],
  ["New story reply", "Jibu jipya kwenye stori yako"],
  ["You were mentioned", "Umetajwa"],
  ["New message", "Ujumbe mpya"],
  ["Video call", "Simu ya video"],
  ["Voice call", "Simu ya sauti"],
  ["Open it to accept or decline", "Ifungue ili ukubali au ukatae"],
  ["Open it to join or decline", "Ifungue ili ujiunge au ukatae"],
  ["They think you deserve some extra glow.", "Anaona unastahili kung'aa zaidi."],
  ["We removed your {thing}", "Tumeondoa {thing}"],
  ["Aurora AI removed your {thing}", "Aurora AI imeondoa {thing}"],
  ["Why: {why}. If this is a mistake, open Settings, then Privacy & security, then Removed content, to ask for a review.", "Sababu: {why}. Ikiwa ni kosa, fungua Mipangilio, kisha Faragha na usalama, kisha Maudhui yaliyoondolewa, ili uombe ukaguzi."],
  ["Your {thing} is back", "Tumerudisha {thing}"],
  ["We checked it again and it's fine.", "Tumeikagua tena na iko sawa."],
  ["Your review is done", "Ukaguzi wako umekamilika"],
  ["We checked again and the removal stands.", "Tumekagua tena na uamuzi wa kuiondoa unabaki."],
  ["It broke the Community Rules. Repeated breaches can lead to suspension.", "Imevunja Kanuni za Jumuiya. Kurudia kunaweza kusababisha akaunti kusimamishwa."],
  ["New sign-in to your account", "Mtu ameingia upya kwenye akaunti yako"],
  ["{device}. Not you? Sign that device out in Privacy & Security and change your password.", "{device}. Si wewe? Ondoa kifaa hicho kwenye Faragha na Usalama na ubadilishe nenosiri lako."],
  ["You're no longer on the PIXEL team", "Haupo tena kwenye timu ya PIXEL"],
  ["Thank you for your help.", "Asante kwa msaada wako."],
  ["Your role on the PIXEL team: {role}", "Jukumu lako kwenye timu ya PIXEL: {role}"],
  ["Open Settings, then Admin. Please turn on two-factor authentication first.", "Fungua Mipangilio, kisha Usimamizi. Tafadhali washa kwanza uthibitishaji wa hatua mbili."],
  ["{plan} is yours", "{plan} ni yako"],
  ["Your plan lasts until {date}. Thank you for supporting PIXEL.", "Mpango wako unadumu hadi {date}. Asante kwa kuiunga mkono PIXEL."],
  ["You're verified on PIXEL", "Umethibitishwa kwenye PIXEL"],
  ["The Verified badge now shows next to your name.", "Beji ya Uthibitisho sasa inaonekana kando ya jina lako."],
  ["Your Verified badge was removed", "Beji yako ya Uthibitisho imeondolewa"],
  ["You can ask for it again under Plans and badges.", "Unaweza kuiomba tena kwenye Mipango na beji."],
  ["Your Verified request wasn't approved", "Ombi lako la Uthibitisho halikuidhinishwa"],
  ["You can ask again when something has changed.", "Unaweza kuomba tena kitu kikibadilika."],
  ["A gift from the PIXEL team", "Zawadi kutoka kwa timu ya PIXEL"],
  ["{days} days of {plan} were added to your account.", "Siku {days} za {plan} zimeongezwa kwenye akaunti yako."],
  ["Your {plan} plan was ended", "Mpango wako wa {plan} umesitishwa"],
  ["The PIXEL team ended your plan. Contact support if you think this is a mistake.", "Timu ya PIXEL imesitisha mpango wako. Wasiliana na usaidizi ikiwa unadhani hili ni kosa."],
  ["You finished {month} at {stage}", "Umemaliza {month} ukiwa {stage}"],
  ["{tokens} Aura Tokens are yours to keep, with number {place} in your league. A new season has started.", "Tokeni {tokens} za Aura ni zako, ukiwa nambari {place} kwenye ligi yako. Msimu mpya umeanza."],
  ["{tokens} Aura Tokens are yours to keep. A new season has started.", "Tokeni {tokens} za Aura ni zako. Msimu mpya umeanza."],
  ["You were taken out of Aura Seasons", "Uliondolewa kwenye Misimu ya Aura"],
  ["Your Aura looked unfair to the PIXEL team. Contact support if you think this is a mistake.", "Aura yako ilionekana si ya haki kwa timu ya PIXEL. Wasiliana na usaidizi ikiwa unadhani hili ni kosa."],
  ["You're back in Aura Seasons", "Umerudi kwenye Misimu ya Aura"],
  ["Your Aura counts again.", "Aura yako inahesabiwa tena."],
  ["Your crew was ended", "Kikosi chako kimesitishwa"],
  ["The PIXEL team ended {crew}. You can start or join another one.", "Timu ya PIXEL imesitisha {crew}. Unaweza kuanzisha au kujiunga na kingine."],
  ["{tokens} Aura Tokens for you", "Tokeni {tokens} za Aura kwa ajili yako"],
  ["{tokens} Aura Tokens are yours", "Tokeni {tokens} za Aura ni zako"],
  ["Spend them in the Aura shop. Thank you for supporting PIXEL.", "Zitumie kwenye duka la Aura. Asante kwa kuiunga mkono PIXEL."],
  ["Blue Verified is yours", "Blue Verified ni yako"],
  ["Your blue badge lasts until {date}. You can add a looping profile video in Plans and badges.", "Beji yako ya bluu inadumu hadi {date}. Unaweza kuongeza video inayojirudia kwenye wasifu wako kupitia Mipango na beji."],
  ["A gift from the PIXEL team. Spend them in the shop.", "Zawadi kutoka kwa timu ya PIXEL. Zitumie dukani."],
];

type Said = (name: string, value: string) => string;
/** Finds which notice a text is, and gives it back in another language. */
function matcher(notices: [english: string, other: string][], inside: Said) {
  const patterns = notices.map(([english, other]) => ({
    names: [...english.matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
    test: new RegExp(`^${english.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\w+\}/g, "(.+?)")}$`, "s"),
    other,
  }));
  return (text: string): string | null => {
    for (const { names, test, other } of patterns) {
      const found = test.exec(text);
      if (found) return other.replace(/\{(\w+)\}/g, (_, name) => inside(name, found[names.indexOf(name) + 1]));
    }
    return null;
  };
}

/** The Swahili of a notice, or null when it isn't one of the database's own. */
export const swahiliNotice = matcher(NOTICES, (name, value) => {
  if (name === "thing") return REMOVED[value] ?? value;
  if (name === "role") return ROLES[value] ?? value;
  if (name === "why") return value.split(" and ").map((part) => REASONS[part] ?? part).join(" na ");
  if (name === "month" || name === "date") return value.replace(/[A-Z][a-z]+/, (month) => MONTHS[month] ?? month);
  return value === "Someone" ? "Mtu" : value;
});

/** Database errors with a number in them. */
export const NUMBERED: [english: string, swahili: string][] = [
  ["This call is full. {count} people is the most for a video call.", "Simu hii imejaa. Simu ya video inaweza kuwa na watu {count} tu."],
  ["This call is full. {count} people is the most for a voice call.", "Simu hii imejaa. Simu ya sauti inaweza kuwa na watu {count} tu."],
  ["You need {count} more tokens", "Unahitaji tokeni {count} zaidi"],
  ["For security purposes, you can only request this after {count} seconds.", "Kwa usalama, subiri sekunde {count} kabla ya kuomba tena."],
];
export const swahiliNumbered = matcher(NUMBERED, (_, value) => value);

/** What phone notifications add themselves. */
export const PUSH_WORDS: Record<string, string> = {
  Someone: "Mtu", "Sent you a message": "Amekutumia ujumbe", Photo: "Picha", "Voice message": "Ujumbe wa sauti", Call: "Simu",
  "tap to answer": "gusa ili upokee", "tap to join": "gusa ili ujiunge", "mentioned you": "amekutaja",
  "replied to your story": "amejibu stori yako", "reacted to your story": "ameonyesha hisia kwenye stori yako",
  From: "Kutoka kwa", "You have a new notification": "Una arifa mpya", "Push notifications are working ✅": "Arifa za simu zinafanya kazi ✅",
};

/** English that only the server writes. Every file in public/languages has these as well as the app's own texts. */
export const SERVER_TEXTS = [
  ...NOTICES.map(([english]) => english), ...NUMBERED.map(([english]) => english), ...Object.keys(PUSH_WORDS),
  ...Object.keys(REMOVED).map((thing) => `your ${thing}`), ...Object.keys(REASONS), ...Object.keys(ROLES),
];

export type Words = Record<string, string>;
const monthIn = (language: string, english: string) => {
  const month = Object.keys(MONTHS).indexOf(english);
  try { return month < 0 ? english : new Intl.DateTimeFormat(language, { month: "long", timeZone: "UTC" }).format(Date.UTC(2026, month, 1)); } catch { return english; }
};

/** The same as swahiliNotice(), for a language whose words come from public/languages. */
export function noticeMatcher(language: string, words: Words) {
  const notices = [...NOTICES, ...NUMBERED].filter(([english]) => words[english]).map(([english]): [string, string] => [english, words[english]]);
  return matcher(notices, (name, value) => {
    if (name === "thing") return words[`your ${value}`] ?? value;
    if (name === "role") return words[value] ?? value;
    if (name === "why") return value.split(" and ").map((part) => words[part] ?? part).join(", ");
    if (name === "month" || name === "date") return value.replace(/[A-Z][a-z]+/, (month) => monthIn(language, month));
    return value === "Someone" ? words.Someone ?? value : value;
  });
}

// In these, the text is what somebody wrote; for the group ones the title is the group's name.
const WRITTEN = new Set(["message", "mention", "story_reply", "story_reaction", "like", "comment", "comment_reply", "comment_reaction",
  "reel_like", "reel_comment", "reel_comment_reply", "tag", "event_invite", "group_message", "community_comment", "community_reaction", "event_reminder"]);

type Notice = { type: string; title: string; body: string | null };
/** Translates what PIXEL wrote in a notification and leaves people's own words alone. */
export function noticeWith<T extends Notice>(notice: T, say: (text: string) => string | null): T {
  return {
    ...notice,
    title: notice.type === "group_message" || notice.type === "group_call" ? notice.title : say(notice.title) ?? notice.title,
    body: notice.body && !WRITTEN.has(notice.type) ? say(notice.body) ?? notice.body : notice.body,
  };
}
export const noticeInSwahili = <T extends Notice>(notice: T): T => noticeWith(notice, swahiliNotice);
