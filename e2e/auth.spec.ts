import { expect, test } from "@playwright/test";
import { CUSTOMER_AUTH, PHONES } from "./constants";

test("customer logs in through the UI with the demo OTP code", async ({ page }) => {
  await page.goto("/fa/login");

  await page.getByLabel("شماره موبایل").fill(PHONES.customer);
  await page.getByRole("button", { name: "دریافت کد ورود" }).click();

  // Demo mode displays the issued code on the page itself.
  const demoBox = page.getByText(/کد دمو \(حالت نمایشی\):/);
  await expect(demoBox).toBeVisible();
  const code = (await demoBox.textContent())?.match(/\d{5}/)?.[0];
  expect(code, "a 5-digit demo code is shown").toBeTruthy();

  await page.getByLabel("کد ۵ رقمی").fill(code!);
  await page.getByRole("button", { name: "ورود", exact: true }).click();

  await expect(page).toHaveURL(/\/fa\/dashboard$/);
  await expect(page.getByRole("heading", { name: "داشبورد من" })).toBeVisible();
});

test.describe("role guard", () => {
  test.use({ storageState: CUSTOMER_AUTH });

  test("customer opening the admin panel is redirected to their own panel", async ({ page }) => {
    await page.goto("/fa/admin");
    await expect(page).toHaveURL(/\/fa\/dashboard$/);
    await expect(page.getByRole("heading", { name: "داشبورد من" })).toBeVisible();
  });
});
