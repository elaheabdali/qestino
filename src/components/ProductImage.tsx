"use client";

import Image from "next/image";
import { useState } from "react";
import { ProductTile } from "@/components/ProductTile";
import { resolveProductVisual } from "@/lib/product-image";
import type { Product } from "@/server/store";

type ProductVisualSource = Pick<Product, "imageUrl" | "icon" | "id">;

/**
 * Product visual with a graceful photo → icon fallback (Phase 8).
 * - `card`: shop grid / showcase lead image, 4:3, zooms softly on hover
 *   (the parent link/card must carry the `group` class).
 * - `large`: product + order detail hero, same box as the old icon tile.
 * - `thumb`: 40px rounded thumbnail for order/installment rows.
 * If the photo errors (dead URL, blocked host), the component swaps to
 * the exact icon tile it replaces — the layout never breaks.
 */
export function ProductImage({
  product,
  alt,
  variant = "card",
}: {
  product: ProductVisualSource;
  alt: string;
  variant?: "card" | "large" | "thumb";
}) {
  const [failed, setFailed] = useState(false);
  const visual = resolveProductVisual(product, failed);

  if (variant === "thumb") {
    if (visual.kind === "icon") return <ProductTile icon={visual.icon} seed={product.id} thumb />;
    return (
      <span className="relative block h-10 w-10 shrink-0 overflow-hidden rounded-lg">
        <Image
          src={visual.src}
          alt={alt}
          fill
          sizes="40px"
          className="object-cover"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  const boxClass = variant === "large" ? "h-44" : "aspect-[4/3]";
  if (visual.kind === "icon") {
    return <ProductTile icon={visual.icon} seed={product.id} large={variant === "large"} />;
  }
  return (
    <div className={`relative overflow-hidden rounded-2xl ${boxClass}`}>
      <Image
        src={visual.src}
        alt={alt}
        fill
        sizes={
          variant === "large"
            ? "(max-width: 1024px) 100vw, 40vw"
            : "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
        }
        className="object-cover transition duration-300 ease-out group-hover:scale-105"
        onError={() => setFailed(true)}
      />
    </div>
  );
}
