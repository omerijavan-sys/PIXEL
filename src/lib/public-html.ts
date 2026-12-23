import { canonicalOrigin, publicContentHtml, publicPages, publicSchema, publicShareImage, type PublicPath } from "./public-seo";

export function renderPublicHtml(html: string, route: PublicPath) {
  const page = publicPages[route];
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${page.title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, `$1${page.description}`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${page.title}`)
    .replace(/(<meta property="og:description" content=")[^"]*/, `$1${page.description}`)
    .replace(/(<meta name="twitter:title" content=")[^"]*/, `$1${page.title}`)
    .replace(/(<meta name="twitter:description" content=")[^"]*/, `$1${page.description}`)
    .replace(/(<meta property="og:image" content=")[^"]*/, `$1${publicShareImage}`)
    .replace(/(<meta name="twitter:image" content=")[^"]*/, `$1${publicShareImage}`)
    .replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="index, follow" />')
    .replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${canonicalOrigin}${route}" />`)
    .replace(/<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${canonicalOrigin}${route}" />`)
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, `<script type="application/ld+json">${JSON.stringify(publicSchema(route))}</script>`)
    .replace('<div id="root"></div>', `<div id="root">${publicContentHtml(route)}</div>`);
}

export function renderPrivateHtml(html: string) {
  return html
    .replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex, nofollow" />')
    .replace(/<link rel="canonical"[^>]*>/, "")
    .replace(/<meta property="og:url"[^>]*>/, "")
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, "");
}