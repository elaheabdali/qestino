import { expect, request, test as setup } from "@playwright/test";
import { ADMIN_AUTH, BASE_URL, CUSTOMER_AUTH, PHONES } from "./constants";

/**
 * One API login per role, saved as storageState for the specs.
 * Going through the API (not the UI) keeps the OTP rate limit
 * (3 requests / 10 min / phone) comfortably unspent: the customer
 * phone is requested here once and once more by the UI-login spec.
 * The session cookie is an httpOnly cookie in the saved state.
 */
async function loginAndSave(phone: string, file: string) {
  const ctx = await request.newContext({ baseURL: BASE_URL });
  try {
    const otpRes = await ctx.post("/api/auth/request-otp", { data: { phone } });
    expect(otpRes.ok(), `request-otp for ${phone}`).toBeTruthy();
    const { demoCode } = (await otpRes.json()) as { demoCode?: string };
    expect(demoCode, "DEMO_OTP must return the demo code").toBeTruthy();
    const verifyRes = await ctx.post("/api/auth/verify-otp", {
      data: { phone, code: demoCode },
    });
    expect(verifyRes.ok(), `verify-otp for ${phone}`).toBeTruthy();
    await ctx.storageState({ path: file });
  } finally {
    await ctx.dispose();
  }
}

setup("authenticate as customer", async () => {
  await loginAndSave(PHONES.customer, CUSTOMER_AUTH);
});

setup("authenticate as admin", async () => {
  await loginAndSave(PHONES.admin, ADMIN_AUTH);
});
