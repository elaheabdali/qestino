import type { Product } from "@/server/store";

/**
 * Product visual resolution (Phase 8) — a pure decision, kept separate
 * from the component so it is unit-testable: a product renders its real
 * photo when it has one AND the image has not failed to load; anything
 * else falls back to the designed icon tile. A dead URL must never break
 * a card, so the error state always resolves to the icon.
 */
export type ProductVisual =
  | { kind: "image"; src: string }
  | { kind: "icon"; icon: string };

export function resolveProductVisual(
  product: Pick<Product, "imageUrl" | "icon">,
  imageFailed: boolean,
): ProductVisual {
  if (product.imageUrl && !imageFailed) return { kind: "image", src: product.imageUrl };
  return { kind: "icon", icon: product.icon };
}
