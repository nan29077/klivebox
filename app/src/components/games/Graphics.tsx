import {
  Camera,
  Coffee,
  Flower2,
  Gift,
  Glasses,
  Headphones,
  Shirt,
  ShoppingBag,
  Watch,
  Hash,
  MessageCircleQuestion,
  ChartColumn,
  Trophy,
  Zap,
  Heart,
  type LucideIcon,
} from "lucide-react";
import { tiles } from "@/lib/gameStudio";

const products = [Headphones, ShoppingBag, Camera, Coffee, Watch, Flower2, Shirt, Gift, Glasses];
const palette = [
  "#0050c8",
  "#b22c59",
  "#613fc8",
  "#9e4b09",
  "#066a64",
  "#cf366c",
  "#3262c6",
  "#b35613",
  "#4f487d",
];
export function ProductTile({ index, caption = false }: { index: number; caption?: boolean }) {
  const Icon = products[index];
  return (
    <i className="kbg-product" style={{ color: palette[index] }} title={tiles[index]}>
      <Icon aria-label={tiles[index]} size="1em" fill="currentColor" fillOpacity={0.13} strokeWidth={2.2} />
      {caption && <small>{tiles[index]}</small>}
    </i>
  );
}

const badges: Record<string, LucideIcon> = {
  QUIZ: MessageCircleQuestion,
  VOTE: ChartColumn,
  KEYWORD: Zap,
  NUMBER_GUESS: Hash,
  BOX_OPEN: Gift,
  GOAL_GAUGE: Heart,
  SEQUENTIAL: Trophy,
  BAG: ShoppingBag,
};
export function GameBadge({ type }: { type: string }) {
  const Icon = badges[type];
  if (!Icon) return null;
  return (
    <div className={"kbg-badge kbg-icon-" + type} aria-hidden>
      <Icon size="1em" strokeWidth={2.3} fill="white" fillOpacity={0.23} />
    </div>
  );
}
