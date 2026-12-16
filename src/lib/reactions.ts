export const POST_REACTIONS = [
  { key: "like", emoji: "👍", label: "Like", color: "text-sky-300" },
  { key: "love", emoji: "❤️", label: "Love", color: "text-rose-400" },
  { key: "haha", emoji: "😂", label: "Haha", color: "text-amber-300" },
  { key: "wow", emoji: "😮", label: "Wow", color: "text-amber-300" },
  { key: "sad", emoji: "😢", label: "Sad", color: "text-amber-300" },
  { key: "angry", emoji: "😡", label: "Angry", color: "text-orange-400" },
] as const;

export type PostReaction = (typeof POST_REACTIONS)[number]["key"];

export const getPostReaction = (key: string | null | undefined) =>
  POST_REACTIONS.find((reaction) => reaction.key === key) ?? POST_REACTIONS[0];

/** Reaction keys ordered by how often they were used, most first. */
export const topReactions = (reactions: { reaction?: string | null }[], limit = 3) => {
  const counts = new Map<string, number>();
  for (const { reaction } of reactions) {
    const key = getPostReaction(reaction).key;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key]) => getPostReaction(key));
};

export const MESSAGE_REACTIONS = ["❤️", "😂", "😮", "😢", "😡", "👍"] as const;

export const POST_AUDIENCES = [
  { key: "public", label: "Public", description: "Anyone who can see your profile" },
  { key: "friends", label: "Friends", description: "Only your PIXEL friends" },
  { key: "only_me", label: "Only me", description: "Only you" },
] as const;

export type PostAudience = (typeof POST_AUDIENCES)[number]["key"];
