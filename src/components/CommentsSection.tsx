import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Pencil, Pin, PinOff, Send, Trash2, Loader2, X } from "lucide-react";
import { ReportButton } from "@/components/ReportDialog";
import { toast } from "sonner";
import { CommentReaction, type Reaction } from "@/components/CommentReaction";
import { db, errMessage } from "@/lib/db";
import { formatDistanceToNow } from "date-fns";
import { Link } from "react-router-dom";
import { tr, trRich } from "@/lib/i18n";

interface Comment {
  id: string;
  text: string;
  user_id: string;
  parent_id: string | null;
  created_at: string;
  edited_at?: string | null;
  pinned_at?: string | null;
  reactions: Reaction[];
  profiles: {
    id: string;
    username: string;
    avatar_url: string | null;
  } | null;
}

export type CommentTargetType = "post" | "reel" | "group_post" | "page_post";

interface CommentsSectionProps {
  /** Posts and reels keep their comments in separate tables; group and Page posts share one. */
  targetType: CommentTargetType;
  targetId: string;
  isOpen: boolean;
  onClose: () => void;
  onCountChange?: (n: number) => void;
  /** Whose post it is: they can pin a comment. */
  ownerId?: string;
  /** Who may comment, when that isn't everyone. */
  commentsFrom?: string;
  /** Runs the group or Page, so can delete anyone's comment. */
  canModerate?: boolean;
}

const COLLAPSED_REPLY_COUNT = 2;
const PERSON = "profiles:user_id(id, username, avatar_url)";
const COMMENT_COLUMNS = `id, text, user_id, parent_id, created_at, edited_at, pinned_at, ${PERSON}`;
const TARGETS = {
  post: { table: "comments", column: "post_id", type: "comment", select: `${COMMENT_COLUMNS}, reactions:comment_reactions(user_id, reaction)` },
  reel: { table: "reel_comments", column: "reel_id", type: "reel_comment", select: `${COMMENT_COLUMNS}, reactions:reel_comment_reactions(user_id, reaction)` },
  group_post: { table: "community_comments", column: "group_post_id", type: "community_comment", select: `id, text, user_id, created_at, edited_at, ${PERSON}` },
  page_post: { table: "community_comments", column: "page_post_id", type: "community_comment", select: `id, text, user_id, created_at, edited_at, ${PERSON}` },
} as const;
const CLOSED: Record<string, string> = {
  followers: tr("Only friends and followers can comment on this post."),
  friends: tr("Only friends can comment on this post."),
  nobody: tr("Comments are turned off for this post."),
};

export const CommentsSection = ({ targetType, targetId, isOpen, onClose, onCountChange, ownerId, commentsFrom = "everyone", canModerate = false }: CommentsSectionProps) => {
  const { user } = useAuth();
  const { table, column, type, select } = TARGETS[targetType];
  const threaded = type !== "community_comment";
  const mine = !!user && user.id === ownerId;
  const [comments, setComments] = useState<Comment[]>([]);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [mayComment, setMayComment] = useState(commentsFrom === "everyone" || mine);
  useEffect(() => {
    if (commentsFrom === "everyone" || mine) return setMayComment(true);
    setMayComment(false);
    if (!isOpen || !user) return;
    let current = true;
    void db.rpc("can_comment", { _post: targetId }).then(({ data }) => { if (current) setMayComment(data === true); });
    return () => { current = false; };
  }, [commentsFrom, mine, isOpen, targetId, user]);
  const [newComment, setNewComment] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [replyingTo, setReplyingTo] = useState<Comment | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);
  const onCountChangeRef = useRef(onCountChange);
  onCountChangeRef.current = onCountChange;

  const fetchComments = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await db.from(table).select(select).eq(column, targetId).order("created_at", { ascending: true });
      if (error) throw error;
      const list = ((data ?? []) as unknown as Comment[]).map((comment) => ({ ...comment, parent_id: comment.parent_id ?? null, reactions: comment.reactions ?? [] }));
      setComments(list);
      onCountChangeRef.current?.(list.length);
    } catch {
      toast.error(tr("Failed to load comments"));
    } finally {
      setLoading(false);
    }
  }, [table, select, column, targetId]);

  useEffect(() => {
    if (isOpen) void fetchComments();
  }, [isOpen, fetchComments]);

  const startReply = (comment: Comment) => {
    const rootId = comment.parent_id ?? comment.id;
    setReplyingTo(comment);
    setExpanded((prev) => new Set(prev).add(rootId));
    if (comment.profiles && comment.user_id !== user?.id) {
      setNewComment((text) => (text.startsWith(`@${comment.profiles!.username} `) ? text : `@${comment.profiles!.username} ${text}`));
    }
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleSubmit = async () => {
    if (!newComment.trim() || !user || submitting) return;
    setSubmitting(true);
    try {
      const comment = {
        user_id: user.id,
        text: newComment.trim(),
        ...(threaded ? { parent_id: replyingTo ? replyingTo.parent_id ?? replyingTo.id : null } : {}),
      };
      const { error } = await db.from(table).insert({ ...comment, [column]: targetId });
      if (error) throw error;
      setNewComment("");
      setReplyingTo(null);
      await fetchComments();
    } catch {
      toast.error(tr("Failed to post comment"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    try {
      const { error } = await db.from(table).delete().eq("id", commentId);
      if (error) throw error;
      // Replies are removed with their parent by the database.
      setComments((prev) => {
        const next = prev.filter((c) => c.id !== commentId && c.parent_id !== commentId);
        onCountChangeRef.current?.(next.length);
        return next;
      });
      if (replyingTo && (replyingTo.id === commentId || replyingTo.parent_id === commentId)) setReplyingTo(null);
    } catch {
      toast.error(tr("Failed to delete comment"));
    }
  };

  const saveEdit = async () => {
    if (!editing?.text.trim() || saving) return;
    setSaving(true);
    const { data, error } = await db.rpc("edit_comment", { _type: type, _id: editing.id, _text: editing.text });
    setSaving(false);
    if (error) return void toast.error(errMessage(error, tr("Couldn't change your comment")));
    setComments((prev) => prev.map((c) => (c.id === editing.id ? { ...c, text: editing.text.trim(), edited_at: data as string } : c)));
    setEditing(null);
  };

  const togglePin = async (comment: Comment) => {
    const pin = !comment.pinned_at;
    const { error } = await db.rpc("pin_comment", { _type: type, _id: comment.id, _pin: pin });
    if (error) return void toast.error(errMessage(error, tr("Couldn't pin that comment")));
    setComments((prev) => prev.map((c) => ({ ...c, pinned_at: c.id === comment.id && pin ? new Date().toISOString() : pin || c.id === comment.id ? null : c.pinned_at })));
  };

  if (!isOpen) return null;

  const topLevel = comments.filter((c) => !c.parent_id).sort((a, b) => Number(!!b.pinned_at) - Number(!!a.pinned_at));
  const repliesFor = (id: string) => comments.filter((c) => c.parent_id === id);

  const renderComment = (comment: Comment, isReply: boolean) => {
    const author = comment.profiles;
    return (
      <div key={comment.id} className="flex gap-2">
        {author ? (
          <Link to={`/profile/${author.id}`}>
            <Avatar className={isReply ? "h-6 w-6" : "h-7 w-7"}>
              <AvatarImage src={author.avatar_url || undefined} />
              <AvatarFallback className="text-xs">{author.username[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
          </Link>
        ) : (
          <Avatar className={isReply ? "h-6 w-6" : "h-7 w-7"}><AvatarFallback className="text-xs">?</AvatarFallback></Avatar>
        )}
        <div className="flex-1 min-w-0">
          {comment.pinned_at && <p className="mb-0.5 flex items-center gap-1 px-2 text-[11px] text-muted-foreground"><Pin className="h-3 w-3" />{tr("Pinned")}</p>}
          <div className="inline-block max-w-full rounded-2xl bg-white/[0.06] px-3 py-1.5">
            {author && (
              <Link to={`/profile/${author.id}`} className="block text-xs font-semibold hover:underline">
                {author.username}
              </Link>
            )}
            {editing?.id === comment.id ? (
              <span className="flex flex-col gap-2 py-1">
                <Textarea autoFocus value={editing.text} onChange={(e) => setEditing({ id: comment.id, text: e.target.value })} maxLength={2000} rows={2} aria-label={tr("Edit comment")} className="min-w-[220px] text-sm" />
                <span className="flex gap-2">
                  <Button size="sm" className="h-7" disabled={saving || !editing.text.trim()} onClick={() => void saveEdit()}>{tr("Save")}</Button>
                  <Button size="sm" variant="ghost" className="h-7" onClick={() => setEditing(null)}>{tr("Cancel")}</Button>
                </span>
              </span>
            ) : <p className="text-sm whitespace-pre-wrap break-words">{comment.text}</p>}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 whitespace-nowrap px-2 text-[11px] text-muted-foreground">
            <span>{formatDistanceToNow(new Date(comment.created_at), { addSuffix: true })}{comment.edited_at && tr(" · edited")}</span>
            {(type === "comment" || type === "reel_comment") && <CommentReaction type={type} id={comment.id} userId={user?.id} initial={comment.reactions} />}
            {user && threaded && mayComment && (
              <button type="button" onClick={() => startReply(comment)} className="font-semibold hover:text-foreground">
                {tr("Reply")}
              </button>
            )}
            {user?.id === comment.user_id && editing?.id !== comment.id && (
              <button type="button" onClick={() => setEditing({ id: comment.id, text: comment.text })} className="flex items-center gap-1 font-semibold hover:text-foreground"><Pencil className="h-3 w-3" />{tr("Edit")}</button>
            )}
            {mine && threaded && !isReply && (
              <button type="button" onClick={() => void togglePin(comment)} className="flex items-center gap-1 font-semibold hover:text-foreground">
                {comment.pinned_at ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}{comment.pinned_at ? tr("Unpin") : tr("Pin")}
              </button>
            )}
            <ReportButton type={type} id={comment.id} ownerId={comment.user_id} className="hover:text-foreground">{tr("Report")}</ReportButton>
          </div>
        </div>
        {(user?.id === comment.user_id || canModerate) && (
          <button onClick={() => void handleDelete(comment.id)} aria-label={tr("Delete comment")} className="self-start pt-2 text-muted-foreground hover:text-destructive">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="border-t border-border px-4 py-3 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">{tr("Comments")}</p>
        <button onClick={onClose} className="text-xs text-muted-foreground hover:text-foreground">{tr("Hide")}</button>
      </div>

      {loading && comments.length === 0 ? (
        <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="space-y-3 max-h-80 overflow-y-auto">
          {topLevel.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-2">{tr("No comments yet")}</p>
          )}
          {topLevel.map((comment) => {
            const replies = repliesFor(comment.id);
            const isExpanded = expanded.has(comment.id);
            const visibleReplies = isExpanded ? replies : replies.slice(-COLLAPSED_REPLY_COUNT);
            const hiddenCount = replies.length - visibleReplies.length;
            return (
              <div key={comment.id} className="space-y-2">
                {renderComment(comment, false)}
                {replies.length > 0 && (
                  <div className="ms-9 space-y-2 border-s border-white/10 ps-3">
                    {hiddenCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setExpanded((prev) => new Set(prev).add(comment.id))}
                        className="text-xs font-semibold text-muted-foreground hover:text-foreground"
                      >
                        {hiddenCount === 1 ? tr("View {hiddenCount} more reply", { hiddenCount }) : tr("View {hiddenCount} more replies", { hiddenCount })}
                      </button>
                    )}
                    {visibleReplies.map((reply) => renderComment(reply, true))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {user && !mayComment && CLOSED[commentsFrom] && <p className="text-center text-xs text-muted-foreground">{CLOSED[commentsFrom]}</p>}
      {user && mayComment && (
        <div className="space-y-1.5">
          {replyingTo && (
            <div className="flex items-center justify-between rounded-md bg-white/[0.04] px-2 py-1 text-xs text-muted-foreground">
              <span>{trRich("Replying to <b>{name}</b>", { b: (t) => <span className="font-semibold text-foreground">{t}</span> }, { name: replyingTo.profiles?.username ?? "…" })}</span>
              <button type="button" onClick={() => setReplyingTo(null)} aria-label={tr("Cancel reply")} className="hover:text-foreground">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div className="flex gap-2">
            <Input
              ref={inputRef}
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSubmit();
                if (e.key === "Escape" && replyingTo) setReplyingTo(null);
              }}
              placeholder={replyingTo ? tr("Write a reply...") : tr("Add a comment...")}
              maxLength={2000}
              className="flex-1 h-9 text-sm"
            />
            <Button onClick={() => void handleSubmit()} disabled={submitting || !newComment.trim()} size="icon" className="h-9 w-9" aria-label={replyingTo ? tr("Send reply") : tr("Send comment")}>
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
