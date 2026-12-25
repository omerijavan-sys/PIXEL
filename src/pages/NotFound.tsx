import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { tr } from "@/lib/i18n";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  // Link (not a plain href="/") keeps the app's base, so on GitHub Pages this goes to /PIXEL/home and not the site root.
  return (
    <div className="flex min-h-screen items-center justify-center relative z-10">
      <div className="text-center glass rounded-2xl p-12">
        <h1 className="mb-4 text-4xl font-bold text-foreground">404</h1>
        <p className="mb-4 text-xl text-muted-foreground">{tr("Oops! Page not found")}</p>
        <Link to="/home" className="text-primary underline hover:text-accent">
          {tr("Return to Home")}
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
