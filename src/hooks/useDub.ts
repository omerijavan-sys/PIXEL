import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import { errMessage } from "@/lib/db";
import { lineAt, loadDub, pace, rememberDubLanguage, type Dub, type DubKind } from "@/lib/dub";
import { LANGUAGES } from "@/lib/languages";
import { bestTag, hush, say, voiceTags } from "@/lib/speaker";
import { tr } from "@/lib/i18n";

/** While you watch a series, the next episode is dubbed too. */
let watching: { series: string; lang: string } | null = null;
const LOWERED = 0.12;

/**
 * Plays a video with a voice in another language: the device says each line when it is due, over the lowered sound of
 * the video, and the words are shown as subtitles. Without a voice for the language, only the subtitles.
 */
export function useDub(ref: RefObject<HTMLVideoElement>, video: { kind: DubKind; id: string; series?: string | null }, active: boolean, muted: boolean) {
  const [lang, setLang] = useState<string | null>(null);
  const [dub, setDub] = useState<Dub | null>(null);
  const [loading, setLoading] = useState(false);
  const [line, setLine] = useState(-1);
  const asked = useRef(0);
  const { kind, id, series } = video;

  const stop = useCallback(() => {
    asked.current++;
    watching = null;
    setLang(null); setDub(null); setLoading(false); setLine(-1);
  }, []);

  const start = useCallback(async (code: string) => {
    const turn = ++asked.current;
    rememberDubLanguage(code);
    setLang(code); setDub(null); setLine(-1); setLoading(true);
    try {
      const [found, tags] = await Promise.all([loadDub(kind, id, code), voiceTags()]);
      if (turn !== asked.current) return;
      const name = LANGUAGES[code].name;
      if (!found.lines.length || found.same) {
        toast.info(found.same ? tr("This video is already in {language}.", { language: name }) : tr("We didn't hear anyone speaking in this video."));
        setLang(null);
        return;
      }
      if (series) watching = { series, lang: code };
      if (!bestTag(code, tags)) toast.info(tr("This device has no voice for {language}, so you'll see subtitles.", { language: name }));
      setDub(found);
    } catch (error) {
      if (turn !== asked.current) return;
      console.error("[dub] Could not dub", error);
      toast.error(errMessage(error, tr("Couldn't dub this video. Try again.")));
      setLang(null);
    } finally { if (turn === asked.current) setLoading(false); }
  }, [kind, id, series]);

  // The next episode carries on in the same language.
  useEffect(() => { if (active && series && watching?.series === series) void start(watching.lang); }, [active, series, start]);
  // Another video in the same place starts without a dub.
  useEffect(() => () => { asked.current++; }, [id]);
  useEffect(() => { if (!active) { asked.current++; setLang(null); setDub(null); setLoading(false); setLine(-1); } }, [active]);

  useEffect(() => {
    const player = ref.current;
    if (!player || !dub || !lang || !active) return;
    let over = false, tag: string | null = null, talking = false, last = -1, next = -1;
    void voiceTags().then((tags) => { if (!over) { tag = bestTag(lang, tags); follow(); } });
    const volume = player.volume;

    const speak = (index: number) => {
      if (!tag || muted || player.paused) return;
      if (talking) { next = index; return; } // the line before isn't finished: say this one after it
      talking = true;
      void say(dub.lines[index].t, tag, Math.min(2, pace(dub.lines, index, Math.max(player.currentTime, dub.lines[index].s)) * player.playbackRate)).then(() => {
        talking = false;
        if (over || next < 0) return;
        const waiting = next;
        next = -1;
        // Only if it still fits what is on screen.
        if (!player.paused && player.currentTime < dub.lines[waiting].e + 2) speak(waiting);
      });
    };
    const quiet = () => { next = -1; hush(); };
    const follow = () => {
      const index = lineAt(dub.lines, player.currentTime);
      if (index === last) return;
      if (index >= 0 || last >= 0) setLine(index);
      last = index;
      if (index >= 0) speak(index);
    };
    const jumped = () => { quiet(); last = -1; follow(); };
    const lower = () => {
      if (!tag || muted) return;
      player.volume = LOWERED;
      // iPhones ignore the volume, so there the video goes silent under the voice.
      if (player.volume > LOWERED + 0.01) player.muted = true;
    };
    const playing = () => { lower(); last = -1; follow(); };
    const timer = window.setInterval(() => { if (!player.paused) { lower(); follow(); } }, 120);
    player.addEventListener("seeked", jumped);
    player.addEventListener("pause", quiet);
    player.addEventListener("playing", playing);
    player.addEventListener("ended", quiet);
    follow();
    return () => {
      over = true;
      clearInterval(timer);
      player.removeEventListener("seeked", jumped);
      player.removeEventListener("pause", quiet);
      player.removeEventListener("playing", playing);
      player.removeEventListener("ended", quiet);
      player.volume = volume;
      player.muted = muted;
      hush();
    };
  }, [ref, dub, lang, active, muted]);

  return { lang, loading, start, stop, words: dub && line >= 0 ? dub.lines[line].t : "" };
}
