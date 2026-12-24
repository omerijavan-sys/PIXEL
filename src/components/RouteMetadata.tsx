import { Helmet } from "react-helmet-async";
import { useLocation } from "react-router-dom";
import { IS_LITE } from "@/lib/lite";
import { canonicalOrigin, publicPages, publicSchema, publicShareImage, type PublicPath } from "@/lib/public-seo";

export function RouteMetadata() {
  const location = useLocation();
  // Static hosting serves folders with a trailing slash; the canonical address has none.
  const pathname = location.pathname.replace(/(.)\/$/, "$1");
  const publicPath = pathname in publicPages ? pathname as PublicPath : undefined;
  const page = publicPath ? publicPages[publicPath] : undefined;
  const title = IS_LITE ? (page?.title ?? "PIXEL").replace(/^PIXEL/, "PIXEL Lite") : page?.title ?? "PIXEL";
  const description = page?.description ?? "Sign in to access PIXEL's social platform.";
  return (
    <Helmet>
      <title>{title}</title>
      <meta name="description" content={description} />
      {/* Lite copies full PIXEL's public pages, so search engines are pointed at full PIXEL only. */}
      <meta name="robots" content={page && !IS_LITE ? "index, follow" : "noindex, nofollow"} />
      <link rel="canonical" href={`${canonicalOrigin}${pathname}`} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={`${canonicalOrigin}${pathname}`} />
      <meta property="og:image" content={publicShareImage} />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={publicShareImage} />
      <script type="application/ld+json">{JSON.stringify(publicPath ? publicSchema(publicPath) : { "@context": "https://schema.org" })}</script>
    </Helmet>
  );
}