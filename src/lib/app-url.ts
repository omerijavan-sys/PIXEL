/** Absolute URL for an in-app path, honouring the deployment's base path (e.g. /PIXEL/ on GitHub Pages). */
export function appUrl(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return `${window.location.origin}${base}${path.startsWith("/") ? path : `/${path}`}`;
}
