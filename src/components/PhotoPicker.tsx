import { useEffect, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { MAX_PHOTO_BYTES, PHOTO_TYPES } from "@/lib/upload-photos";
import { tr } from "@/lib/i18n";

function Thumb({ file, label, onRemove, disabled }: { file: File; label: string; onRemove: () => void; disabled?: boolean }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return (
    <li className="relative shrink-0">
      {url && <img src={url} alt={label} className="h-16 w-16 rounded-lg object-cover" />}
      <button type="button" disabled={disabled} onClick={onRemove} aria-label={tr("Remove {label}", { label })} className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/80 text-white ring-1 ring-white/30"><X className="h-3.5 w-3.5" /></button>
    </li>
  );
}

/** Photos to go with a post, listing or event. The first one is the cover. */
export function PhotoPicker({ files, onChange, max, disabled }: { files: File[]; onChange: (files: File[]) => void; max: number; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const add = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    const good = picked.filter((file) => PHOTO_TYPES.includes(file.type) && file.size <= MAX_PHOTO_BYTES);
    if (good.length < picked.length) toast.error(tr("Only photos up to 50MB can be added."));
    if (files.length + good.length > max) toast.info(max === 1 ? tr("Only one photo fits here.") : tr("You can add up to {max} photos.", { max }));
    if (good.length) onChange([...files, ...good].slice(0, max));
  };
  return (
    <>
      <input ref={input} type="file" accept="image/*" multiple={max > 1} className="hidden" aria-label={tr("Add photos")} onChange={add} />
      <ul aria-label={tr("Photos")} className="flex flex-wrap gap-3">
        {files.map((file, index) => (
          <Thumb key={`${file.name}-${file.lastModified}-${index}`} file={file} label={tr("Photo {index}", { index: index + 1 })} disabled={disabled} onRemove={() => onChange(files.filter((_, other) => other !== index))} />
        ))}
        {files.length < max && (
          <li><button type="button" disabled={disabled} onClick={() => input.current?.click()} className="flex h-16 min-w-16 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-white/20 px-2 text-[11px] text-muted-foreground hover:bg-white/5">
            <ImagePlus className="h-5 w-5" />{max === 1 ? tr("Add photo") : tr("Add photos")}
          </button></li>
        )}
      </ul>
    </>
  );
}
