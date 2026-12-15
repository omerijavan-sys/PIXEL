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

export function ProtectedVideo({
  src,
  bucket,
  ...props
}: React.VideoHTMLAttributes<HTMLVideoElement> & {
  src: string | null | undefined;
  bucket: PrivateMediaBucket;
}) {
  const { url } = useStorageObjectUrl(src, bucket);
  return <video {...props} src={url ?? undefined} />;
}
