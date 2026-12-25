import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PeoplePicker } from "@/components/GroupPeople";
import { db } from "@/lib/db";
import { MAX_TAGS, type TaggedPerson } from "@/lib/posts";
import { tr } from "@/lib/i18n";

type Person = TaggedPerson & { avatar_url: string | null };

/** Pick who is in a post. The database only offers friends and people who follow you. */
export function TagPeopleDialog({ open, onOpenChange, tagged, onSave }: {
  open: boolean; onOpenChange: (open: boolean) => void; tagged: TaggedPerson[]; onSave: (people: TaggedPerson[]) => void | Promise<void>;
}) {
  const [people, setPeople] = useState<Person[] | "failed" | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let current = true;
    setPeople(null);
    setPicked(tagged.map((person) => person.id));
    void db.rpc("people_i_can_tag").then(({ data, error }) => {
      if (!current) return;
      if (error) console.error("[tags] Could not load people", error);
      // Someone already tagged stays in the list even if you couldn't tag them today.
      const list = (data ?? []) as Person[];
      setPeople(error ? "failed" : [...list, ...tagged.filter((person) => !list.some((other) => other.id === person.id)).map((person) => ({ ...person, avatar_url: null }))]);
    });
    return () => { current = false; };
  }, [open, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!Array.isArray(people)) return;
    setSaving(true);
    await onSave(people.filter((person) => picked.includes(person.id)).map(({ id, username }) => ({ id, username })));
    setSaving(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{tr("Tag people")}</DialogTitle><DialogDescription>{tr("You can tag friends and people who follow you. They can take their tag off.")}</DialogDescription></DialogHeader>
        {people === null ? <Loader2 className="mx-auto my-6 h-6 w-6 animate-spin" aria-label={tr("Loading")} />
          : people === "failed" ? <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>{tr("Couldn't load people. Try again")}</Button> : (
          <>
            <PeoplePicker people={people} picked={picked} onChange={setPicked} />
            {picked.length > MAX_TAGS && <p role="alert" className="text-sm text-destructive">{tr("You can tag up to {MAX_TAGS} people.", { MAX_TAGS })}</p>}
            <Button disabled={saving || picked.length > MAX_TAGS} onClick={() => void save()}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : tr("Done")}</Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** "With Amina, Ben and 2 others" */
export function TaggedLine({ people }: { people: TaggedPerson[] }) {
  const [all, setAll] = useState(false);
  if (!people.length) return null;
  const shown = all || people.length <= 3 ? people : people.slice(0, 2);
  const rest = people.length - shown.length;
  return (
    <p className="px-3 py-2 text-sm text-zinc-300 sm:px-4">
      {tr("With")} {shown.map((person, index) => (
        <span key={person.id}>{index > 0 && (index === shown.length - 1 && !rest ? tr(" and ") : ", ")}<Link to={`/profile/${person.id}`} className="font-semibold text-white hover:underline">{person.username}</Link></span>
      ))}{rest > 0 && <>{tr(" and ")}<button type="button" className="font-semibold text-white hover:underline" onClick={() => setAll(true)}>{tr("{rest} others", { rest })}</button></>}
    </p>
  );
}
