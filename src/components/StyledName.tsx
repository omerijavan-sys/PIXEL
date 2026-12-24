import { usePixelBadge } from "@/hooks/usePixelBadge";
import { SHOP_ITEMS } from "@/lib/shop";

/** A name in the colour its owner wears. Names with emoji stay plain, because coloured text would hide the emoji. */
export function StyledName({ userId, name, className = "" }: { userId: string; name: string; className?: string }) {
  const style = usePixelBadge(userId)?.name_style;
  const coloured = style && SHOP_ITEMS[style] && !/\p{Extended_Pictographic}/u.test(name);
  return <span className={`${coloured ? `name-colour ${style}` : ""} ${className}`}>{name}</span>;
}
