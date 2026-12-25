import { useState } from "react";
import { ShieldQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { tr } from "@/lib/i18n";

export type RequestAnswer = "accept" | "decline" | "block";

/** Instead of the text box while someone's messages wait for your answer. `onAnswer` says itself if something fails. */
export function RequestBar({ name, onAnswer }: { name: string; onAnswer: (answer: RequestAnswer) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const answer = async (choice: RequestAnswer) => {
    if (choice === "block" && !window.confirm(tr("Block @{name}? They won't be able to message or call you.", { name }))) return;
    setBusy(true);
    await onAnswer(choice);
    setBusy(false);
  };
  return (
    <div className="space-y-3 text-center">
      <div>
        <p className="flex items-center justify-center gap-2 text-sm font-semibold"><ShieldQuestion className="h-4 w-4 shrink-0" /><span className="min-w-0 truncate">{tr("@{name} wants to message you", { name })}</span></p>
        <p className="mt-1 text-xs text-zinc-400">{tr("They can't see that you've read this unless you accept, and they aren't told if you decline.")}</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Button variant="ghost" className="text-rose-300 hover:text-rose-200" disabled={busy} onClick={() => void answer("block")}>{tr("Block")}</Button>
        <Button variant="outline" disabled={busy} onClick={() => void answer("decline")}>{tr("Decline")}</Button>
        <Button disabled={busy} onClick={() => void answer("accept")}>{tr("Accept")}</Button>
      </div>
    </div>
  );
}

/** Above the text box while the other person hasn't accepted your messages. */
export const WaitingNote = ({ name, left }: { name: string; left: number }) => (
  <p className="px-3 pb-2 text-xs text-zinc-400">
    {left > 0
      ? (left === 1 ? tr("@{name} gets this as a message request. You can send {left} text message until they accept.", { name, left }) : tr("@{name} gets this as a message request. You can send {left} text messages until they accept.", { name, left }))
      : tr("Waiting for @{name} to accept. You can send more once they do.", { name })}
  </p>
);
