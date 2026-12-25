import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { Link2, MessageCircle, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CommentReaction } from "@/components/CommentReaction";
import { CommentsSection } from "@/components/CommentsSection";
import { PhotoCarousel } from "@/components/PhotoCarousel";
import { ProtectedImage } from "@/components/ProtectedMedia";
import { ReportButton } from "@/components/ReportDialog";
import { RichText } from "@/components/RichText";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { shareUrl } from "@/lib/app-url";
import { removeCommunityPost, type CommunityPostRow, type CommunityType } from "@/lib/community";
import { tr } from "@/lib/i18n";

/** A post in a group or on a Page, with its photos, reactions and comments. */
export function CommunityPostCard({ type, post, userId, avatar, heading, canModerate = false, open = false, onRemoved }: {
  type: CommunityType;
  post: CommunityPostRow;
  userId?: string;
  avatar: ReactNode;
  /** Who posted it, and where. */
  heading: ReactNode;
  /** Runs the group or Page. */
  canModerate?: boolean;
  open?: boolean;
  onRemoved: (id: string) => void;
}) {
  const [showComments, setShowComments] = useState(open);
  const [count, setCount] = useState(post.comments[0]?.count ?? 0);
  const authorId = post.user_id ?? post.author_id;
  const own = !!userId && authorId === userId;
  const path = `/${type === "group_post" ? "groups" : "pages"}/post/${post.id}`;

  const remove = async () => {
    if (!window.confirm(tr("Delete this post? This can't be undone."))) return;
    try { await removeCommunityPost(type, post.id, own); } catch (error) {
      console.error("[community] Could not remove post", error);
      return void toast.error(tr("Could not remove post."));
    }
    onRemoved(post.id);
  };
  const copyLink = async () => {
    const url = shareUrl(path);
    try { await navigator.clipboard.writeText(url); toast.success(tr("Link copied")); } catch { toast.info(url); }
  };

  return (
    <Card className="overflow-hidden">
      <div className="space-y-3 p-4">
        <div className="flex items-start gap-3">
          {avatar}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">{heading}</p>
            <Link to={path} className="text-xs text-muted-foreground hover:underline"><time dateTime={post.created_at} title={new Date(post.created_at).toLocaleString()}>{formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}</time></Link>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={tr("Post options")}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void copyLink()}><Link2 className="mr-2 h-4 w-4" />{tr("Copy link")}</DropdownMenuItem>
              {(own || canModerate) && <DropdownMenuItem className="text-destructive" onSelect={() => void remove()}><Trash2 className="mr-2 h-4 w-4" />{tr("Remove post")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {post.body && <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed"><RichText text={post.body} /></p>}
      </div>
      {post.photos?.length === 1 && <ProtectedImage src={post.photos[0]} bucket="posts" alt={tr("Photo with this post")} loading="lazy" className="max-h-[560px] w-full bg-black/40 object-contain" />}
      {!!post.photos && post.photos.length > 1 && <div className="relative aspect-square max-h-[560px] w-full bg-black/40"><PhotoCarousel photos={post.photos} alt={tr("Photo with this post")} /></div>}
      <div className="flex items-center gap-4 px-4 py-3 text-sm text-muted-foreground">
        <CommentReaction type={type} id={post.id} userId={userId} initial={post.reactions} />
        <button type="button" onClick={() => setShowComments((shown) => !shown)} aria-expanded={showComments} className="flex items-center gap-1.5 py-1 font-semibold hover:text-foreground"><MessageCircle className="h-4 w-4" />{count === 1 ? tr("{count} comment", { count }) : tr("{count} comments", { count })}</button>
        <span className="ml-auto text-xs"><ReportButton type={type} id={post.id} ownerId={authorId} /></span>
      </div>
      {showComments && <CommentsSection targetType={type} targetId={post.id} isOpen onClose={() => setShowComments(false)} onCountChange={setCount} canModerate={canModerate} />}
    </Card>
  );
}
