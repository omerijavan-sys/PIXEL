import { Fragment } from "react";
import { Link } from "react-router-dom";

const TOKEN = /(#[\p{L}\p{N}_]{1,50}|@[A-Za-z0-9_.]{2,30})/gu;

/** Renders text with #hashtags and @mentions turned into links. */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split(TOKEN).map((part, i) => {
        if (part.startsWith("#")) {
          return <Link key={i} to={`/tag/${encodeURIComponent(part.slice(1).toLowerCase())}`} className="font-medium text-fuchsia-300 hover:underline">{part}</Link>;
        }
        if (part.startsWith("@")) {
          return <Link key={i} to={`/u/${encodeURIComponent(part.slice(1))}`} className="font-medium text-sky-300 hover:underline">{part}</Link>;
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

export const extractHashtags = (text: string) =>
  Array.from(new Set((text.match(/#[\p{L}\p{N}_]{1,50}/gu) ?? []).map((t) => t.slice(1).toLowerCase())));
