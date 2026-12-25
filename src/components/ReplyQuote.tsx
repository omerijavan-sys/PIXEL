import { X } from "lucide-react";
import { messagePreview } from "@/lib/messages";
import { tr } from "@/lib/i18n";

/** The message being answered, inside a reply. Tapping it goes there. */
export function ReplyQuote({ id, name, content }: { id: string; name?: string; content?: string }) {
  return (
    <button type="button" disabled={content === undefined} className="mb-1.5 block w-full min-w-0 rounded-lg border-l-2 border-current bg-black/20 px-2.5 py-1.5 text-left text-xs opacity-80"
      onClick={(event) => event.currentTarget.closest("[data-thread]")?.querySelector(`[data-message="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" })}>
      {content === undefined ? <i>{tr("Message unsent")}</i> : <><b className="block truncate">{name}</b><span className="line-clamp-2 break-words">{messagePreview(content)}</span></>}
    </button>
  );
}

function Bar({ title, cancel, content, onCancel }: { title: string; cancel: string; content: string; onCancel: () => void }) {
  return (
    <div className="mb-2 flex items-center gap-2 rounded-xl border-l-2 border-primary bg-white/5 py-1.5 pl-3 pr-1 text-xs">
      <span className="min-w-0 flex-1"><b className="block truncate">{title}</b><span className="block truncate opacity-70">{messagePreview(content)}</span></span>
      <button type="button" aria-label={cancel} onClick={onCancel} className="rounded-full p-2 hover:bg-white/10"><X className="h-4 w-4" /></button>
    </div>
  );
}

/** Above the text box while you are answering a message. */
export const ReplyBar = ({ name, ...rest }: { name: string; content: string; onCancel: () => void }) => <Bar title={tr("Replying to {name}", { name })} cancel={tr("Cancel reply")} {...rest} />;
/** Above the text box while you are changing one. */
export const EditBar = (props: { content: string; onCancel: () => void }) => <Bar title={tr("Editing your message")} cancel={tr("Cancel editing")} {...props} />;
