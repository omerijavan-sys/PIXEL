import { useEffect, useState } from "react";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { PrimeAI } from "@/components/PrimeAI";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SearchExtras } from "@/components/SearchExtras";
import { db } from "@/lib/db";
import { supabase } from "@/integrations/supabase/client";
import { likePattern } from "@/lib/thread";
import { Images, Search, Loader2, Users, Image as ImageIcon, Video, Sparkles, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";
import { ProtectedImage, ProtectedVideo } from "@/components/ProtectedMedia";
import { tr, trText } from "@/lib/i18n";

/** Words that put a post under each topic, matched whole, with or without a # in front. */
const TOPICS: Record<string, string> = {
  Music: "music|songs?|singing|singer|album|concert|playlist|dj|afrobeats?|amapiano|gengetone",
  Sports: "sports?|football|soccer|basketball|rugby|athletics|match|goal|gym|fitness|running",
  Travel: "travel|trip|vacation|holiday|safari|beach|adventure|tour|tourism|wanderlust",
  Food: "food|foodie|recipe|cooking|dinner|lunch|breakfast|restaurant|delicious|baking",
  Art: "art|artist|artwork|drawing|painting|sketch|design|illustration|photography",
  Tech: "tech|technology|coding|programming|software|gadgets?|ai|startup|computer|developer",
  Fashion: "fashion|style|outfit|ootd|clothes|dress|shoes|sneakers|makeup|beauty",
};
const TAGS = ["Trending", ...Object.keys(TOPICS)];

const Explore = () => {
  const [posts, setPosts] = useState<any[]>([]);
  const [people, setPeople] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMode, setSearchMode] = useState<"posts" | "people">("posts");
  const [activeTag, setActiveTag] = useState("Trending");

  // The words typed so far, once typing pauses.
  const [words, setWords] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setWords(searchQuery.trim()), searchQuery.trim() ? 300 : 0);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (searchMode !== "posts") return;
    let current = true;
    setLoading(true);
    void fetchPosts(activeTag, words).then((next) => {
      if (!current) return;
      setPosts(next);
      setLoading(false);
    });
    return () => { current = false; };
  }, [activeTag, words, searchMode]);

  useEffect(() => {
    if (!words || searchMode !== "people") return void setPeople([]);
    let current = true;
    void searchPeople(words).then((found) => { if (current) setPeople(found); });
    return () => { current = false; };
  }, [words, searchMode]);

  const fetchPosts = async (tag: string, text: string): Promise<any[]> => {
    try {
      let request = db
        .from("posts")
        .select("id, image_url, photos, video_url, media_type, caption, user_id, profiles:user_id(username, avatar_url), likes(count), hidden_posts ()")
        .is("hidden_posts", null);
      if (TOPICS[tag]) request = request.filter("caption", "imatch", `\\m(${TOPICS[tag]})\\M`);
      if (text) request = request.ilike("caption", likePattern(text));
      const { data, error } = await request.order("created_at", { ascending: false }).limit(48);
      if (error) throw error;
      const reactions = (post: { likes: { count: number }[] }) => post.likes[0]?.count ?? 0;
      // Trending: the recent posts with the most reactions first. Topics stay newest first.
      return tag === "Trending" && !text ? [...(data ?? [])].sort((a, b) => reactions(b) - reactions(a)) : data ?? [];
    } catch (error) {
      console.error("[explore] Could not load posts", error);
      return [];
    }
  };

  const searchPeople = async (text: string): Promise<any[]> => {
    const name = text.replace(/^@/, "").replace(/[\\%_,()."]/g, "");
    if (!name) return [];
    try {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, username, avatar_url, full_name")
        .eq("is_deactivated", false)
        .or(`username.ilike.%${name}%,full_name.ilike.%${name}%`)
        .limit(20);
      if (error) throw error;
      return data ?? [];
    } catch (error) {
      console.error("[explore] Could not search people", error);
      return [];
    }
  };

  // Mosaic sizing — make every 7th tile larger
  const tileClass = (i: number) =>
    i % 7 === 0 ? "col-span-2 row-span-2 aspect-square" : "aspect-square";

  return (
    <div className="min-h-screen pb-28 relative z-10">
      <Header />
      <main className="container mx-auto px-4 py-6 max-w-3xl">
        <div className="mb-4">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-primary" />
            {tr("Discover")}
          </h1>
          <p className="text-sm text-muted-foreground">{tr("Fresh posts, people, and ideas")}</p>
        </div>

        <div className="relative mb-3">
          <Search className="absolute start-4 z-10 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            type="text"
            placeholder={searchMode === "people" ? tr("Search people...") : tr("Search posts, captions, tags...")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="ps-11 h-12 rounded-full liquid-glass border-none"
          />
        </div>

        <div className="flex gap-2 mb-4">
          <button
            onClick={() => setSearchMode("posts")}
            className={`flex-1 py-2 rounded-full text-sm font-medium transition-all ${
              searchMode === "posts"
                ? "bg-gradient-to-r from-primary via-accent to-[hsl(var(--spark))] text-white shadow-lg"
                : "liquid-glass text-muted-foreground"
            }`}
          >
            <ImageIcon className="inline h-4 w-4 me-1" /> {tr("Posts")}
          </button>
          <button
            onClick={() => setSearchMode("people")}
            className={`flex-1 py-2 rounded-full text-sm font-medium transition-all ${
              searchMode === "people"
                ? "bg-gradient-to-r from-primary via-accent to-[hsl(var(--spark))] text-white shadow-lg"
                : "liquid-glass text-muted-foreground"
            }`}
          >
            <Users className="inline h-4 w-4 me-1" /> {tr("People")}
          </button>
        </div>

        {searchMode === "posts" && (
          <div className="flex gap-2 overflow-x-auto pb-2 mb-4 scrollbar-hide -mx-1 px-1">
            {TAGS.map((tag) => (
              <button
                key={tag}
                onClick={() => setActiveTag(tag)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                  activeTag === tag
                    ? "bg-foreground text-background"
                    : "liquid-glass text-muted-foreground"
                }`}
              >
                {tag === "Trending" && <TrendingUp className="inline h-3 w-3 me-1" />}
                {trText(tag)}
              </button>
            ))}
          </div>
        )}

        <SearchExtras query={searchQuery} />

        {searchMode === "people" ? (
          <div className="space-y-2">
            {people.length === 0 && words ? (
              <p className="text-center text-muted-foreground py-12">{tr("No people found")}</p>
            ) : !words ? (
              <p className="text-center text-muted-foreground py-12">{tr("Type a name to search")}</p>
            ) : (
              people.map((person) => (
                <Link
                  key={person.id}
                  to={`/profile/${person.id}`}
                  className="flex items-center gap-3 p-3 rounded-2xl liquid-glass hover:scale-[1.01] transition-transform"
                >
                  <Avatar className="h-12 w-12">
                    <AvatarImage src={person.avatar_url || undefined} />
                    <AvatarFallback>{person.username[0]?.toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <div>
                    <p className="font-semibold text-sm">{person.username}</p>
                    {person.full_name && (
                      <p className="text-xs text-muted-foreground">{person.full_name}</p>
                    )}
                  </div>
                </Link>
              ))
            )}
          </div>
        ) : (
          <>
            {loading ? (
              <div className="flex justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : (
              <div className="grid grid-cols-3 auto-rows-[110px] sm:auto-rows-[140px] gap-1.5">
                {posts.map((post, i) => (
                  <Link key={post.id} to={`/post/${post.id}`} aria-label={tr("Open post by {username}", { username: post.profiles?.username ?? tr("user") })} className={tileClass(i)}>
                  <Card className="h-full w-full overflow-hidden group relative border-none">
                    {post.media_type === "video" && post.video_url ? (
                      <>
                        <ProtectedVideo src={post.video_url} bucket="posts" className="w-full h-full object-cover" muted />
                        <Video className="absolute top-1.5 end-1.5 h-4 w-4 text-white drop-shadow" />
                      </>
                    ) : !post.image_url ? (
                      <span className="flex h-full items-center justify-center bg-gradient-to-br from-fuchsia-900/40 to-zinc-900 p-2 text-center text-xs">
                        <span className="line-clamp-4">{post.caption || tr("Post")}</span>
                      </span>
                    ) : (
                      <>
                        <ProtectedImage
                          src={post.image_url}
                          bucket="posts"
                          alt={post.caption || tr("Post")}
                          loading="lazy"
                          className="w-full h-full object-cover transition-transform group-hover:scale-105"
                        />
                        {post.photos?.length > 1 && <Images aria-label={tr("{count} photos", { count: post.photos.length })} className="absolute top-1.5 end-1.5 h-4 w-4 text-white drop-shadow" />}
                      </>
                    )}
                    <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/70 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                      <p className="text-[10px] text-white truncate">
                        &lrm;@{post.profiles?.username || tr("user")}
                      </p>
                    </div>
                  </Card>
                  </Link>
                ))}
              </div>
            )}
            {!loading && posts.length === 0 && (
              <div className="text-center py-12 text-muted-foreground">{tr("No posts found")}</div>
            )}
          </>
        )}
      </main>
      <PrimeAI />
      <BottomNav />
    </div>
  );
};

export default Explore;
