import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { legalLinks, legalPages, type LegalPageContent, type LegalPath } from "@/lib/legal";

export default function Legal({ path, children }: { path: LegalPath; children?: ReactNode }) {
  const page: LegalPageContent = legalPages[path];
  return (
    <main dir="ltr" lang="en" className="relative z-10 mx-auto max-w-3xl px-6 py-12 text-foreground">
      <Link to="/" className="text-sm text-primary hover:underline">PIXEL</Link>
      <h1 className="mb-4 mt-3 text-3xl font-bold">{page.heading}</h1>
      {page.intro.map((line) => <p key={line} className="mb-3 text-muted-foreground">{line}</p>)}
      {children}
      {page.sections.map((section) => (
        <section key={section.title} className="mt-6 border-t border-border pt-6">
          <h2 className="mb-3 text-xl font-semibold">{section.title}</h2>
          {section.items && (
            <ul className="mb-3 list-disc space-y-2 ps-5 text-muted-foreground">
              {section.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          )}
          {section.text?.map((line) => <p key={line} className="mb-3 leading-relaxed text-muted-foreground">{line}</p>)}
        </section>
      ))}
      <nav aria-label="Legal pages" className="mt-8 flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-6 text-sm">
        {legalLinks.filter((link) => link.path !== path).map((link) => (
          <Link key={link.path} to={link.path} className="text-primary hover:underline">{link.label}</Link>
        ))}
      </nav>
    </main>
  );
}
