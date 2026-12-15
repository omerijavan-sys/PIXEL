import { Helmet } from "react-helmet-async";
import { useLocation } from "react-router-dom";
import { canonicalOrigin, publicPages, publicSchema, publicShareImage } from "@/lib/public-seo";

export function RouteMetadata() {
  const { pathname } = useLocation();
  const publicPath = pathname === "/" || pathname === "/about" ? pathname : undefined;
  const page = publicPath ? publicPages[publicPath] : undefined;
  const title = page?.title ?? "Primegram Extreme";
  const description = page?.description ?? "Sign in to access Primegram Extreme's social platform.";
  return (
    <Helmet>
      <title>{title}</title>
      <meta name="description" content={description} />
      <meta name="robots" content={page ? "index, follow" : "noindex, nofollow"} />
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