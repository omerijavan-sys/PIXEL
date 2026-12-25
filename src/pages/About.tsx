import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { features } from "@/lib/public-seo";
import { legalLinks } from "@/lib/legal";
import pixelLogo from "@/assets/pixel-logo.webp";
import { tr } from "@/lib/i18n";

export default function About() {
  return (
    <main className="relative z-10 mx-auto max-w-3xl px-6 py-16 text-foreground">
      <header className="mb-10">
        <img src={pixelLogo} alt={tr("PIXEL logo")} width={64} height={64} className="mb-6 h-16 w-16" />
        <h1 className="text-4xl font-bold mb-6">{tr("About PIXEL")}</h1>
        <p className="text-lg text-muted-foreground">{tr("A social platform for sharing moments, discovering music and keeping conversations together on PIXEL.")}</p>
      </header>
      {features.map(feature => (
        <section key={feature.title} className="border-t border-border py-6">
          <h2 className="text-2xl font-semibold mb-3">{feature.title}</h2>
          <p className="text-muted-foreground leading-relaxed">{feature.text}</p>
        </section>
      ))}
      <p className="text-muted-foreground py-6">{tr("Posting, messaging, groups and Prime AI require sign-in. This public overview does not publish member profiles or conversations.")}</p>
      <nav aria-label={tr("Public pages")} className="flex flex-wrap gap-3">
        <Button asChild><Link to="/auth">{tr("Join PIXEL")}</Link></Button>
        <Button asChild variant="outline"><Link to="/landing">{tr("Back to welcome")}</Link></Button>
      </nav>
      <nav aria-label={tr("Legal pages")} className="mt-8 flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {legalLinks.map((link) => <Link key={link.path} to={link.path} className="text-primary hover:underline">{link.label}</Link>)}
      </nav>
    </main>
  );
}