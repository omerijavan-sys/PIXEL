import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { legalPaths } from "./legal";
import { canonicalOrigin, publicPages, publicSchema } from "./public-seo";
import { renderPrivateHtml, renderPublicHtml } from "./public-html";

const html = readFileSync("index.html", "utf8");

describe("public SEO boundaries", () => {
  test("only the homepage, about page and legal pages are indexable", () => {
    expect(Object.keys(publicPages)).toEqual(["/", "/about", ...legalPaths]);
    const sitemap = readFileSync("public/sitemap.xml", "utf8");
    const robots = readFileSync("public/robots.txt", "utf8");
    expect([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1])).toEqual([
      "https://omerijavan-sys.github.io/PIXEL/",
      "https://omerijavan-sys.github.io/PIXEL/about",
      ...legalPaths.map(path => `https://omerijavan-sys.github.io/PIXEL${path}`),
    ]);
    expect(sitemap.includes("<lastmod>")).toBe(false);
    expect(robots).toContain("Allow: /PIXEL/$");
    expect(robots).toContain("Disallow: /PIXEL/");
    expect(robots).toContain("Sitemap: https://omerijavan-sys.github.io/PIXEL/sitemap.xml");
  });
  test("canonical origin matches the owner-confirmed website", () => {
    expect(canonicalOrigin).toBe("https://omerijavan-sys.github.io/PIXEL");
  });
  test("public about HTML is self-canonical and contains only public product copy", () => {
    const about = renderPublicHtml(html, "/about");
    expect(about).toContain('href="https://omerijavan-sys.github.io/PIXEL/about"');
    expect(about).toContain('content="https://omerijavan-sys.github.io/PIXEL/pixel-share.png"');
    expect(about).toContain("Messages and voice notes");
    expect(about).toContain("Music discovery");
    expect(about).toContain('content="index, follow"');
  });
  test("legal pages are readable without the app, self-canonical and routed", () => {
    const config = JSON.parse(readFileSync("vercel.json", "utf8"));
    const robots = readFileSync("public/robots.txt", "utf8");
    for (const path of legalPaths) {
      const page = renderPublicHtml(html, path);
      expect(page).toContain(`href="https://omerijavan-sys.github.io/PIXEL${path}"`);
      expect(page).toContain("support@primegramx.co.ke");
      expect(robots).toContain(`Allow: /PIXEL${path}$`);
      expect(new RegExp(`^${config.routes[0].src}$`).test(path)).toBe(true);
    }
  });
  test("private shell cannot inherit homepage indexing, canonical, or schema", () => {
    const app = renderPrivateHtml(html);
    expect(app).toContain('content="noindex, nofollow"');
    expect(app).not.toContain('rel="canonical"');
    expect(app).not.toContain('application/ld+json');
  });
  test("schema uses the requested application category and does not invent ratings or authors", () => {
    const schema = publicSchema("/about");
    expect(schema["@graph"][1]).toMatchObject({ name: "PIXEL", applicationCategory: "SocialNetworkingApplication", operatingSystem: "Web" });
    expect(JSON.stringify(schema)).not.toMatch(/aggregateRating|creator|author|offers/);
  });
  test("Vercel preserves account routes with noindex and returns a real unknown-path 404", () => {
    const config = JSON.parse(readFileSync("vercel.json", "utf8"));
    const app = config.routes.find((route: { dest?: string }) => route.dest === "/app/index.html");
    expect(app.headers["X-Robots-Tag"]).toBe("noindex, nofollow");
    expect(new RegExp(`^${app.src}$`).test("/messages")).toBe(true);
    expect(new RegExp(`^${app.src}$`).test("/profile/example-user")).toBe(true);
    expect(new RegExp(`^${app.src}$`).test("/groups/example-group")).toBe(true);
    expect(new RegExp(`^${app.src}$`).test("/friends")).toBe(true);
    for (const path of ["/post/p1", "/reels/r1", "/events/e1"]) expect(new RegExp(`^${app.src}$`).test(path)).toBe(true);
    expect(new RegExp(`^${app.src}$`).test("/verification")).toBe(true);
    expect(config.routes.at(-1)).toMatchObject({ status: 404, dest: "/404.html" });
  });
});