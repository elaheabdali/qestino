import { notFound } from "next/navigation";

/**
 * Catch-all inside the locale segment (Phase 9, the documented
 * next-intl pattern): without it, an unmatched path like /fa/typo
 * falls back to the ROOT not-found instead of the branded,
 * localized [locale]/not-found.tsx. This page never renders — it
 * only forwards to the not-found boundary.
 */
export default function CatchAllPage() {
  notFound();
}
