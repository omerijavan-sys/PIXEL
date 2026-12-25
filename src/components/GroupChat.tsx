import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ArrowLeft, Bell, BellOff, Loader2, Mic, Phone, Pin, Plus, Search, Send, Timer, Users, Video, X, Forward, MoreHorizontal } from "lucide-react";
import { AttachMenu, GroupFace, NoticeLine, PinnedBar, TimerDialog } from "@/components/ChatExtras";
import { ChatPoll, PollDialog } from "@/components/ChatPoll";
import { ChatSearch } from "@/components/ChatSearch";
import { ForwardDialog } from "@/components/ForwardDialog";
import { useThread } from "@/hooks/useThread";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { GroupPeople, PeoplePicker } from "@/components/GroupPeople";
import { db, errMessage } from "@/lib/db";
import { useChatGroups, type ChatGroup } from "@/lib/chat-groups";
import { DOCUMENT_TYPES, canEdit, isNotice, messagePreview, readPoll, timerName } from "@/lib/messages";
import { useGroupInvites, type GroupInvite } from "@/lib/group-invites";
import { useGroupCall } from "@/contexts/GroupCallContext";
import { useGroupCalls, type CallType } from "@/lib/group-calls";
import { useChatMedia } from "@/hooks/useChatMedia";
import { GifPicker } from "@/components/GifPicker";
import { MessageContent, keepAtEnd } from "@/components/MessageContent";
import { EditBar, ReplyBar, ReplyQuote } from "@/components/ReplyQuote";
import { deleteMyContent } from "@/lib/delete-content";
import { ReportButton } from "@/components/ReportDialog";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { tr } from "@/lib/i18n";

interface GroupMessage {
  id: string;
  group_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  reply_to?: string | null;
  edited_at?: string | null;
  forwarded?: boolean;
  pinned_at?: string | null;
  voted_at?: string | null;
  expires_at?: string | null;
}

interface Profile {
  id: string;
  username: string;
  avatar_url: string | null;
}

export const GroupChat = ({ onBack }: { onBack: () => void }) => {
  const { user } = useAuth();
  const { data: groups = [], isError: failed, isPending, isFetching, isFetchedAfterMount, refetch: refetchGroups } = useChatGroups(user?.id);
  const { data: calls = [], refetch: refetchCalls } = useGroupCalls(user?.id);
  const groupCall = useGroupCall();
  // The open group is in the address, so notifications can link to it and the phone's back button leaves it.
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedGroup = searchParams.get("group");
  const setSelectedGroup = useCallback((id: string | null) => setSearchParams(id ? { group: id } : { groups: "1" }, { replace: !id }), [setSearchParams]);
  const openGroup = useRef(selectedGroup);
  openGroup.current = selectedGroup;
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [messageText, setMessageText] = useState("");
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [editing, setEditing] = useState<GroupMessage | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const documentInput = useRef<HTMLInputElement>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  /** Forgets the edit in progress, of any message or of one that has gone. */
  const stopEditing = useCallback((id?: string) => {
    if (!editingRef.current || (id && editingRef.current.id !== id)) return;
    setEditing(null);
    setMessageText("");
  }, []);
  useEffect(() => { setReplyTo(null); stopEditing(); }, [selectedGroup, stopEditing]);
  const [showCreate, setShowCreate] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [muting, setMuting] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const { data: invites = [], refetch: refetchInvites } = useGroupInvites(user?.id);
  const [searching, setSearching] = useState(false);
  const [forwarding, setForwarding] = useState<string | null>(null);
  useEffect(() => { setSearching(false); setForwarding(null); }, [selectedGroup]);
  const { earlier, loadNewest, loadEarlier, search, goTo, answeredBy, pinned, checkPinned } = useThread<GroupMessage>({
    chat: selectedGroup, messages, setMessages,
    query: (group) => db.from("group_messages").select("*").eq("group_id", group).order("created_at", { ascending: false }),
  });
  const showEarlier = (back?: string) => (back ? goTo(back) : loadEarlier()).catch((error: unknown) => {
    console.error("[groups] Could not load earlier messages", error);
    toast.error(tr("Couldn't load earlier messages"));
  });

  const { data: profiles } = useQuery({
    queryKey: ["all-profiles"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, username, avatar_url").neq("id", user?.id || "").eq("is_deactivated", false);
      return (data || []) as Profile[];
    },
    enabled: !!user,
  });

  // A link to a group you have left, or were never in.
  const missing = !!selectedGroup && isFetchedAfterMount && !isFetching && !failed && !groups.some((group) => group.id === selectedGroup);
  useEffect(() => {
    if (!missing) return;
    toast.error(tr("You're not in that group any more"));
    setSelectedGroup(null);
  }, [missing, setSelectedGroup]);

  // Open and on screen counts as read.
  const markRead = useCallback(async (groupId: string) => {
    if (document.visibilityState !== "visible") return;
    const { error } = await db.rpc("read_chat_group", { _group: groupId });
    if (error) console.error("[groups] Could not mark as read", error);
    void refetchGroups();
  }, [refetchGroups]);

  const toggleMute = async (group: ChatGroup) => {
    setMuting(true);
    const { error } = await db.rpc("mute_chat_group", { _group: group.id, _muted: !group.muted });
    if (error) toast.error(errMessage(error, tr("That didn't work. Try again.")));
    else toast.success(group.muted ? tr("You'll get notifications from this group") : tr("Muted. You won't get notifications from this group"));
    await refetchGroups();
    setMuting(false);
  };

  const answerInvite = async (invite: GroupInvite, accept: boolean) => {
    setAnswering(true);
    const { error } = await db.rpc("answer_group_invite", { _group: invite.group_id, _accept: accept });
    if (error) toast.error(errMessage(error, tr("That didn't work. Try again.")));
    await Promise.all([refetchInvites(), refetchGroups()]);
    setAnswering(false);
    if (error) return;
    if (accept) setSelectedGroup(invite.group_id);
    else toast.success(tr("Invite declined"));
  };

  const dropMessage = (id: string) => {
    checkPinned({ id });
    setMessages(prev => prev.filter(m => m.id !== id));
    setReplyTo(current => current?.id === id ? null : current);
    stopEditing(id);
  };

  const applyUpdate = (next: Partial<GroupMessage> & { id: string }) => setMessages(prev => prev.map(m => m.id === next.id ? { ...m, ...next } : m));

  useEffect(() => {
    if (!selectedGroup) return setMessages([]);
    void loadNewest(selectedGroup).catch((error: unknown) => {
      console.error("[groups] Could not load the chat", error);
      toast.error(tr("Couldn't load this chat"));
    });
    void markRead(selectedGroup);
    const seen = () => void markRead(selectedGroup);
    document.addEventListener("visibilitychange", seen);
    const channel = supabase
      .channel("group-" + selectedGroup)
      .on("postgres_changes", { event: "INSERT", schema: "pixel", table: "group_messages", filter: `group_id=eq.${selectedGroup}` }, (payload) => {
        const incoming = payload.new as GroupMessage;
        setMessages(prev => prev.some(m => m.id === incoming.id) ? prev : [...prev, incoming]);
        if (incoming.sender_id !== user?.id) seen();
        else if (isNotice(incoming.content)) void refetchGroups();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "pixel", table: "group_messages", filter: `group_id=eq.${selectedGroup}` }, ({ new: next }) => { applyUpdate(next as GroupMessage); checkPinned(next as GroupMessage); })
      .on("postgres_changes", { event: "DELETE", schema: "pixel", table: "group_messages" }, ({ old }) => dropMessage((old as { id: string }).id))
      .subscribe();
    return () => { document.removeEventListener("visibilitychange", seen); supabase.removeChannel(channel); };
  }, [selectedGroup, markRead, user?.id, loadNewest, checkPinned, refetchGroups]);

  const createGroup = async () => {
    if (!groupName.trim() || !user || creating) return;
    setCreating(true);
    const { data, error } = await db.rpc("create_chat_group", { _name: groupName, _people: selectedMembers });
    if (error) {
      console.error("[groups] Could not create", error);
      toast.error(errMessage(error, tr("Couldn't create the group. Try again.")));
    } else {
      toast.success(selectedMembers.length ? tr("Group created and invites sent") : tr("Group created"));
      setShowCreate(false);
      setGroupName("");
      setSelectedMembers([]);
      await refetchGroups();
      setSelectedGroup(data as string);
    }
    setCreating(false);
  };

  const sending = useRef(false);
  const insertMessage = async (content: string) => {
    if (!selectedGroup || !user) return false;
    const { data: sent, error } = await supabase.from("group_messages").insert({ group_id: selectedGroup, sender_id: user.id, content, reply_to: replyTo?.id ?? null }).select().single();
    if (error) {
      console.error("[groups] Could not send", error);
      toast.error(tr("Couldn't send your message. Try again."));
      return false;
    }
    setReplyTo(null);
    // A voice note or photo can finish sending after you have opened another group.
    if (openGroup.current === sent.group_id) setMessages(prev => prev.some(m => m.id === sent.id) ? prev : [...prev, sent]);
    return true;
  };
  const { uploading, isRecording, recordingTime, handleFileSelect, handleDocument, startRecording, stopRecording, cancelRecording } = useChatMedia(user?.id, insertMessage);
  const startEditing = (message: GroupMessage) => { setReplyTo(null); setEditing(message); setMessageText(message.content); };

  const sendMessage = async () => {
    const text = messageText;
    if (!text.trim() || sending.current) return;
    sending.current = true;
    if (editing) {
      const { data, error } = await db.rpc("edit_message", { _type: "group_message", _id: editing.id, _text: text });
      if (error) {
        console.error("[groups] Could not edit", error);
        toast.error(errMessage(error, tr("Couldn't change your message. Try again.")));
      } else {
        applyUpdate({ id: editing.id, content: text, edited_at: data as string });
        stopEditing();
      }
    } else {
      setMessageText("");
      if (!await insertMessage(text)) setMessageText(text);
    }
    sending.current = false;
  };

  const unsend = async (id: string) => {
    if (!window.confirm(tr("Unsend this message? It disappears for everyone, but some may have already read it."))) return;
    try {
      await deleteMyContent("group_message", id);
      dropMessage(id);
    } catch (error) {
      console.error("[groups] Could not unsend", error);
      toast.error(tr("Couldn't unsend that message. Try again."));
    }
  };

  const pin = async (id: string, on: boolean) => {
    const { error } = await db.rpc("pin_chat_message", { _type: "group_message", _id: id, _pinned: on });
    if (error) {
      console.error("[groups] Could not pin", error);
      return void toast.error(errMessage(error, tr("That didn't work. Try again.")));
    }
    applyUpdate({ id, pinned_at: on ? new Date().toISOString() : null });
    checkPinned({ id, pinned_at: "changed" });
  };

  const getSenderName = (senderId: string) => {
    if (senderId === user?.id) return tr("You");
    return profiles?.find(p => p.id === senderId)?.username || tr("Unknown");
  };

  if (selectedGroup) {
    const group = groups.find(g => g.id === selectedGroup);
    const call = calls.find(c => c.group_id === selectedGroup);
    const inCall = groupCall.groupId === selectedGroup;
    const startCall = async (type: CallType) => {
      if (!group) return;
      const { data } = await refetchCalls(); // someone may have just started one
      const running = data?.find(c => c.group_id === group.id);
      groupCall.join({ groupId: group.id, name: group.name, type: running?.call_type ?? type }, !running);
    };
    return (
      <div className="h-full flex flex-col">
        <div className="p-3 border-b border-border flex items-center gap-1 sm:gap-3 shrink-0">
          <Button variant="ghost" size="icon" className="shrink-0" aria-label={tr("Back to groups")} onClick={() => { setSelectedGroup(null); void refetchGroups(); }}><ArrowLeft className="h-5 w-5" /></Button>
          <button type="button" disabled={!group} aria-label={tr("About {name}", { name: group?.name ?? "" })} className="flex min-w-0 flex-1 items-center gap-2 text-start sm:gap-3" onClick={() => setShowPeople(true)}>
            <GroupFace url={group?.avatar_url} className="h-9 w-9" />
            <span className="min-w-0"><h3 className="truncate font-semibold">{group?.name}</h3>
              {!!group?.disappear_after && <span className="flex items-center gap-1 text-[11px] text-muted-foreground"><Timer className="h-3 w-3 shrink-0" /><span className="truncate">{timerName(group.disappear_after)}</span></span>}</span>
          </button>
          {group && !call && !inCall && <>
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={tr("Start voice call")} title={tr("Start voice call")} onClick={() => void startCall("audio")}><Phone className="h-5 w-5" /></Button>
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={tr("Start video call")} title={tr("Start video call")} onClick={() => void startCall("video")}><Video className="h-5 w-5" /></Button>
          </>}
          {group?.muted && <BellOff className="h-4 w-4 shrink-0 text-muted-foreground" aria-label={tr("Muted")} />}
          <Button variant="outline" size="sm" className="hidden shrink-0 sm:inline-flex" aria-label={tr("People")} onClick={() => setShowPeople(true)}><Users className="me-1.5 h-4 w-4" />{tr("People")}</Button>
          {group && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={tr("More conversation options")}><MoreHorizontal className="h-5 w-5" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[200px] border-white/10 bg-[#15131a] text-zinc-100">
              <DropdownMenuItem onSelect={() => setSearching(true)}><Search className="me-2 h-4 w-4" />{tr("Search in chat")}</DropdownMenuItem>
              <DropdownMenuItem disabled={muting} onSelect={() => void toggleMute(group)}>
                {group.muted ? <Bell className="me-2 h-4 w-4" /> : <BellOff className="me-2 h-4 w-4" />}{group.muted ? tr("Turn on notifications") : tr("Mute notifications")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setShowPeople(true)}><Users className="me-2 h-4 w-4" />{tr("Group details and people")}</DropdownMenuItem>
              {group.owner && <DropdownMenuItem onSelect={() => setTimerOpen(true)}><Timer className="me-2 h-4 w-4" />{tr("Disappearing messages")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
        {group && call && !inCall && (
          <div className="flex shrink-0 items-center gap-3 border-b border-fuchsia-300/20 bg-fuchsia-500/10 px-4 py-2.5">
            {call.call_type === "video" ? <Video className="h-5 w-5 shrink-0 text-fuchsia-300" /> : <Phone className="h-5 w-5 shrink-0 text-fuchsia-300" />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{call.call_type === "video" ? tr("Video call") : tr("Voice call")}</p>
              <p className="truncate text-xs text-muted-foreground">{call.people === 1 ? tr("{people} person · started by @{started_by}", { people: call.people, started_by: call.started_by }) : tr("{people} people · started by @{started_by}", { people: call.people, started_by: call.started_by })}</p>
            </div>
            <Button size="sm" onClick={() => groupCall.join({ groupId: group.id, name: group.name, type: call.call_type })}>{tr("Join")}</Button>
          </div>
        )}
        {group && <GroupPeople group={group} onChanged={() => void refetchGroups()} everyone={profiles ?? []} open={showPeople} onOpenChange={setShowPeople}
          onLeft={() => { setShowPeople(false); setSelectedGroup(null); void refetchGroups(); }} />}
        {group && <TimerDialog open={timerOpen} onOpenChange={setTimerOpen} group={group.id} current={group.disappear_after ?? 0} onSaved={() => void refetchGroups()} />}
        <PollDialog key={selectedGroup} open={pollOpen} onOpenChange={setPollOpen} onSend={insertMessage} />
        {searching && <ChatSearch search={search} nameOf={getSenderName} onPick={(message) => showEarlier(message.id)} onClose={() => setSearching(false)} />}
        <PinnedBar key={`pins-${selectedGroup}`} pinned={pinned} onGo={(id) => void showEarlier(id)} onUnpin={group?.owner ? (id) => void pin(id, false) : undefined} />
        <ForwardDialog content={forwarding} userId={user?.id} onClose={() => setForwarding(null)} />
        <div data-thread onLoadCapture={keepAtEnd} className="flex-1 overflow-y-auto p-4 space-y-3">
          {earlier !== "no" && <button type="button" disabled={earlier === "loading"} onClick={() => void showEarlier()} className="mx-auto flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-4 py-1.5 text-xs text-zinc-300 hover:bg-white/10">
            {earlier === "loading" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{tr("Show earlier messages")}
          </button>}
          {messages.map(msg => isNotice(msg.content) ? <NoticeLine key={msg.id} id={msg.id} content={msg.content} name={msg.sender_id === user?.id ? tr("you##by") : getSenderName(msg.sender_id)} /> : (
            <div key={msg.id} data-message={msg.id} className={`flex ${msg.sender_id === user?.id ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[75%] rounded-2xl px-4 py-2 ${msg.sender_id === user?.id ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
                {msg.sender_id !== user?.id && <p className="text-[10px] font-semibold text-accent mb-0.5">{getSenderName(msg.sender_id)}</p>}
                {msg.forwarded && <p className="mb-1 flex items-center gap-1 text-[11px] italic opacity-70"><Forward className="h-3 w-3" />{tr("Forwarded")}</p>}
                {msg.reply_to && (() => {
                  const answered = answeredBy(msg);
                  return answered !== undefined && <ReplyQuote name={answered && getSenderName(answered.sender_id)} content={answered?.content} onGo={() => void showEarlier(msg.reply_to!)} />;
                })()}
                {readPoll(msg.content) ? <ChatPoll type="group_message" message={msg} userId={user?.id} nameOf={getSenderName} /> : <MessageContent content={msg.content} own={msg.sender_id === user?.id} />}
                <p className="text-[10px] opacity-60 mt-1 flex flex-wrap items-center gap-x-2">
                  {new Date(msg.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  {msg.edited_at && <span>{tr("Edited")}</span>}
                  {msg.pinned_at && <Pin className="h-3 w-3" aria-label={tr("Pinned")} />}
                  {msg.expires_at && <Timer className="h-3 w-3" aria-label={tr("Disappears")} />}
                  <button type="button" className="py-1 hover:underline" onClick={() => { if (editing) stopEditing(); setReplyTo(msg); }}>{tr("Reply")}</button>
                  <button type="button" className="py-1 hover:underline" onClick={() => setForwarding(msg.content)}>{tr("Forward##button")}</button>
                  {group?.owner && <button type="button" className="py-1 hover:underline" onClick={() => void pin(msg.id, !msg.pinned_at)}>{msg.pinned_at ? tr("Unpin") : tr("Pin")}</button>}
                  {msg.sender_id === user?.id && canEdit(msg) && <button type="button" className="py-1 hover:underline" onClick={() => startEditing(msg)}>{tr("Edit")}</button>}
                  {msg.sender_id === user?.id && <button type="button" className="py-1 hover:underline" onClick={() => void unsend(msg.id)}>{tr("Unsend")}</button>}
                  <ReportButton type="group_message" id={msg.id} ownerId={msg.sender_id} className="hover:underline">{tr("Report")}</ReportButton>
                </p>
              </div>
            </div>
          ))}
        </div>
        <div className="p-3 border-t border-border shrink-0">
          {replyTo && <ReplyBar name={replyTo.sender_id === user?.id ? "yourself" : getSenderName(replyTo.sender_id)} content={replyTo.content} onCancel={() => setReplyTo(null)} />}
          {editing && <EditBar content={editing.content} onCancel={() => stopEditing()} />}
          {isRecording ? (
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon" aria-label={tr("Cancel recording")} onClick={cancelRecording}><X className="h-5 w-5" /></Button>
              <span className="flex flex-1 items-center gap-2 text-sm"><span className="h-3 w-3 animate-pulse rounded-full bg-rose-500" />{tr("Recording... {recordingTime}s", { recordingTime })}</span>
              <Button size="icon" aria-label={tr("Send voice message")} onClick={stopRecording}><Send className="h-5 w-5" /></Button>
            </div>
          ) : (
            <div className="flex items-center gap-1">
              {!editing && <>
                <AttachMenu busy={uploading} onMedia={() => fileInput.current?.click()} onDocument={() => documentInput.current?.click()} onPoll={() => setPollOpen(true)} />
                <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-[10px] font-semibold" aria-label={tr("GIF")} onClick={() => setGifOpen(true)}>{tr("GIF")}</Button>
                <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" disabled={uploading} aria-label={tr("Record voice message")} onClick={() => void startRecording()}><Mic className="h-4 w-4" /></Button>
              </>}
              <Input value={messageText} onChange={e => setMessageText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void sendMessage(); }} placeholder={tr("Type a message...")} aria-label={tr("Type a message")} className="min-w-0 flex-1" />
              <Button onClick={() => void sendMessage()} size="icon" className="shrink-0" disabled={!messageText.trim()} aria-label={editing ? tr("Save changes") : tr("Send message")}><Send className="h-5 w-5" /></Button>
            </div>
          )}
          <input ref={fileInput} type="file" accept="image/*,video/*" className="hidden" onChange={e => void handleFileSelect(e)} />
          <input ref={documentInput} type="file" accept={DOCUMENT_TYPES.map(type => `.${type}`).join(",")} aria-label={tr("Document")} className="hidden" onChange={e => void handleDocument(e)} />
          <GifPicker open={gifOpen} onOpenChange={setGifOpen} onPick={url => void insertMessage(`[gif]${url}`)} />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="p-3 border-b border-border flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" aria-label={tr("Back to messages")} onClick={onBack}><ArrowLeft className="h-5 w-5" /></Button>
          <h3 className="font-semibold">{tr("Group chats")}</h3>
        </div>
        <Button size="sm" onClick={() => setShowCreate(true)}><Plus className="h-4 w-4 me-1" /> {tr("New")}</Button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {invites.map((invite) => (
          <div key={invite.group_id} className="m-3 rounded-xl border border-fuchsia-300/20 bg-fuchsia-500/10 p-3">
            <div className="flex items-center gap-3">
              <Avatar className="h-10 w-10"><AvatarImage src={invite.from_avatar ?? undefined} alt="" className="object-cover" /><AvatarFallback>{invite.from_username[0]?.toUpperCase()}</AvatarFallback></Avatar>
              <div className="min-w-0"><p className="break-words text-sm font-medium">{invite.name}</p>
                <p className="text-xs text-muted-foreground"><Link to={`/profile/${invite.from_id}`} className="underline">&lrm;@{invite.from_username}</Link> {invite.members === 1 ? tr("invited you · {members} person", { members: invite.members }) : tr("invited you · {members} people", { members: invite.members })}</p></div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button size="sm" variant="outline" disabled={answering} onClick={() => void answerInvite(invite, false)}>{tr("Decline")}</Button>
              <Button size="sm" disabled={answering} onClick={() => void answerInvite(invite, true)}>{tr("Join")}</Button>
            </div>
          </div>
        ))}
        {failed && <p className="py-12 text-center text-sm text-muted-foreground">{tr("Couldn't load your groups.")} <button type="button" className="underline" onClick={() => void refetchGroups()}>{tr("Try again")}</button></p>}
        {isPending && <Loader2 className="mx-auto my-12 h-6 w-6 animate-spin" aria-label={tr("Loading")} />}
        {!failed && !isPending && groups.length === 0 && invites.length === 0 && <p className="text-center text-muted-foreground text-sm py-12">{tr("No groups yet. Create one!")}</p>}
        {groups.map(group => (
          <button type="button" key={group.id} onClick={() => setSelectedGroup(group.id)} className="w-full p-4 text-start hover:bg-accent/10 transition-colors flex items-center gap-3">
            <GroupFace url={group.avatar_url} />
            <div className="min-w-0 flex-1">
              <p className={`truncate text-sm ${group.unread ? "font-bold" : "font-medium"}`}>{group.name}</p>
              <p className={`truncate text-xs ${group.unread ? "text-foreground" : "text-muted-foreground"}`}>{group.last_message ? `${group.last_from ?? tr("Someone")}: ${messagePreview(group.last_message)}` : tr("No messages yet")}</p>
            </div>
            {calls.some(c => c.group_id === group.id) && <span className="flex shrink-0 items-center gap-1 rounded-full bg-fuchsia-500/15 px-2 py-1 text-[10px] font-semibold text-fuchsia-300"><Phone className="h-3 w-3" />{tr("Call on now")}</span>}
            {group.muted && <BellOff className="h-4 w-4 shrink-0 text-muted-foreground" aria-label={tr("Muted")} />}
            {group.unread > 0 && <span aria-label={tr("{unread} unread", { unread: group.unread })} className={`flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-bold text-white ${group.muted ? "bg-zinc-600" : "bg-fuchsia-500"}`}>{group.unread > 99 ? "99+" : group.unread}</span>}
          </button>
        ))}
      </div>

      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="glass max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{tr("New group chat")}</DialogTitle><DialogDescription>{tr("Everyone you pick gets an invite and chooses whether to join.")}</DialogDescription></DialogHeader>
          <div className="space-y-4">
            <Input value={groupName} onChange={e => setGroupName(e.target.value)} placeholder={tr("Group name")} aria-label={tr("Group name")} maxLength={60} />
            <PeoplePicker people={profiles ?? []} picked={selectedMembers} onChange={setSelectedMembers} />
            <Button className="w-full" onClick={createGroup} disabled={!groupName.trim() || creating}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : tr("Create group")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
