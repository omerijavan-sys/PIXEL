/** A message in a few words, for lists, quotes and notifications. Photos, GIFs and voice notes are stored as "[kind]link". */
export function messagePreview(content: string) {
  const kind = content.match(/^\[(gif|image|video|voice)\]/)?.[1];
  return kind ? { gif: "GIF", image: "Photo", video: "Video", voice: "Voice message" }[kind]! : content;
}
