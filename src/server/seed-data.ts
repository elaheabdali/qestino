/**
 * Seed data shared by both DataStore implementations (Phase 7a).
 *
 * Lives in its own module so prisma-store.ts can import the values
 * without a runtime import cycle through store.ts (whose factory
 * lazily requires prisma-store.ts). Type-only imports are erased at
 * runtime, so referencing the domain types here is cycle-safe.
 */
import { SUBSCRIPTION_PERIOD_DAYS, addDays, type MerchantSubscription, type SubscriptionPlan } from "@/lib/subscriptions";
import type { Merchant, Product, User } from "./store";

export const SEED_MERCHANTS: Merchant[] = [
  { id: "m_digitech", ownerUserId: "u_merchant", nameFa: "دیجی‌تک", nameEn: "DigiTech", category: "electronics", commissionPercent: 4 },
  { id: "m_homeplus", ownerUserId: "u_merchant2", nameFa: "خانه‌پلاس", nameEn: "HomePlus", category: "home_appliances", commissionPercent: 5 },
  { id: "m_modino", ownerUserId: "u_merchant3", nameFa: "مدینو", nameEn: "Modino", category: "fashion", commissionPercent: 6 },
];

export const SEED_PRODUCTS: Product[] = [
  { id: "p_phone", merchantId: "m_digitech", nameFa: "گوشی هوشمند A۵۴", nameEn: "Smartphone A54", price: 32_500_000, icon: "smartphone", imageUrl: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=70", active: true },
  { id: "p_laptop", merchantId: "m_digitech", nameFa: "لپ‌تاپ ۱۴ اینچی پرو", nameEn: "Pro 14-inch Laptop", price: 58_900_000, icon: "laptop", imageUrl: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=70", active: true },
  { id: "p_headphones", merchantId: "m_digitech", nameFa: "هدفون بی‌سیم نویزگیر", nameEn: "Noise-Cancelling Wireless Headphones", price: 4_800_000, icon: "headphones", imageUrl: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=70", active: true },
  { id: "p_watch", merchantId: "m_digitech", nameFa: "ساعت هوشمند سری ۹", nameEn: "Smartwatch Series 9", price: 9_700_000, icon: "watch", imageUrl: "https://images.unsplash.com/photo-1579586337278-3befd40fd17a?auto=format&fit=crop&w=900&q=70", active: true },
  { id: "p_fridge", merchantId: "m_homeplus", nameFa: "یخچال فریزر ۲۸ فوت", nameEn: "28ft Refrigerator Freezer", price: 74_000_000, icon: "refrigerator", imageUrl: "https://images.unsplash.com/photo-1571175443880-49e1d25b2bc5?auto=format&fit=crop&w=900&q=70", active: true },
  { id: "p_washer", merchantId: "m_homeplus", nameFa: "ماشین لباسشویی ۹ کیلویی", nameEn: "9kg Washing Machine", price: 41_500_000, icon: "washing", imageUrl: "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1?auto=format&fit=crop&w=900&q=70", active: true },
  { id: "p_airfryer", merchantId: "m_homeplus", nameFa: "سرخ‌کن بدون روغن ۵ لیتری", nameEn: "5L Air Fryer", price: 6_300_000, icon: "cooking", imageUrl: "https://images.unsplash.com/photo-1695089028114-ce28248f0ab9?auto=format&fit=crop&w=900&q=70", active: true },
  { id: "p_jacket", merchantId: "m_modino", nameFa: "کاپشن چرم طبیعی", nameEn: "Genuine Leather Jacket", price: 5_900_000, icon: "jacket", imageUrl: "https://images.unsplash.com/photo-1551028719-00167b16eac5?auto=format&fit=crop&w=900&q=70", active: true },
  { id: "p_sneakers", merchantId: "m_modino", nameFa: "کفش رانینگ ایرزوم", nameEn: "AirZoom Running Sneakers", price: 3_850_000, icon: "footprints", imageUrl: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=70", active: true },
  { id: "p_handbag", merchantId: "m_modino", nameFa: "کیف دستی چرم زنانه", nameEn: "Leather Handbag", price: 2_950_000, icon: "handbag", imageUrl: "https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=900&q=70", active: true },
];

export const SEED_PLANS: SubscriptionPlan[] = [
  { id: "plan_starter", nameFa: "پایه", nameEn: "Starter", price: 490_000, commissionPercent: 6, active: true },
  { id: "plan_pro", nameFa: "حرفه‌ای", nameEn: "Pro", price: 1_490_000, commissionPercent: 4, active: true },
  { id: "plan_business", nameFa: "تجاری", nameEn: "Business", price: 3_900_000, commissionPercent: 2.5, active: true },
];

/**
 * Seed subscriptions: every merchant starts ACTIVE so the shop keeps
 * working from the first boot. DigiTech is on Pro (4% — the commission
 * it already had), Modino on Starter (6% — also unchanged), HomePlus on
 * Starter (its legacy 5% list value is superseded by the plan; the
 * merchant record's commissionPercent is now only the fallback for a
 * merchant with no subscription record at all).
 */
export function seedSubscriptions(): MerchantSubscription[] {
  const start = new Date();
  const end = addDays(start, SUBSCRIPTION_PERIOD_DAYS);
  const mk = (merchantId: string, planId: string, price: number): MerchantSubscription => ({
    id: `sub_seed_${merchantId}`,
    merchantId,
    planId,
    status: "active",
    periodStart: start.toISOString(),
    periodEnd: end.toISOString(),
    autoRenew: true,
    lastPricePaid: price,
  });
  return [mk("m_digitech", "plan_pro", 1_490_000), mk("m_homeplus", "plan_starter", 490_000), mk("m_modino", "plan_starter", 490_000)];
}

export const DEMO_USERS: User[] = [
  { id: "u_customer", phone: "09120000001", role: "customer", createdAt: new Date(0) },
  { id: "u_merchant", phone: "09120000002", role: "merchant", createdAt: new Date(0) },
  { id: "u_admin", phone: "09120000003", role: "admin", createdAt: new Date(0) },
];
