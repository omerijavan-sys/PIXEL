import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { photoForUpload } from "@/lib/media-edit";
import { mediaStorage } from "@/lib/media-storage";
import { DOCUMENT_TYPES, documentName } from "@/lib/messages";
import { tr } from "@/lib/i18n";

const MAX_FILE = 25 * 1024 * 1024;

/** Photos, videos, voice notes and documents for a chat. Each is uploaded, then sent as "[kind]link". */
export function useChatMedia(userId: string | undefined, send: (content: string) => Promise<unknown>) {
  const [uploading, setUploading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const interval = useRef<ReturnType<typeof setInterval> | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);

  const upload = async (original: Blob, originalExt: string) => {
    if (!userId) return null;
    setUploading(true);
    const blob = await photoForUpload(original);
    const ext = blob === original ? originalExt : "jpg";
    const path = `${userId}/messages/${crypto.randomUUID()}.${ext}`;
    const { error } = await mediaStorage.from("posts").upload(path, blob, { contentType: blob.type, upsert: false });
    setUploading(false);
    if (error) { toast.error(tr("Upload failed"), { description: error.message }); return null; }
    return mediaStorage.from("posts").getPublicUrl(path).data.publicUrl;
  };

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !userId) return;
    if (file.size > MAX_FILE) return void toast.error(tr("File too large"), { description: tr("Max 25MB") });
    const video = file.type.startsWith("video");
    const url = await upload(file, file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || (video ? "mp4" : "jpg"));
    if (url) await send(`${video ? "[video]" : "[image]"}${url}`);
  };

  const handleDocument = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !userId) return;
    const ext = file.name.match(/\.([^.]+)$/)?.[1].toLowerCase() ?? "";
    if (!DOCUMENT_TYPES.includes(ext)) return void toast.error(tr("That kind of file can't be sent"), { description: tr("PDF, Word, Excel, PowerPoint, OpenDocument, text and EPUB files work.") });
    if (!file.size) return void toast.error(tr("That file is empty"));
    if (file.size > MAX_FILE) return void toast.error(tr("File too large"), { description: tr("Max 25MB") });
    const url = await upload(file, ext);
    if (url) await send(`[file]${url}|${file.size}|${documentName(file.name)}`);
  };

  /** Stops recording, and either sends what was recorded or throws it away. */
  const finish = useCallback((keep: boolean) => {
    setIsRecording(false);
    setRecordingTime(0);
    if (interval.current) clearInterval(interval.current);
    const active = recorder.current;
    recorder.current = null;
    if (!active) return;
    if (!keep) active.onstop = () => active.stream.getTracks().forEach((track) => track.stop());
    if (active.state !== "inactive") active.stop();
  }, []);
  // Leaving the chat screen switches the microphone off.
  useEffect(() => () => finish(false), [finish]);

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return void toast.error(tr("Mic unavailable"));
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(type));
      const active = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const started = Date.now();
      recorder.current = active;
      active.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
      active.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
        const type = (active.mimeType || "audio/webm").split(";")[0];
        const url = await upload(new Blob(chunks, { type }), type.includes("mp4") ? "m4a" : "webm");
        if (url) await send(`[voice]${url}|${seconds}`);
      };
      active.start();
      setIsRecording(true);
      setRecordingTime(0);
      interval.current = setInterval(() => setRecordingTime((time) => time + 1), 1000);
    } catch {
      toast.error(tr("Microphone permission denied"));
    }
  };

  return { uploading, isRecording, recordingTime, handleFileSelect, handleDocument, startRecording, stopRecording: () => finish(true), cancelRecording: () => finish(false) };
}
