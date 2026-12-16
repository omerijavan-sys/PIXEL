import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Check, ChevronRight, CircleHelp, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Header } from "@/components/Header";
import { Logo } from "@/components/Logo";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { socialSuiteModules } from "@/lib/social-suite-modules";

const initialControlState = Object.fromEntries(
  socialSuiteModules.flatMap((module) => module.controls.map((control) => [control.id, control.initialValue ?? false])),
);

const SocialSuite = ({ standalone = false }: { standalone?: boolean }) => {
  const navigate = useNavigate();
  const [activeId, setActiveId] = useState(socialSuiteModules[0].id);
  const [controlState, setControlState] = useState<Record<string, boolean>>(initialControlState);
  const activeModule = useMemo(
    () => socialSuiteModules.find((module) => module.id === activeId) ?? socialSuiteModules[0],
    [activeId],
  );
  const enabledCount = Object.values(controlState).filter(Boolean).length;
  const ModuleIcon = activeModule.icon;

  const activateWorkflow = (label: string, controlId: string) => {
    setControlState((current) => ({ ...current, [controlId]: !current[controlId] }));
    toast.success(`${label} demo ${controlState[controlId] ? "reset" : "opened"}`);
  };

  const resetDemo = () => {
    setControlState(initialControlState);
    toast.info("Demo preferences reset for this session");
  };

  return (
    <div className="feature-workspace relative z-10 min-h-screen pb-20 text-foreground">
      {standalone ? (
        <header className="sticky top-0 z-50 border-b border-border bg-background px-4 py-3">
          <div className="container mx-auto max-w-7xl"><Logo /></div>
        </header>
      ) : <Header />}
      <main className="container mx-auto max-w-7xl px-4 py-6 sm:py-8">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <Badge variant="secondary" className="mb-3">Feature workspace</Badge>
            <h1 className="text-2xl font-bold text-balance sm:text-3xl">Social ecosystem</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              {standalone
                ? "Explore twelve product areas and try the available controls. Full product routes need the existing backend configuration."
                : "Explore twelve product areas, try the controls, and open the PIXEL pages already available in this project."}
            </p>
          </div>
          <Button variant="outline" onClick={resetDemo}>
            <RotateCcw data-icon="inline-start" /> Reset demo
          </Button>
        </div>

        <Alert className="mb-6">
          <CircleHelp />
          <AlertTitle>Interactive preview, not a connected production feature set</AlertTitle>
          <AlertDescription>
            Switches and workflow checks are temporary in-memory previews and reset when this page reloads. No new integrations, secrets, database changes, identity checks, payment actions, encryption, or live streams are configured here.
          </AlertDescription>
        </Alert>

        <div className="mb-6 flex flex-wrap gap-2" aria-label="Social ecosystem modules">
          {socialSuiteModules.map((module) => {
            const Icon = module.icon;
            const selected = module.id === activeId;
            return (
              <Button
                key={module.id}
                size="sm"
                variant={selected ? "default" : "outline"}
                aria-pressed={selected}
                onClick={() => setActiveId(module.id)}
              >
                <Icon data-icon="inline-start" />
                {module.title}
              </Button>
            );
          })}
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
          <section aria-labelledby="module-heading">
            <Card>
              <CardHeader>
                <div className="flex items-start gap-3">
                  <div className="rounded-lg border border-border bg-muted p-3" aria-hidden="true">
                    <ModuleIcon className="size-5 text-primary" />
                  </div>
                  <div className="flex-1">
                    <CardTitle id="module-heading">{activeModule.title}</CardTitle>
                    <CardDescription className="mt-1 leading-relaxed">{activeModule.summary}</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {activeModule.controls.map((control) => {
                  const value = controlState[control.id] ?? false;
                  return (
                    <div key={control.id} className="flex items-start justify-between gap-4 rounded-lg border border-border p-4">
                      <div className="min-w-0">
                        <p className="font-medium">{control.label}</p>
                        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{control.detail}</p>
                        {control.kind === "workflow" && value && (
                          <p className="mt-2 flex items-center gap-1 text-xs text-primary"><Check className="size-3.5" /> Demo state marked complete</p>
                        )}
                      </div>
                      {control.kind === "toggle" ? (
                        <Switch
                          checked={value}
                          onCheckedChange={(checked) => setControlState((current) => ({ ...current, [control.id]: checked }))}
                          aria-label={control.label}
                        />
                      ) : (
                        <Button size="sm" variant={value ? "secondary" : "outline"} onClick={() => activateWorkflow(control.label, control.id)}>
                          {value ? "Reset" : "Try"}
                          <ChevronRight data-icon="inline-end" />
                        </Button>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </section>

          <aside className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Existing PIXEL feature</CardTitle>
                <CardDescription>Open the project page that currently supports this area.</CardDescription>
              </CardHeader>
              <CardContent>
                {activeModule.destination && !standalone ? (
                  <Button className="w-full" onClick={() => navigate(activeModule.destination!)}>
                    {activeModule.destinationLabel ?? "Open feature"}
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                ) : (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {standalone
                      ? "The full PIXEL route needs its existing backend configuration. This standalone feature preview stays self-contained and does not simulate a signed-in account."
                      : "No connected Page-management route is present in this project. The controls above are preview-only and do not create a Page or publish content."}
                  </p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Session overview</CardTitle>
                <CardDescription>Temporary preference state for this browser session.</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Enabled or completed</span>
                <Badge variant="secondary">{enabledCount} / {Object.keys(controlState).length}</Badge>
              </CardContent>
            </Card>
          </aside>
        </div>
      </main>
    </div>
  );
};

export default SocialSuite;
