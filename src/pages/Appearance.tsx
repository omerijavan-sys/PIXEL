import { ArrowLeft, Check } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { TEXT_SIZES, THEMES, setAppearance, useAppearance, type TextSize, type Theme } from "@/lib/appearance";
import { tr } from "@/lib/i18n";

const NAMES: Record<Theme, string> = { pixel: tr("PIXEL Original"), midnight: tr("Midnight Blue"), forest: tr("Forest Green"), sunset: tr("Warm Sunset"), graphite: tr("Graphite") };
const SIZES: Record<TextSize, string> = { small: tr("Small"), medium: tr("Medium"), large: tr("Large"), largest: tr("Largest") };

const Appearance = () => {
  const navigate = useNavigate();
  const { theme, text, calm } = useAppearance();
  const heading = "text-sm font-semibold uppercase text-muted-foreground";

  return (
    <div className="relative z-10 min-h-screen pb-24">
      <Header />
      <main className="container mx-auto max-w-lg px-4 py-6">
        <div className="mb-6 flex items-center gap-3">
          <Button variant="ghost" size="icon" aria-label={tr("Back")} onClick={() => navigate("/settings")}><ArrowLeft className="h-5 w-5" /></Button>
          <h1 className="text-2xl font-bold">{tr("Appearance")}</h1>
        </div>

        <div className="space-y-4">
          <h2 id="theme" className={heading}>{tr("Theme")}</h2>
          <div role="radiogroup" aria-labelledby="theme" className="grid grid-cols-2 gap-3">
            {THEMES.map((name) => (
              <button key={name} type="button" role="radio" aria-checked={theme === name} data-theme={name} onClick={() => setAppearance({ theme: name })}
                className={`overflow-hidden rounded-xl border bg-white/[0.04] text-start transition-colors ${theme === name ? "border-primary ring-1 ring-primary" : "border-white/10 hover:border-white/25"}`}>
                <span className="block h-16" style={{ background: "var(--gradient-primary)" }} />
                <span className="flex items-center justify-between gap-2 p-3 text-sm font-medium">{NAMES[name]}{theme === name && <Check className="h-4 w-4 shrink-0 text-primary" />}</span>
              </button>
            ))}
          </div>

          <h2 id="text-size" className={`${heading} pt-2`}>{tr("Text size")}</h2>
          <Card>
            <CardContent className="space-y-3 p-4">
              <div role="radiogroup" aria-labelledby="text-size" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(Object.keys(TEXT_SIZES) as TextSize[]).map((size) => (
                  <Button key={size} type="button" role="radio" aria-checked={text === size} size="sm" variant={text === size ? "default" : "secondary"} onClick={() => setAppearance({ text: size })}>{SIZES[size]}</Button>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">{tr("This is how posts and messages will look.")}</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <label className="flex items-center justify-between gap-4">
                <span><span className="block text-sm font-medium">{tr("Reduce motion")}</span><span className="block text-xs text-muted-foreground">{tr("Turns off moving backgrounds and animations. It also saves battery.")}</span></span>
                <Switch checked={calm} onCheckedChange={(on) => setAppearance({ calm: on })} aria-label={tr("Reduce motion")} />
              </label>
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground">{tr("These choices are for this device only.")}</p>
        </div>
      </main>
      <BottomNav />
    </div>
  );
};

export default Appearance;
