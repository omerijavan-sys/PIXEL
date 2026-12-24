import { useState } from "react";
import { ShieldQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";

export type RequestAnswer = "accept" | "decline" | "block";

/** Instead of the text box while someone's messages wait for your answer. `onAnswer` says itself if something fails. */
export function RequestBar({ name, onAnswer }: { name: string; onAnswer: (answer: RequestAnswer) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const answer = async (choice: RequestAnswer) => {
    if (choice === "block" && !window.confirm(`Block @${name}? They won't be able to message or call you.`)) return;
    setBusy(true);
    await onAnswer(choice);
    setBusy(false);
  };
  return (
    <div className="space-y-3 text-center">
      <div>
        <p className="flex items-center justify-center gap-2 text-sm font-semibold"><ShieldQuestion className="h-4 w-4 shrink-0" /><span className="min-w-0 truncate">@{name} wants to message you</span></p>
        <p className="mt-1 text-xs text-zinc-400">They can't see that you've read this unless you accept, and they aren't told if you decline.</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Button variant="ghost" className="text-rose-300 hover:text-rose-200" disabled={busy} onClick={() => void answer("block")}>Block</Button>
        <Button variant="outline" disabled={busy} onClick={() => void answer("decline")}>Decline</Button>
        <Button disabled={busy} onClick={() => void answer("accept")}>Accept</Button>
      </div>
    </div>
  );
}

/** Above the text box while the other person hasn't accepted your messages. */
export const WaitingNote = ({ name, left }: { name: string; left: number }) => (
  <p className="px-3 pb-2 text-xs text-zinc-400">
    {left > 0
      ? `@${name} gets this as a message request. You can send ${left} text message${left === 1 ? "" : "s"} until they accept.`
      : `Waiting for @${name} to accept. You can send more once they do.`}
  </p>
);
