import { legalLinks, legalPages, type LegalPageContent } from "./legal";

export const canonicalOrigin = "https://omerijavan-sys.github.io/PIXEL";
export const publicShareImage = `${canonicalOrigin}/pixel-share.png`;
export const publicPages = {
  "/": {
    title: "PIXEL — Photos, Reels, Music & Chat",
    description: "PIXEL is a social platform for sharing photos and videos, discovering music, watching reels, messaging friends, and chatting with Prime AI.",
  },
  "/about": {
    title: "About PIXEL — Social Sharing, Music & Prime AI",
    description: "Explore PIXEL's photo and video sharing, reels, voice notes, group chats, YouTube-powered Music Hub, and Prime AI assistant.",
  },
  ...legalPages,
} as const;
export type PublicPath = keyof typeof publicPages;

export const features = [
  { title: "Photos, videos and stories", text: "Share photo and video posts with captions. Photo stories offer another way to share a moment with your community." },
  { title: "Reels and engagement", text: "Watch short videos, like them, open comments and share links. Reels include sound controls and an option to hide engagement controls." },
  { title: "Messages and voice notes", text: "Send direct messages, photos, videos and playable voice notes. Create a group and select people to join the conversation." },
  { title: "Music discovery", text: "The Music Hub brings together curated tracks, search, a playback queue and saved playlists. Playback uses YouTube integrations; availability depends on the provider, region and individual video restrictions." },
  { title: "Prime AI", text: "Signed-in users can chat with the Prime AI assistant. AI responses can be mistaken; check important information independently. Service availability may vary." },
] as const;

export function publicSchema(path: PublicPath) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${canonicalOrigin}/#website`, name: "PIXEL", url: `${canonicalOrigin}/` },
      { "@type": "SoftwareApplication", name: "PIXEL", url: `${canonicalOrigin}/`, applicationCategory: "SocialNetworkingApplication", operatingSystem: "Web", description: publicPages[path].description },
    ],
  };
}

// Used only for build-time public HTML, never for user-generated content.
export function publicContentHtml(route: PublicPath = "/") {
  if (route !== "/" && route !== "/about") return legalContentHtml(legalPages[route]);
  const homeHref = route === "/" ? "./" : "../";
  const aboutHref = route === "/" ? "./about/" : "../about/";
  return `<main class="relative z-10 mx-auto max-w-3xl px-6 py-16 text-foreground"><h1 class="text-4xl font-bold mb-6">PIXEL</h1><p class="text-lg text-muted-foreground mb-8">A social platform for sharing moments, discovering music and keeping conversations together.</p>${features.map(feature => `<section class="border-t border-border py-6"><h2 class="text-2xl font-semibold mb-3">${feature.title}</h2><p class="text-muted-foreground leading-relaxed">${feature.text}</p></section>`).join("")}<p class="text-muted-foreground py-6">Posting, messaging, groups and Prime AI require sign-in. This public overview does not publish member profiles or conversations.</p><nav aria-label="Public pages"><a href="${homeHref}">Welcome</a> · <a href="${aboutHref}">About PIXEL</a>${legalLinks.map(link => ` · <a href="${route === "/" ? "." : ".."}${link.path}/">${link.label}</a>`).join("")}</nav></main>`;
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function legalContentHtml(page: LegalPageContent) {
  const paragraph = (line: string) => `<p class="mb-3 text-muted-foreground">${escapeHtml(line)}</p>`;
  const sections = page.sections.map(section => `<section class="mt-6 border-t border-border pt-6"><h2 class="mb-3 text-xl font-semibold">${escapeHtml(section.title)}</h2>${section.items ? `<ul class="mb-3 list-disc space-y-2 pl-5 text-muted-foreground">${section.items.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : ""}${(section.text ?? []).map(paragraph).join("")}</section>`).join("");
  return `<main class="relative z-10 mx-auto max-w-3xl px-6 py-12 text-foreground"><h1 class="mb-4 mt-3 text-3xl font-bold">${escapeHtml(page.heading)}</h1>${page.intro.map(paragraph).join("")}${sections}<nav aria-label="Public pages"><a href="../">Welcome</a> · <a href="../about/">About PIXEL</a>${legalLinks.map(link => ` · <a href="..${link.path}/">${link.label}</a>`).join("")}</nav></main>`;
}
