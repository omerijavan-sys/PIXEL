import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Send, Trash2, Loader2, X } from "lucide-react";
import { ReportButton } from "@/components/ReportDialog";
import { toast } from "sonner";
import { CommentReaction, type Reaction } from "@/components/CommentReaction";
import { db } from "@/lib/db";
import { formatDistanceToNow } from "date-fns";
import { Link } from "react-router-dom";
import { tr, trRich } from "@/lib/i18n";

interface Comment {
  id: string;
  text: string;
  user_id: string;
  parent_id: string | null;
  created_at: string;
  reactions: Reaction[];
  profiles: {
    id: string;
    username: string;
    avatar_url: string | null;
  } | null;
}

export type CommentTargetType = "post" | "reel";

interface CommentsSectionProps {
  /** Posts and reels keep their comments in separate tables. */
  targetType: CommentTargetType;
  targetId: string;
  isOpen: boolean;
  onClose: () => void;
  onCountChange?: (n: number) => void;
}

const COLLAPSED_REPLY_COUNT = 2;
const COMMENT_COLUMNS = "id, text, user_id, parent_id, created_at, profiles:user_id(id, username, avatar_url)";

export const CommentsSection = ({ targetType, targetId, isOpen, onClose, onCountChange }: CommentsSectionProps) => {
  const { user } = useAuth();
  const [comments, setComments] = useState<Comment[]>([]);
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
      const { data, error } =
        targetType === "reel"
          ? await db
              .from("reel_comments")
              .select(`${COMMENT_COLUMNS}, reactions:reel_comment_reactions(user_id, reaction)`)
              .eq("reel_id", targetId)
              .order("created_at", { ascending: true })
          : await db
              .from("comments")
              .select(`${COMMENT_COLUMNS}, reactions:comment_reactions(user_id, reaction)`)
              .eq("post_id", targetId)
              .order("created_at", { ascending: true });
      if (error) throw error;
      const list = ((data ?? []) as unknown as Comment[]).map((comment) => ({ ...comment, reactions: comment.reactions ?? [] }));
      setComments(list);
      onCountChangeRef.current?.(list.length);
    } catch {
      toast.error(tr("Failed to load comments"));
    } finally {
      setLoading(false);
    }
  }, [targetType, targetId]);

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
        parent_id: replyingTo ? replyingTo.parent_id ?? replyingTo.id : null,
      };
      const { error } =
        targetType === "reel"
          ? await supabase.from("reel_comments").insert({ ...comment, reel_id: targetId })
          : await supabase.from("comments").insert({ ...comment, post_id: targetId });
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
      const { error } = await supabase
        .from(targetType === "reel" ? "reel_comments" : "comments")
        .delete()
        .eq("id", commentId);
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

  if (!isOpen) return null;

  const topLevel = comments.filter((c) => !c.parent_id);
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
          <div className="inline-block max-w-full rounded-2xl bg-white/[0.06] px-3 py-1.5">
            {author && (
              <Link to={`/profile/${author.id}`} className="block text-xs font-semibold hover:underline">
                {author.username}
              </Link>
            )}
            <p className="text-sm whitespace-pre-wrap break-words">{comment.text}</p>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 whitespace-nowrap px-2 text-[11px] text-muted-foreground">
            <span>{formatDistanceToNow(new Date(comment.created_at), { addSuffix: true })}</span>
            <CommentReaction type={targetType === "reel" ? "reel_comment" : "comment"} id={comment.id} userId={user?.id} initial={comment.reactions} />
            {user && (
              <button type="button" onClick={() => startReply(comment)} className="font-semibold hover:text-foreground">
                {tr("Reply")}
              </button>
            )}
            <ReportButton type={targetType === "reel" ? "reel_comment" : "comment"} id={comment.id} ownerId={comment.user_id} className="hover:text-foreground">{tr("Report")}</ReportButton>
          </div>
        </div>
        {user?.id === comment.user_id && (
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
                  <div className="ml-9 space-y-2 border-l border-white/10 pl-3">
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

      {user && (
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
