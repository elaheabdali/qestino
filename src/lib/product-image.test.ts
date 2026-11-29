import { describe, expect, it } from "vitest";
import { resolveProductVisual } from "./product-image";

const withImage = { icon: "smartphone", imageUrl: "https://images.unsplash.com/photo-x?auto=format&fit=crop&w=900&q=70" };
const withoutImage = { icon: "laptop", imageUrl: undefined };

describe("resolveProductVisual", () => {
  it("prefers the photo when the product has one and it has not failed", () => {
    expect(resolveProductVisual(withImage, false)).toEqual({ kind: "image", src: withImage.imageUrl });
  });

  it("falls back to the icon tile after an image load error", () => {
    expect(resolveProductVisual(withImage, true)).toEqual({ kind: "icon", icon: "smartphone" });
  });

  it("uses the icon tile when the product has no photo at all", () => {
    expect(resolveProductVisual(withoutImage, false)).toEqual({ kind: "icon", icon: "laptop" });
    expect(resolveProductVisual(withoutImage, true)).toEqual({ kind: "icon", icon: "laptop" });
  });
});
