import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { PrimeAI } from "@/components/PrimeAI";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Bell } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { notificationUrl } from "@/lib/notification-url";
import { PushSettings } from "@/components/PushSettings";
import { inMyLanguage, tr } from "@/lib/i18n";

interface Notification {
  id: string;
  user_id: string;
  from_user_id: string | null;
  type: string;
  title: string;
  body: string | null;
  read: boolean;
  created_at: string;
  post_id?: string | null;
  reel_id?: string | null;
  event_id?: string | null;
  chat_group_id?: string | null;
  group_post_id?: string | null;
  page_post_id?: string | null;
}

const Notifications = () => {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);

  useEffect(() => {
    if (!user) return;

    const fetch = async () => {
      const { data } = await supabase
        .from("notifications")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      setNotifications((data as Notification[]) || []);
    };
    fetch();

    // Mark all as read
    supabase.from("notifications").update({ read: true }).eq("user_id", user.id).eq("read", false).then(() => {});

    const channel = supabase
      .channel("notifications-realtime")
      .on("postgres_changes", { event: "INSERT", schema: "pixel", table: "notifications", filter: `user_id=eq.${user.id}` }, (payload) => {
        const added = payload.new as Notification;
        // A group has one notice, for its newest message.
        setNotifications((prev) => [added, ...prev.filter((n) => added.type !== "group_message" || n.type !== "group_message" || n.chat_group_id !== added.chat_group_id)]);
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user]);

  return (
    <div className="min-h-screen pb-16 relative z-10">
      <Header />
      <main className="container mx-auto px-4 py-6 max-w-2xl">
        <h1 className="text-2xl font-bold mb-6">{tr("Notifications")}</h1>
        <PushSettings compact />
        {notifications.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-muted-foreground">
              <Bell className="h-10 w-10 mx-auto mb-3 text-muted-foreground/50" />
              {tr("No notifications yet. Start following people and interacting with posts!")}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {notifications.map((stored) => {
              const n = inMyLanguage(stored);
              const to = notificationUrl(n);
              const card = (
              <Card className={`${!n.read ? "border-primary/30 bg-primary/5" : ""} ${to ? "transition-colors hover:bg-accent/30" : ""}`}>
                <CardContent className="p-4 flex items-start gap-3">
                  <Avatar className="h-10 w-10">
                    <AvatarFallback><Bell className="h-4 w-4" /></AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm">{n.title}</p>
                    {n.body && <p className="text-sm text-muted-foreground">{n.body}</p>}
                    <p className="text-xs text-muted-foreground mt-1">
                      {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                    </p>
                  </div>
                </CardContent>
              </Card>
              );
              return to
                ? <Link key={n.id} to={to} className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{card}</Link>
                : <div key={n.id}>{card}</div>;
            })}
          </div>
        )}
      </main>
      <PrimeAI />
      <BottomNav />
    </div>
  );
};

export default Notifications;
