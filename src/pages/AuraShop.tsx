import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Gem, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { PageLayout } from "@/components/PageLayout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { refreshBadge } from "@/hooks/usePixelBadge";
import { db, errMessage } from "@/lib/db";
import { SHOP_ITEMS, SHOP_KINDS, type ShopItem } from "@/lib/shop";
import { tr, trRich } from "@/lib/i18n";

const AuraShop = () => {
  const { user } = useAuth();
  const [shop, setShop] = useState<{ tokens: number; items: ShopItem[] } | null>();
  const [name, setName] = useState(tr("Your name"));
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await db.rpc("my_shop");
    if (error) console.error("[shop] Could not load the shop", error);
    setShop(data ?? null);
  }, []);
  useEffect(() => {
    if (!user) return;
    void load();
    void db.from("profiles").select("username").eq("id", user.id).maybeSingle().then(({ data }) => { if (data) setName(data.username); });
  }, [user, load]);

  const run = async (fn: "buy_item" | "wear_item", args: Record<string, unknown>, done: string) => {
    setBusy(true);
    const { error } = await db.rpc(fn, args);
    if (error) toast.error(errMessage(error, tr("That didn't work. Try again.")));
    else { toast.success(done); refreshBadge(user!.id); await load(); }
    setBusy(false);
  };
  const buy = (item: ShopItem) => {
    if (window.confirm(tr("Get {name} for {price} tokens? You keep it for good.", { name: SHOP_ITEMS[item.id].name, price: item.price }))) void run("buy_item", { _item: item.id }, tr("{name} is yours. You're wearing it now.", { name: SHOP_ITEMS[item.id].name }));
  };

  return (
    <PageLayout title={tr("Aura shop")} subtitle={tr("For tokens you earned. Everything you get is yours to keep.")}
      action={shop && <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-sm font-bold" aria-label={tr("You have {tokens} tokens", { tokens: shop.tokens })}><Gem className="h-4 w-4 text-cyan-300" />{shop.tokens.toLocaleString()}</span>}>
      {shop === undefined && <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label={tr("Loading")} /></div>}
      {shop === null && <Card className="space-y-3 p-8 text-center"><p>{tr("Couldn't load the shop.")}</p><Button variant="secondary" onClick={() => { setShop(undefined); void load(); }}>{tr("Try again")}</Button></Card>}
      {shop && SHOP_KINDS.map(({ kind, name: heading, about }) => (
        <section key={kind} className="space-y-3">
          <div><h2 className="font-semibold">{heading}</h2><p className="text-sm text-muted-foreground">{about}</p></div>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {shop.items.filter((item) => SHOP_ITEMS[item.id]?.kind === kind).map((item) => {
              const label = SHOP_ITEMS[item.id].name;
              return (
                <li key={item.id}>
                  <Card className={`flex h-full flex-col gap-3 overflow-hidden p-3 text-center ${item.wearing ? "border-primary" : ""}`}>
                    <div className={`flex h-20 items-center justify-center rounded-lg px-2 ${kind === "sky" ? `shop-sky ${item.id}` : "bg-black/40"}`}>
                      {kind === "name" && <span className={`name-colour ${item.id} min-w-0 truncate text-lg font-bold`}>{name}</span>}
                      {kind === "title" && <span className="font-medium text-amber-200">{label}</span>}
                    </div>
                    {kind !== "title" && <p className="text-sm font-medium">{label}</p>}
                    {item.owned ? (
                      <Button size="sm" className="mt-auto" variant={item.wearing ? "secondary" : "default"} disabled={busy} aria-label={item.wearing ? tr("Take off {label}", { label }) : tr("Wear {label}", { label })}
                        onClick={() => void run("wear_item", { _item: item.id, _on: !item.wearing }, item.wearing ? tr("Taken off") : tr("You're wearing {label}", { label }))}>{item.wearing ? tr("Take off") : tr("Wear")}</Button>
                    ) : shop.tokens >= item.price ? (
                      <Button size="sm" className="mt-auto" disabled={busy} aria-label={tr("Get {label} for {price} tokens", { label, price: item.price })} onClick={() => buy(item)}><Gem className="me-1 h-3.5 w-3.5" />{item.price}</Button>
                    ) : (
                      <p className="mt-auto py-1.5 text-xs text-muted-foreground">{trRich("<b>{price}</b> tokens, {more} to go", { b: (t) => <b className="text-foreground">{t}</b> }, { price: item.price, more: item.price - shop.tokens })}</p>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {shop && <p className="text-sm text-muted-foreground">{trRich("Tokens come from your <aura>Aura Season</aura> when the month ends. They can't be bought.", { aura: (t) => <Link to="/aura" className="text-primary underline">{t}</Link> })}</p>}
    </PageLayout>
  );
};

export default AuraShop;
