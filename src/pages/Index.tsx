import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { LanguageLinks } from "@/components/LanguageChoice";
import { useAuth } from "@/contexts/AuthContext";
import { tr } from "@/lib/i18n";

const Index = () => {
  const navigate = useNavigate();
  const { user, loading, reconnecting, retry } = useAuth();

  useEffect(() => {
    if (user) {
      navigate("/home", { replace: true });
    }
  }, [user, navigate]);

  // Don't offer Get started to someone who is signed in: wait until we know, and say so plainly
  // when the saved sign-in can't reach the server yet.
  if (user || loading) {
    return (
      <div className="relative z-10 flex min-h-screen flex-col items-center justify-center gap-5 p-8 text-center" role="status" aria-live="polite">
        <Logo className="scale-150" />
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-primary" aria-hidden="true" />
        {reconnecting && (
          <>
            <p className="max-w-xs text-muted-foreground">{tr("You're signed in. PIXEL is waiting for your internet connection to open your feed.")}</p>
            <Button variant="outline" onClick={retry}>{tr("Try again")}</Button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center relative z-10">
      <div className="text-center space-y-8 p-8">
        <div className="flex justify-center mb-8">
          <Logo className="scale-150" />
        </div>
        
        <h1 className="text-4xl font-bold bg-gradient-to-r from-primary via-accent to-[hsl(var(--spark))] bg-clip-text text-transparent">
          {tr("Share Your Moments")}
        </h1>
        
        <p className="text-xl text-muted-foreground max-w-md mx-auto">
          {tr("Connect with friends and share your life through photos on PIXEL")}
        </p>

        <div className="flex gap-4 justify-center">
          <Button
            onClick={() => navigate("/auth")}
            className="bg-gradient-to-r from-primary via-accent to-[hsl(var(--spark))] hover:opacity-90 transition-opacity px-8"
            size="lg"
          >
            {tr("Get Started")}
          </Button>
        </div>
        <Button asChild variant="link"><Link to="/about">{tr("About PIXEL")}</Link></Button>
        <LanguageLinks />
      </div>
    </div>
  );
};

export default Index;
