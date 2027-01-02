import { IS_PLAY } from "@/lib/play";
import { useState, useEffect, useCallback, useRef } from "react";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Search, Music, Play, Pause, TrendingUp, Loader2, ListMusic, Plus, Trash2, Upload, Moon, Radio, Sparkles } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { NowPlaying } from "@/components/NowPlaying";
import { trackMix } from "@/lib/mixes";
import { greeting } from "@/lib/greeting";
import { useMusicPlayer, Track } from "@/contexts/MusicPlayerContext";
import { HubSong, MUSIC_SHELVES, MusicShelf, PostMusic, loadHubSongs, searchSpotify } from "@/lib/music";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { tr } from "@/lib/i18n";
import { AUDIUS_SHELVES, AudiusShelf, audiusSearch, audiusShelf } from "@/lib/audius";
import { PixelSong, deleteSong, findSongs, mySongs, newestSongs, songTrack } from "@/lib/songs";
import { SongUpload } from "@/components/SongUpload";
import { ReportButton } from "@/components/ReportDialog";
import { errMessage } from "@/lib/db";

/** Where songs come from. Audius and PIXEL songs play directly, so they keep going with the app closed. */
type Source = "hub" | "audius" | "pixel";
const PIXEL_SHELVES = ["new", "mine"] as const;
type PixelShelf = (typeof PIXEL_SHELVES)[number];
const SOURCE_SHELVES: Record<Source, readonly string[]> = { hub: MUSIC_SHELVES, audius: AUDIUS_SHELVES, pixel: PIXEL_SHELVES };
const sourceLabel = (s: Source) => ({ hub: tr("All music"), audius: tr("Audius"), pixel: tr("PIXEL artists") })[s];
const audiusLabel = (shelf: AudiusShelf) => ({
  trending: tr("Trending"), afrobeats: tr("Afrobeats"), amapiano: tr("Amapiano"), gospel: tr("Gospel"), hiphop: tr("Hip hop"), chill: tr("Chill"),
})[shelf];
const pixelLabel = (shelf: PixelShelf) => ({ new: tr("New songs"), mine: tr("My songs") })[shelf];
function anyShelfLabel(source: Source, shelf: string) {
  if (source === "audius") return audiusLabel(shelf as AudiusShelf);
  if (source === "pixel") return pixelLabel(shelf as PixelShelf);
  return shelfLabel(shelf as MusicShelf);
}

const toTrack = (m: PostMusic): Track => ({
  id: m.spotifyId!, title: m.title, artist: m.artist, albumArt: m.art ?? "", platform: "spotify", previewUrl: "",
});

const fromHub = (m: HubSong): Track => ({
  id: m.id, title: m.title, artist: m.artist, albumArt: m.art ?? "", platform: "deezer", previewUrl: "",
});

const shelfLabel = (shelf: MusicShelf) => ({
  popular: tr("Popular"),
  kenya: tr("Kenya"),
  africa: tr("Afrobeats & Bongo"),
  amapiano: tr("Amapiano"),
  gospel: tr("Gospel"),
  hiphop: tr("Hip hop"),
  rnb: tr("R&B"),
  pop: tr("Pop"),
})[shelf];

/** Search Deezer's catalogue first; Spotify is the fallback if PIXEL's music function is down. */
async function searchSongs(query: string): Promise<Track[]> {
  try {
    const found = (await loadHubSongs({ q: query })).map(fromHub);
    if (found.length) return found;
  } catch (error) {
    console.error("[music] Deezer search failed", error);
  }
  return (await searchSpotify(query, 30)).map(toTrack);
}

/** A shelf's songs. Popular starts with PIXEL's own picks, then the current chart. */
async function shelfSongs(shelf: MusicShelf): Promise<Track[]> {
  const songs = (await loadHubSongs({ shelf: shelf === "popular" ? "top" : shelf })).map(fromHub);
  if (shelf !== "popular") return songs;
  const picked = new Set(HARDCODED_TRACKS.map((t) => `${t.title}|${t.artist}`.toLowerCase()));
  return [...HARDCODED_TRACKS, ...songs.filter((t) => !picked.has(`${t.title}|${t.artist}`.toLowerCase()))];
}

interface DBPlaylist {
  id: string;
  name: string;
  description: string | null;
}

interface DBPlaylistSong {
  id: string;
  track_id: string;
  title: string;
  artist: string;
  album_art: string | null;
  preview_url: string;
  platform: string;
  position: number;
}

// Hard-coded curated tracks (YouTube video IDs) — always available in the app
const HARDCODED_TRACKS: Track[] = [
  { id: "kJQP7kiw5Fk", title: "Despacito", artist: "Luis Fonsi ft. Daddy Yankee", albumArt: "https://i.ytimg.com/vi/kJQP7kiw5Fk/hqdefault.jpg", platform: "youtube", previewUrl: "kJQP7kiw5Fk" },
  { id: "JGwWNGJdvx8", title: "Shape of You", artist: "Ed Sheeran", albumArt: "https://i.ytimg.com/vi/JGwWNGJdvx8/hqdefault.jpg", platform: "youtube", previewUrl: "JGwWNGJdvx8" },
  { id: "OPf0YbXqDm0", title: "Uptown Funk", artist: "Mark Ronson ft. Bruno Mars", albumArt: "https://i.ytimg.com/vi/OPf0YbXqDm0/hqdefault.jpg", platform: "youtube", previewUrl: "OPf0YbXqDm0" },
  { id: "RgKAFK5djSk", title: "See You Again", artist: "Wiz Khalifa ft. Charlie Puth", albumArt: "https://i.ytimg.com/vi/RgKAFK5djSk/hqdefault.jpg", platform: "youtube", previewUrl: "RgKAFK5djSk" },
  { id: "fLexgOxsZu0", title: "Counting Stars", artist: "OneRepublic", albumArt: "https://i.ytimg.com/vi/hT_nvWreIhg/hqdefault.jpg", platform: "youtube", previewUrl: "hT_nvWreIhg" },
  { id: "9bZkp7q19f0", title: "Gangnam Style", artist: "PSY", albumArt: "https://i.ytimg.com/vi/9bZkp7q19f0/hqdefault.jpg", platform: "youtube", previewUrl: "9bZkp7q19f0" },
  { id: "CevxZvSJLk8", title: "Roar", artist: "Katy Perry", albumArt: "https://i.ytimg.com/vi/CevxZvSJLk8/hqdefault.jpg", platform: "youtube", previewUrl: "CevxZvSJLk8" },
  { id: "YQHsXMglC9A", title: "Hello", artist: "Adele", albumArt: "https://i.ytimg.com/vi/YQHsXMglC9A/hqdefault.jpg", platform: "youtube", previewUrl: "YQHsXMglC9A" },
  { id: "nfWlot6h_JM", title: "Shake It Off", artist: "Taylor Swift", albumArt: "https://i.ytimg.com/vi/nfWlot6h_JM/hqdefault.jpg", platform: "youtube", previewUrl: "nfWlot6h_JM" },
  { id: "7PCkvCPvDXk", title: "Last Last", artist: "Burna Boy", albumArt: "https://i.ytimg.com/vi/7PCkvCPvDXk/hqdefault.jpg", platform: "youtube", previewUrl: "7PCkvCPvDXk" },
  { id: "UceaB4D0jpo", title: "Calm Down", artist: "Rema & Selena Gomez", albumArt: "https://i.ytimg.com/vi/WcIcVapfqXw/hqdefault.jpg", platform: "youtube", previewUrl: "WcIcVapfqXw" },
  { id: "AwenvBJI_5o", title: "Essence", artist: "Wizkid ft. Tems", albumArt: "https://i.ytimg.com/vi/r9-DM9uBtVI/hqdefault.jpg", platform: "youtube", previewUrl: "r9-DM9uBtVI" },
  { id: "lWA2pjMjpBs", title: "Love Nwantiti", artist: "CKay", albumArt: "https://i.ytimg.com/vi/qFLhGq0060w/hqdefault.jpg", platform: "youtube", previewUrl: "qFLhGq0060w" },
  { id: "TQTlCHxyuu8", title: "Unavailable", artist: "Davido ft. Musa Keys", albumArt: "https://i.ytimg.com/vi/TQTlCHxyuu8/hqdefault.jpg", platform: "youtube", previewUrl: "TQTlCHxyuu8" },
  { id: "TmKh7lAwnBI", title: "Rush", artist: "Ayra Starr", albumArt: "https://i.ytimg.com/vi/TmKh7lAwnBI/hqdefault.jpg", platform: "youtube", previewUrl: "TmKh7lAwnBI" },
  { id: "JaTBHfdjuOk", title: "Sicko Mode", artist: "Travis Scott", albumArt: "https://i.ytimg.com/vi/6ONRf7h3Mdk/hqdefault.jpg", platform: "youtube", previewUrl: "6ONRf7h3Mdk" },
  { id: "ru0K8uYEZWw", title: "God's Plan", artist: "Drake", albumArt: "https://i.ytimg.com/vi/xpVfcZ0ZcFM/hqdefault.jpg", platform: "youtube", previewUrl: "xpVfcZ0ZcFM" },
  { id: "papuvlVeZg8", title: "HUMBLE.", artist: "Kendrick Lamar", albumArt: "https://i.ytimg.com/vi/tvTRZJ-4EyI/hqdefault.jpg", platform: "youtube", previewUrl: "tvTRZJ-4EyI" },
  { id: "b1kbLwvqugk", title: "Blinding Lights", artist: "The Weeknd", albumArt: "https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg", platform: "youtube", previewUrl: "4NRXx6U8ABQ" },
  { id: "kTJczUoc26U", title: "Anti-Hero", artist: "Taylor Swift", albumArt: "https://i.ytimg.com/vi/b1kbLwvqugk/hqdefault.jpg", platform: "youtube", previewUrl: "b1kbLwvqugk" },
];

const MusicHub = () => {
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [playlists, setPlaylists] = useState<DBPlaylist[]>([]);
  const [showPlaylists, setShowPlaylists] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [playlistSongs, setPlaylistSongs] = useState<Record<string, DBPlaylistSong[]>>({});
  const { currentTrack, setCurrentTrack, isPlaying, togglePlayPause, setQueue } = useMusicPlayer();
  const [params, setParams] = useSearchParams();
  const [showNow, setShowNow] = useState(false);
  /** The song whose Track mix the list shows, if it shows one. */
  const [mixOf, setMixOf] = useState<Track | null>(null);

  const fetchPlaylists = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase.from("playlists").select("id, name, description").eq("user_id", user.id).order("created_at", { ascending: false });
    setPlaylists((data as DBPlaylist[]) || []);
  }, [user]);

  useEffect(() => { fetchPlaylists(); }, [fetchPlaylists]);

  const fetchPlaylistSongs = useCallback(async (playlistId: string) => {
    const { data } = await supabase.from("playlist_songs").select("*").eq("playlist_id", playlistId).order("position", { ascending: true });
    setPlaylistSongs(prev => ({ ...prev, [playlistId]: (data as DBPlaylistSong[]) || [] }));
  }, []);

  // `searched` is what the list shows now, which isn't always what is in the box.
  const [searched, setSearched] = useState("");
  const latest = useRef(0);

  const [source, setSource] = useState<Source>(IS_PLAY ? "audius" : "hub");
  const [shelf, setShelf] = useState<string>(IS_PLAY ? AUDIUS_SHELVES[0] : "popular");
  /** PIXEL uploads on screen, by track id, for their delete and report buttons. */
  const [pixelSongs, setPixelSongs] = useState<Record<string, PixelSong>>({});
  const [uploading, setUploading] = useState(false);

  const loadPixel = useCallback(async (query: string, from: string): Promise<Track[]> => {
    const rows = query ? await findSongs(query) : from === "mine" && user ? await mySongs(user.id) : from === "mine" ? [] : await newestSongs();
    setPixelSongs(Object.fromEntries(rows.map((r) => [songTrack(r).id, r])));
    return rows.map(songTrack);
  }, [user]);

  const show = useCallback(async (query: string, src: Source, from: string) => {
    const request = ++latest.current;
    setMixOf(null);
    setLoading(true);
    try {
      const list = src === "audius" ? (query ? await audiusSearch(query) : await audiusShelf(from as AudiusShelf))
        : src === "pixel" ? await loadPixel(query, from)
        : query ? await searchSongs(query) : await shelfSongs(from as MusicShelf);
      if (request !== latest.current) return;
      setTracks(list);
      setQueue(list);
      setSearched(query);
    } catch (error) {
      if (request !== latest.current) return;
      console.error("[music] Could not load songs", error);
      if (query) toast.error(tr("Search isn't working right now. Try again in a moment."));
      else if (src === "hub" && from === "popular") { setTracks(HARDCODED_TRACKS); setQueue(HARDCODED_TRACKS); setSearched(""); }
      else { setTracks([]); toast.error(tr("Couldn't load these songs. Try again in a moment.")); }
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [setQueue, loadPixel]);
  const handleSearch = () => void show(searchQuery.trim(), source, shelf);
  const pickShelf = (next: string) => {
    setShelf(next);
    setSearchQuery("");
    void show("", source, next);
  };
  const pickSource = (next: Source) => {
    const first = SOURCE_SHELVES[next][0];
    setSource(next);
    setShelf(first);
    setSearchQuery("");
    void show("", next, first);
  };

  useEffect(() => { void show("", IS_PLAY ? "audius" : "hub", IS_PLAY ? AUDIUS_SHELVES[0] : "popular"); }, [show]);

  const showMix = useCallback(async (seed: Track) => {
    const request = ++latest.current;
    setLoading(true);
    setMixOf(seed);
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      const list = await trackMix(seed);
      if (request !== latest.current) return;
      setTracks(list);
      setQueue(list);
      setSearched("");
    } catch (error) {
      if (request !== latest.current) return;
      console.error("[music] Track mix failed", error);
      setMixOf(null);
      toast.error(tr("Couldn't make a mix for this song. Try again in a moment."));
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [setQueue]);

  // The playing bar opens this page with ?now=1 (the song at the top) or ?mix=now (its Track mix).
  useEffect(() => {
    const now = params.get("now"), mix = params.get("mix");
    if (!now && !mix) return;
    if (now) { setShowNow(true); window.scrollTo({ top: 0, behavior: "smooth" }); }
    if (mix === "now" && currentTrack) void showMix(currentTrack);
    setParams({}, { replace: true });
  }, [params, setParams, currentTrack, showMix]);

  const removeSong = async (song: PixelSong) => {
    if (!window.confirm(tr("Delete \"{title}\" from PIXEL?", { title: song.title }))) return;
    try {
      await deleteSong(song);
      setTracks((list) => list.filter((t) => t.id !== songTrack(song).id));
      toast.success(tr("Song deleted"));
    } catch (e) {
      toast.error(errMessage(e, tr("Couldn't delete the song")));
    }
  };

  const handleTrackClick = (track: Track) => {
    if (currentTrack?.id === track.id) togglePlayPause();
    else setCurrentTrack(track);
  };

  const createPlaylist = async () => {
    if (!newPlaylistName.trim() || !user) return;
    const { error } = await supabase.from("playlists").insert({ user_id: user.id, name: newPlaylistName.trim() });
    if (error) { toast.error(tr("Failed to create playlist")); return; }
    setNewPlaylistName("");
    toast.success(tr("Playlist created!"));
    fetchPlaylists();
  };

  const addToPlaylist = async (playlistId: string, track: Track) => {
    const songs = playlistSongs[playlistId] || [];
    if (songs.some(s => s.track_id === track.id)) { toast.info(tr("Already in playlist")); return; }
    const { error } = await supabase.from("playlist_songs").insert({
      playlist_id: playlistId, track_id: track.id, title: track.title,
      artist: track.artist, album_art: track.albumArt, preview_url: track.previewUrl,
      platform: track.platform, position: songs.length,
    });
    if (error) { toast.error(tr("Failed to add")); return; }
    toast.success(tr("Added to playlist"));
    fetchPlaylistSongs(playlistId);
  };

  const playPlaylist = async (playlistId: string) => {
    if (!playlistSongs[playlistId]) await fetchPlaylistSongs(playlistId);
    const songs = playlistSongs[playlistId] || [];
    if (songs.length === 0) { toast.info(tr("Playlist is empty")); return; }
    const mapped: Track[] = songs.map(s => ({
      id: s.track_id, title: s.title, artist: s.artist,
      albumArt: s.album_art || "", platform: s.platform as Track["platform"],
      previewUrl: s.preview_url,
    }));
    setQueue(mapped);
    setCurrentTrack(mapped[0]);
  };

  const deletePlaylist = async (id: string) => {
    await supabase.from("playlists").delete().eq("id", id);
    toast.success(tr("Playlist deleted"));
    fetchPlaylists();
  };

  const removeSongFromPlaylist = async (songId: string, playlistId: string) => {
    await supabase.from("playlist_songs").delete().eq("id", songId);
    fetchPlaylistSongs(playlistId);
    toast.success(tr("Removed"));
  };

  if (showPlaylists) {
    return (
      <div className="min-h-screen pb-32 relative z-10">
        <Header />
        <main className="container mx-auto px-4 py-6 max-w-2xl">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <ListMusic className="h-7 w-7 text-primary" />
              <h1 className="text-2xl font-bold">{tr("My Playlists")}</h1>
            </div>
            <Button variant="outline" size="sm" onClick={() => setShowPlaylists(false)}>{tr("Back to Music")}</Button>
          </div>
          <div className="flex gap-2 mb-6">
            <Input placeholder={tr("New playlist name...")} value={newPlaylistName} onChange={e => setNewPlaylistName(e.target.value)}
              onKeyDown={e => e.key === "Enter" && createPlaylist()} className="flex-1" />
            <Button onClick={createPlaylist} size="icon" disabled={!newPlaylistName.trim()}><Plus className="h-4 w-4" /></Button>
          </div>
          {playlists.length === 0 ? (
            <p className="text-center text-muted-foreground py-12">{tr("No playlists yet. Create one!")}</p>
          ) : (
            <div className="space-y-3">
              {playlists.map(pl => {
                const songs = playlistSongs[pl.id] || [];
                const isExpanded = selectedPlaylistId === pl.id;
                return (
                  <Card key={pl.id} className="hover:bg-accent/10 transition-all">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="font-semibold">{pl.name}</h3>
                        <div className="flex gap-1">
                          <Button size="sm" variant="ghost" onClick={() => playPlaylist(pl.id)}>
                            <Play className="h-4 w-4 me-1" /> {tr("Play")}
                          </Button>
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => deletePlaylist(pl.id)}>{tr("Delete")}</Button>
                        </div>
                      </div>
                      <p className="text-sm text-muted-foreground">{tr("{count} tracks", { count: songs.length })}</p>
                      <Button size="sm" variant="ghost" className="mt-1 text-xs" onClick={() => {
                        if (!isExpanded) fetchPlaylistSongs(pl.id);
                        setSelectedPlaylistId(isExpanded ? null : pl.id);
                      }}>
                        {isExpanded ? tr("Hide tracks") : tr("Show tracks")}
                      </Button>
                      {isExpanded && (
                        <div className="mt-3 space-y-1">
                          {songs.map((s, si) => (
                            <div key={s.id} className="flex items-center gap-2 p-2 rounded hover:bg-accent/5 cursor-pointer"
                              onClick={() => {
                                const mapped: Track[] = songs.map(ss => ({
                                  id: ss.track_id, title: ss.title, artist: ss.artist,
                                  albumArt: ss.album_art || "", platform: ss.platform as Track["platform"], previewUrl: ss.preview_url,
                                }));
                                setQueue(mapped);
                                setCurrentTrack(mapped[si]);
                              }}>
                              {s.album_art && <img src={s.album_art} alt={s.title} className="w-8 h-8 rounded" />}
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-medium truncate">{s.title}</p>
                                <p className="text-[10px] text-muted-foreground truncate">{s.artist}</p>
                              </div>
                              <Button size="icon" variant="ghost" className="h-6 w-6" onClick={e => { e.stopPropagation(); removeSongFromPlaylist(s.id, pl.id); }}>
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </main>
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-32 relative z-10">
      <Header />
      <main className="container mx-auto px-4 py-6 max-w-2xl">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <Music className="h-7 w-7 text-primary" />
            <h1 className="text-2xl font-bold">{tr("Music Hub")}</h1>
          </div>
          <div className="flex gap-2">
            {!IS_PLAY && <Button variant="outline" size="sm" asChild>
              <Link to="/music/for-you"><Sparkles className="h-4 w-4 me-1" /> {tr("For you")}</Link>
            </Button>}
            <Button variant="outline" size="sm" onClick={() => setShowPlaylists(true)}>
              <ListMusic className="h-4 w-4 me-1" /> {tr("Playlists")}
            </Button>
          </div>
        </div>

        {showNow && currentTrack && <NowPlaying onMix={(t) => { setShowNow(false); void showMix(t); }} onClose={() => setShowNow(false)} />}

        {!IS_PLAY && <Link to="/music/for-you" className="mb-5 flex items-center gap-3 rounded-2xl bg-gradient-to-r from-fuchsia-500/25 via-primary/20 to-cyan-400/20 p-4 hover:opacity-90">
          <Sparkles className="h-6 w-6 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{greeting()}</span>
            <span className="block text-xs text-muted-foreground">{tr("Your daily mixes and a mix for right now")}</span>
          </span>
        </Link>}

        <div className="flex gap-2 mb-6">
          <Input placeholder={tr("Search any song, artist...")} value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleSearch()} className="flex-1" />
          <Button onClick={handleSearch} size="icon" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          </Button>
        </div>

        <div className="mb-3 flex gap-1 rounded-xl bg-muted/50 p-1" role="tablist" aria-label={tr("Where the songs come from")}>
          {((IS_PLAY ? ["audius", "pixel"] : ["hub", "audius", "pixel"]) as Source[]).map((id) => (
            <button key={id} role="tab" aria-selected={source === id} onClick={() => pickSource(id)}
              className={`flex-1 rounded-lg px-2 py-1.5 text-sm font-medium transition-colors ${source === id ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
              {sourceLabel(id)}
            </button>
          ))}
        </div>

        <div className="flex gap-2 overflow-x-auto pb-2 mb-4 -mx-4 px-4 scrollbar-hide" role="tablist" aria-label={tr("Music shelves")}>
          {SOURCE_SHELVES[source].map((id) => (
            <button
              key={id}
              role="tab"
              aria-selected={!searched && shelf === id}
              onClick={() => pickShelf(id)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-sm transition-colors ${!searched && shelf === id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-accent/10"}`}
            >
              {anyShelfLabel(source, id)}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 mb-4">
          <TrendingUp className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-semibold">{mixOf ? tr("Track mix: {title}", { title: mixOf.title }) : searched ? tr("Results for \"{searched}\"", { searched }) : source === "hub" && shelf === "popular" ? tr("Popular songs") : anyShelfLabel(source, shelf)}</h2>
          {!loading && tracks.length > 0 && <span className="text-xs text-muted-foreground">{tr("{count} songs", { count: tracks.length })}</span>}
        </div>

        {source === "hub" ? (
          <p className="text-xs text-muted-foreground mb-4">{tr("Song lists from Deezer, full songs played through YouTube. These play while PIXEL is open.")}</p>
        ) : (
          <div className="mb-4 flex items-start gap-2 rounded-lg bg-primary/10 p-2.5 text-xs">
            <Moon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span className="flex-1">{source === "audius"
              ? tr("Songs from independent artists on Audius. They keep playing when you close PIXEL or lock your phone.")
              : tr("Songs PIXEL artists uploaded themselves. They keep playing when you close PIXEL or lock your phone.")}</span>
          </div>
        )}
        {source === "pixel" && user && (
          <Button className="mb-4 w-full" onClick={() => setUploading(true)}><Upload className="me-2 h-4 w-4" /> {tr("Upload a song")}</Button>
        )}
        {source === "pixel" && !user && shelf === "mine" && (
          <p className="mb-4 text-center text-sm text-muted-foreground">{tr("Sign in to upload your songs.")}</p>
        )}
        {user && <SongUpload userId={user.id} open={uploading} onOpenChange={setUploading} onUploaded={() => { setShelf("mine"); void show("", "pixel", "mine"); }} />}

        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
        ) : tracks.length === 0 ? (
          <p className="text-center text-muted-foreground py-12">{tr("No tracks found")}</p>
        ) : (
          <div className="space-y-2">
            {tracks.map((track, i) => {
              const isActive = currentTrack?.id === track.id;
              return (
                <Card key={track.id} className={`cursor-pointer transition-all hover:bg-accent/10 ${isActive ? "ring-1 ring-primary" : ""}`}>
                  <CardContent className="p-3 flex items-center gap-3">
                    <span className="text-sm font-bold text-muted-foreground w-6 text-end">{i + 1}</span>
                    <img src={track.albumArt} alt={track.title} className="w-12 h-12 rounded object-cover" loading="lazy" onClick={() => handleTrackClick(track)} />
                    <div className="flex-1 min-w-0" onClick={() => handleTrackClick(track)}>
                      <p className="text-sm font-medium truncate">{track.title}</p>
                      <p className="text-xs text-muted-foreground truncate">{track.artist}</p>
                      {track.platform === "audius" && track.sourceUrl && (
                        <a href={track.sourceUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-[10px] text-primary hover:underline">
                          {tr("On Audius")}
                        </a>
                      )}
                      {pixelSongs[track.id] && source === "pixel" && (
                        <p className="text-[10px] text-muted-foreground">{tr("{count} plays", { count: pixelSongs[track.id].plays })}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" aria-label={tr("Track mix: songs like {title}", { title: track.title })}
                        onClick={(e) => { e.stopPropagation(); void showMix(track); }}>
                        <Radio className="h-4 w-4" />
                      </Button>
                      {source === "pixel" && pixelSongs[track.id] && (user?.id === pixelSongs[track.id].user_id ? (
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" aria-label={tr("Delete song")} onClick={(e) => { e.stopPropagation(); void removeSong(pixelSongs[track.id]); }}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      ) : (
                        <ReportButton type="song" id={pixelSongs[track.id].id} ownerId={pixelSongs[track.id].user_id} className="p-1 text-muted-foreground hover:text-foreground" />
                      ))}
                      {user && playlists.length > 0 && (
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={e => e.stopPropagation()}>
                              <Plus className="h-4 w-4" />
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="sm:max-w-xs" onClick={e => e.stopPropagation()}>
                            <DialogHeader><DialogTitle>{tr("Add to Playlist")}</DialogTitle></DialogHeader>
                            <div className="space-y-2 mt-2">
                              {playlists.map(pl => (
                                <button key={pl.id} onClick={() => addToPlaylist(pl.id, track)}
                                  className="w-full text-start p-3 rounded-lg hover:bg-accent/10 border border-border">
                                  <p className="font-medium text-sm">{pl.name}</p>
                                </button>
                              ))}
                            </div>
                          </DialogContent>
                        </Dialog>
                      )}
                      <button onClick={() => handleTrackClick(track)} className="p-1">
                        {isActive && isPlaying ? <Pause className="h-5 w-5 text-primary" /> : <Play className="h-5 w-5 text-primary" />}
                      </button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>
      <BottomNav />
    </div>
  );
};

export default MusicHub;
