/** Wording shared by the app's legal pages and the static HTML search engines see. */
export const SUPPORT_EMAIL = "support@primegramx.co.ke";
export const MINIMUM_AGE = 13;
/** Change this when the terms, privacy policy or rules change in a way people must agree to again. */
export const TERMS_VERSION = "2026-12-25";
const UPDATED = "Last updated 25 December 2026.";

export interface LegalPageContent {
  title: string;
  description: string;
  heading: string;
  intro: string[];
  sections: { title: string; text?: string[]; items?: string[] }[];
}

export const legalPages = {
  "/terms": {
    title: "Terms of Service — PIXEL",
    description: "The agreement between you and PIXEL: who can use it, what you can post, and how accounts are suspended or closed.",
    heading: "Terms of Service",
    intro: [UPDATED, "These terms are an agreement between you and PIXEL. By creating an account or using PIXEL, you agree to them, to the Privacy Policy and to the Community Rules."],
    sections: [
      { title: "Who can use PIXEL", text: [
        `You must be at least ${MINIMUM_AGE} years old, or older if the law where you live requires it. If you are under 18, you need permission from a parent or guardian.`,
        "Give your real date of birth, keep your login safe, and don't use an account that belongs to someone else. You may not use PIXEL if we have suspended you.",
      ] },
      { title: "Your account", text: [
        "PIXEL and Primegram X share one login. Your PIXEL profile, posts and messages are separate from Primegram X.",
        "You are responsible for what happens on your account. Tell us quickly if you think someone else is using it.",
      ] },
      { title: "What you post", text: [
        "You own what you post. You give PIXEL permission to store it, copy it, resize it and show it to the people you chose to share it with, only so that PIXEL can work. That permission ends when you delete the content or your account, except for copies we must keep for safety or legal reasons.",
        "Only post things you have the right to share. If someone has posted your work without permission, report it or email us.",
      ] },
      { title: "Rules and enforcement", text: [
        "Everyone must follow the Community Rules. We can remove content that breaks them, and suspend accounts for a time or permanently. We may act without warning when someone could be harmed.",
        "If your account is suspended, you can appeal in the app and a person will review it.",
      ] },
      { title: "Buying, selling, jobs and fundraisers", text: [
        "Marketplace listings, jobs, events and fundraisers are posted by members, not by PIXEL. We don't check them, handle the payments or guarantee them. Meet in safe places and don't pay for something you can't verify.",
      ] },
      { title: "Paid features", text: [
        "PIXEL is free to use. Spark, Nova and Eclipse are optional plans that add a badge, profile style and tools. The price is shown before you pay, and Paystack handles the payment.",
        "Each payment gives you 30 days. Plans don't renew by themselves and we never charge you again without you paying again. If you move to a bigger plan, the value of your remaining days is added to it. When a plan ends, its badge and features stop, and your posts stay.",
        "If you paid by mistake or a plan didn't work, email us. Your rights to a refund under the law are not affected by these terms.",
        "PIXEL plans and Primegram Premium are separate. Paying for one doesn't give you the other.",
        "The Verified badge can't be bought. We give it when we have checked who someone is, and can remove it if that changes or they break the rules.",
      ] },
      { title: "Aura Seasons", text: [
        "Aura is a monthly game that starts again on the 1st. Aura, Aura Tokens and trophies can't be bought, sold, sent to others or exchanged for money, and are not property. We can correct them, change the rules for coming seasons, or take someone out for cheating, such as using extra accounts.",
        "Things from the Aura shop have a fixed price in tokens and are for your PIXEL profile only. Crew names follow the Community Rules, and we can end a crew that breaks them.",
      ] },
      { title: "Prime AI and other services", text: [
        "Prime AI can be wrong. Don't rely on it for medical, legal or financial decisions.",
        "Music, videos and sports information come from other companies, and their own terms apply.",
      ] },
      { title: "Leaving PIXEL", text: ["You can stop using PIXEL or delete your account at any time in Settings, or from the Delete your account page."] },
      { title: "What we can't promise", text: [
        "PIXEL is provided as it is. We work to keep it running and safe, but we can't promise it will always be available or free of mistakes. As far as the law allows, we are not responsible for losses we could not reasonably have expected, or for what other members do.",
      ] },
      { title: "Changes and law", text: [
        "If we change these terms in a way that matters, we will ask you to agree again in the app.",
        "These terms follow the laws of Kenya. This doesn't take away any consumer rights you have where you live.",
      ] },
      { title: "Contact", text: [`Questions about these terms: ${SUPPORT_EMAIL}`] },
    ],
  },
  "/privacy": {
    title: "Privacy Policy — PIXEL",
    description: "What PIXEL collects, why, who can see it, which companies help run PIXEL, and how to download or delete your data.",
    heading: "Privacy Policy",
    intro: [UPDATED, "This explains what PIXEL knows about you, why, and what you can do about it. We don't sell your personal data and PIXEL doesn't show targeted ads."],
    sections: [
      { title: "What we collect", items: [
        "Account details: email address or phone number, name, username, profile photo, and your password in a scrambled form we can't read. If you sign in with Google, we get your name, email and photo from Google.",
        "Date of birth: used to check your age. It is stored privately and never shown on your profile. If you add a birthday under Birthdays yourself, the people you choose are told the day, not the year.",
        "What you share: posts, reels, stories, comments, reactions, groups, pages, events, listings, jobs, fundraisers and profile details.",
        "Messages and calls: the messages, photos, voice notes, documents and polls you send, how you voted in a chat's poll (which people in that chat can see), who you called and when, and whose message requests you accepted or declined. We don't record calls, and who joined a group call isn't kept once it ends. You can change a message for 15 minutes, and unsend it, which deletes it for everyone, though a copy stays with our team if it was already reported. If a chat has disappearing messages, new ones are deleted for everyone after the time chosen there, unless they were reported; people may have saved them first. Messages are not end-to-end encrypted.",
        "Live video: we don't record it. The host's own phone does, and nothing is kept unless the host shares the replay afterwards. Then the host's followers can watch it, with the chat, until the host deletes it. You can ask the host to remove something you wrote, or report it.",
        "Connections and activity: friends, followers, people you block, stories and reels you viewed, and when you were last active if you leave Activity status on.",
        "Aura: counted from the reactions, comments, followers and Aura you get. Other people see it only if you join a season. We also store what you got from the shop, which shows on your profile while you wear it, and your crew, which its members and people who see your Aura can see.",
        "Reports and appeals you send us, including a copy of the reported content.",
        "Plans: which plan you have, what you paid, when, and whether it was by M-Pesa or card.",
        "Verified requests: what you tell us about who you are, if you ask for the badge.",
        "Device details: if you turn on push notifications, the address needed to reach your device and its browser type. We also keep a list of where your login is signed in, with the browser type and IP address, so you can check it and we can tell you about new sign-ins. Our hosting companies also see your IP address.",
        "Location: only what you type into a post or listing. The Android app may ask for permission, but PIXEL doesn't collect your phone's location.",
      ] },
      { title: "Why we use it", items: [
        "To run PIXEL: show your posts to the people you chose, deliver messages and send notifications.",
        "To keep people safe: check ages, review reports, and stop spam and abuse.",
        "To answer you when you contact us, and to meet legal duties.",
      ] },
      { title: "Who can see it", text: [
        "Your username, name, photo and bio can be seen by anyone. You choose who sees each post and story, you can take your tag off a post, and you can make your account private, lock your profile or choose who can call you in Settings.",
        "Photo and video links are long and hard to guess, but someone who has the link can open the file and pass it on.",
        "PIXEL's administrators can see reported content in order to review it. We give information to the authorities when the law requires it, or to prevent serious harm.",
      ] },
      { title: "Companies that help run PIXEL", items: [
        "Supabase: accounts, database and older media files.",
        "Cloudflare: photos, videos and voice notes, connecting calls, and passing them through when two phones can't connect directly.",
        "Open Relay (Metered): the same for calls, only when Cloudflare isn't available.",
        "Google: Google sign-in, push notifications on Android and in Chrome, and YouTube playback and song lookup.",
        "Google Gemini and Groq: automatic safety checks on the photos and words of a post before it is published, and what you type or send to Prime AI. If both are busy, Prime AI may use Pollinations. When someone who can see your video asks to hear it in another language, Groq gets its sound and Google Gemini or Groq the words, and we keep the translated words until the video is deleted. The voice comes from the viewer's own device.",
        "OpenAI and Google Gemini: Aurora AI's safety check on new posts, reels, stories and comments after they are published (OpenAI for words and photos, Gemini for videos). What clearly breaks the Community Rules is taken down and you can ask for a review.",
        "Spotify, GIPHY and TheSportsDB: music search, GIF search and sports information.",
        "Paystack: payments for paid features. It gets your email address and what you are paying for. We don't see your full card number.",
        "GitHub: hosting the website and the Android download.",
      ], text: ["Some of these companies store data outside your country, including outside Kenya."] },
      { title: "How long we keep it", text: [
        "We keep your data while you have an account. Deleting a post, message or story removes it from PIXEL, and deleting a post, story, listing or Live replay deletes its photo or video too, unless someone has reported it and we still need to review it. Deleting your account removes what the Delete your account page lists.",
        "We keep reports, suspensions and moderation records after an account is deleted, so that people can't avoid a suspension by starting again. When a moderator removes something, its photo or video is deleted too. If it may show harm to a child, we take it offline and keep a locked copy as evidence. Backups are replaced over time.",
      ] },
      { title: "Your choices and rights", text: [
        "You can correct your profile, download your data, deactivate your account and delete your account in Settings. Depending on where you live, for example under Kenya's Data Protection Act, 2019, you may also object to how we use your data or ask us to limit it. Email us and we will answer.",
        "If you are not happy with our answer, you can complain to your data protection authority. In Kenya that is the Office of the Data Protection Commissioner.",
      ] },
      { title: "Children", text: [
        `PIXEL is not for children under ${MINIMUM_AGE}. If you think a child is using PIXEL, report the account or email us and we will act on it. Accounts of people under 18 start as private.`,
      ] },
      { title: "Contact", text: [`Privacy questions and requests: ${SUPPORT_EMAIL}`] },
    ],
  },
  "/community-rules": {
    title: "Community Rules — PIXEL",
    description: "What is and isn't allowed on PIXEL, how to report something, what happens next and how to appeal.",
    heading: "Community Rules",
    intro: [UPDATED, "These rules apply everywhere on PIXEL: posts, reels, stories, comments, messages, groups, pages, events, live video, listings and profiles."],
    sections: [
      { title: "Never allowed", items: [
        "Anything that sexualises or endangers a child. We remove it, close the account and report it to the authorities.",
        "Threats, or encouraging violence, terrorism or self-harm.",
        "Sharing intimate images of someone without their permission.",
        "Human trafficking, or selling weapons, illegal drugs or stolen goods.",
      ] },
      { title: "Be decent", items: [
        "No bullying, harassment or stalking.",
        "No attacks on people because of their ethnicity, tribe, race, religion, nationality, disability, sex, gender or sexual orientation.",
        "No nudity or sexual content.",
        "Don't share someone's private information, such as their address, phone number or ID.",
      ] },
      { title: "Be honest", items: [
        "No scams, fake giveaways, fake fundraisers or misleading listings.",
        "Don't pretend to be another person or business.",
        "No spam, fake accounts or paid-for likes.",
        "Don't post other people's work as your own.",
      ] },
      { title: "How to report", text: [
        "Tap Report on a post, reel, story, comment, message, listing, page, group, event or profile. The person isn't told who reported them. You can also block them.",
        "If someone is in danger right now, call your local emergency number first. In Kenya, call 999 or 112.",
        `You can report child safety concerns without an account by emailing ${SUPPORT_EMAIL}.`,
      ] },
      { title: "What happens next", text: [
        "A person reviews reports, starting with children and self-harm. We may remove the content, suspend the account for a time, or close it. Serious breaches can mean a permanent suspension the first time.",
      ] },
      { title: "Appeals", text: ["If your account is suspended, you'll see why when you open PIXEL, and you can ask for another look from that screen."] },
    ],
  },
  "/delete-account": {
    title: "Delete your account — PIXEL",
    description: "How to permanently delete your PIXEL account and data, what is deleted and what is kept.",
    heading: "Delete your PIXEL account",
    intro: ["You can delete your PIXEL account and data yourself, at any time. It takes effect immediately and can't be undone. If you only want a break, you can deactivate your account in Privacy & security instead."],
    sections: [
      { title: "How to delete it", items: [
        "In the app: open Settings, then Privacy & security, then Delete my account.",
        "On this website: sign in, come back to this page and choose Delete my account.",
        `If you can't sign in: email ${SUPPORT_EMAIL} from the address on your account and ask us to delete it.`,
      ] },
      { title: "What is deleted", items: [
        "Your profile, posts, reels, stories, comments and reactions.",
        "All your direct messages, including the other person's copy, and your group messages and call history.",
        "Your friends, followers, events, pages, listings, jobs, fundraisers, albums and playlists.",
        "Groups you own, unless a moderator can take over.",
        "Your photos, videos and voice notes, and your push notification settings.",
      ] },
      { title: "What is kept", items: [
        "Your login, because Primegram X uses the same one. To remove that too, email us.",
        "Reports and suspension records, and a note that this PIXEL account was deleted.",
        "Copies in backups, until those backups are replaced.",
      ] },
    ],
  },
} satisfies Record<string, LegalPageContent>;

export type LegalPath = keyof typeof legalPages;
export const legalPaths = Object.keys(legalPages) as LegalPath[];
export const legalLinks: { path: LegalPath; label: string }[] = [
  { path: "/terms", label: "Terms of Service" },
  { path: "/privacy", label: "Privacy Policy" },
  { path: "/community-rules", label: "Community Rules" },
  { path: "/delete-account", label: "Delete your account" },
];
