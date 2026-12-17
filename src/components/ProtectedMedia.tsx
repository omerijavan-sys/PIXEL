import { forwardRef } from "react";
import { BLANK_POSTER } from "@/lib/video-poster";
import { useStorageObjectUrl } from "@/hooks/useStorageObjectUrl";

type PrivateMediaBucket = "posts" | "reels";

export function ProtectedImage({
  src,
  bucket,
  alt,
  ...props
}: React.ImgHTMLAttributes<HTMLImageElement> & {
  src: string | null | undefined;
  bucket: PrivateMediaBucket;
}) {
  const { url } = useStorageObjectUrl(src, bucket);
  return <img {...props} src={url ?? undefined} alt={alt} />;
}

export const ProtectedVideo = forwardRef<HTMLVideoElement, React.VideoHTMLAttributes<HTMLVideoElement> & {
  src: string | null | undefined;
  bucket: PrivateMediaBucket;
}>(function ProtectedVideo({ src, bucket, ...props }, ref) {
  const { url } = useStorageObjectUrl(src, bucket);
  return <video ref={ref} poster={BLANK_POSTER} {...props} src={url ?? undefined} />;
});
