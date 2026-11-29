import {
  CookingPot,
  Footprints,
  Handbag,
  Headphones,
  Laptop,
  Package,
  Refrigerator,
  Shirt,
  Smartphone,
  WashingMachine,
  Watch,
  type LucideIcon,
} from "lucide-react";

/**
 * Product visuals without external images: a designed gradient tile +
 * a Lucide icon per product. Gradients are composed from the theme
 * tokens (teal / navy / gold) so tiles follow light and dark themes.
 */
const ICONS: Record<string, LucideIcon> = {
  smartphone: Smartphone,
  laptop: Laptop,
  headphones: Headphones,
  watch: Watch,
  refrigerator: Refrigerator,
  washing: WashingMachine,
  cooking: CookingPot,
  jacket: Shirt,
  footprints: Footprints,
  handbag: Handbag,
};

const GRADIENTS = [
  "linear-gradient(135deg, var(--teal), var(--primary))",
  "linear-gradient(135deg, var(--primary), var(--teal))",
  "linear-gradient(135deg, var(--accent), var(--teal))",
];

export function ProductTile({ icon, seed, large, thumb }: { icon: string; seed: string; large?: boolean; thumb?: boolean }) {
  const Icon = ICONS[icon] ?? Package;
  const gradient = GRADIENTS[[...seed].reduce((a, c) => a + c.charCodeAt(0), 0) % GRADIENTS.length];
  if (thumb) {
    return (
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundImage: gradient }}
        aria-hidden
      >
        <Icon className="h-5 w-5 text-white/90" strokeWidth={1.5} />
      </span>
    );
  }
  return (
    <div
      className={`flex items-center justify-center rounded-2xl ${large ? "h-44" : "h-32"}`}
      style={{ backgroundImage: gradient }}
      aria-hidden
    >
      <Icon className={`${large ? "h-16 w-16" : "h-12 w-12"} text-white/90`} strokeWidth={1.25} />
    </div>
  );
}
