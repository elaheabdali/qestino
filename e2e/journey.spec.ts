import { expect, test } from "@playwright/test";
import { ADMIN_AUTH, CUSTOMER_AUTH } from "./constants";

/**
 * The money journey, in order, against one shared in-memory store:
 * credit application → admin approval → wallet top-up → BNPL purchase
 * with a wallet down payment → first installment paid from the wallet.
 * Serial mode is required: each step builds on the previous state.
 */
test.describe.configure({ mode: "serial" });
test.use({ storageState: CUSTOMER_AUTH });

// A real 1x1 PNG, uploaded for both required documents.
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("customer submits a credit application through the 4-step wizard", async ({ page }) => {
  await page.goto("/fa/dashboard/credit");

  // Step 1 — personal details. 0499370899 passes the real Iranian
  // national-code checksum (the same fixture the unit tests use).
  await expect(page.getByLabel("نام و نام خانوادگی")).toBeVisible();
  await page.getByLabel("نام و نام خانوادگی").fill("تست کاربر");
  await page.getByLabel("کد ملی").fill("0499370899");
  await page.getByLabel("تاریخ تولد").fill("1370/01/01");
  await page.getByRole("button", { name: /گام بعد/ }).click();

  // Step 2 — employment. Income 20,000,000 Toman/month.
  await expect(page.getByLabel("نوع اشتغال")).toBeVisible();
  await page.getByLabel("نوع اشتغال").selectOption("employee");
  await page.getByLabel("نام محل کار / کارفرما").fill("شرکت نمونه");
  await page.getByLabel("درآمد ماهانه (تومان)").fill("20000000");
  await page.getByLabel("سابقه کار (سال)").fill("5");
  await page.getByRole("button", { name: /گام بعد/ }).click();

  // Step 3 — requested amount: 60,000,000 Toman.
  await expect(page.getByLabel("مبلغ اعتبار درخواستی (تومان)")).toBeVisible();
  await page.getByLabel("مبلغ اعتبار درخواستی (تومان)").fill("60000000");
  await page.getByRole("button", { name: /گام بعد/ }).click();

  // Step 4 — documents. File inputs are in document order:
  // national card, payslip, bank statement.
  const fileInputs = page.locator('input[type="file"]');
  await fileInputs.nth(0).setInputFiles({
    name: "national-card.png",
    mimeType: "image/png",
    buffer: PNG_1PX,
  });
  // The national card goes through the square-crop dialog first; the
  // canvas crop needs the preview image fully decoded.
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.waitForFunction(() => {
    const img = document.querySelector<HTMLImageElement>('[role="dialog"] img');
    return !!img && img.complete && img.naturalWidth > 0;
  });
  await dialog.getByRole("button", { name: "تایید برش و بارگذاری" }).click();
  await expect(page.getByText("بارگذاری شد")).toHaveCount(1);

  await fileInputs.nth(1).setInputFiles({
    name: "payslip.png",
    mimeType: "image/png",
    buffer: PNG_1PX,
  });
  await expect(page.getByText("بارگذاری شد")).toHaveCount(2);

  await page.getByRole("button", { name: /ثبت نهایی درخواست/ }).click();

  await expect(page.getByRole("heading", { name: "وضعیت درخواست اعتبار" })).toBeVisible();
  await expect(page.getByText("ثبت‌شده", { exact: true }).first()).toBeVisible();
});

test("admin approves the application and the customer sees the approved limit", async ({
  page,
  browser,
}) => {
  const adminContext = await browser.newContext({ storageState: ADMIN_AUTH });
  try {
    const adminPage = await adminContext.newPage();
    await adminPage.goto("/fa/admin/credit");
    await expect(adminPage.getByText("تست کاربر")).toBeVisible();
    // exact: the sidebar link "صف بررسی اعتبار" contains the same word.
    await adminPage.getByRole("link", { name: "بررسی", exact: true }).click();
    await expect(adminPage).toHaveURL(/\/fa\/admin\/credit\/.+/);

    // Approve mode is preselected and the limit input is prefilled
    // with the suggested limit: min(60,000,000 requested, 6 x income).
    await adminPage.getByRole("button", { name: "ثبت تصمیم" }).click();
    await expect(adminPage.getByText(/سقف اعتبار تاییدشده/)).toBeVisible();
  } finally {
    await adminContext.close();
  }

  await page.goto("/fa/dashboard/credit");
  await expect(page.getByText("تایید شده", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/سقف اعتبار تاییدشده/)).toBeVisible();
});

test("wallet top-up through the mock gateway credits the wallet", async ({ page }) => {
  await page.goto("/fa/dashboard/wallet");

  await page.getByLabel("مبلغ شارژ (تومان)").fill("10000000");
  await page.getByRole("button", { name: "رفتن به درگاه پرداخت" }).click();

  // The in-app mock gateway page, standing in for the bank.
  await expect(page).toHaveURL(/\/fa\/pay\/.+/);
  await page.getByRole("button", { name: "پرداخت موفق" }).click();

  await expect(page).toHaveURL(/\/fa\/dashboard\/wallet\?payment=success/);
  await expect(page.getByText("شارژ موفق بود — موجودی به‌روزرسانی شد.")).toBeVisible();
  await expect(page.getByText("شارژ کیف پول").first()).toBeVisible();

  // The balance counts up to the topped-up 10,000,000 Toman.
  const balanceCard = page.locator("section", { hasText: "موجودی کیف پول" }).last();
  await expect
    .poll(async () => (await balanceCard.textContent()) ?? "")
    .toContain("۱۰٬۰۰۰٬۰۰۰");
});

test("customer buys with a wallet down payment and pays the first installment", async ({
  page,
}) => {
  await page.goto("/fa/shop");
  const card = page.locator("article", { hasText: "هدفون بی‌سیم نویزگیر" });
  await expect(card).toBeVisible();
  await card.getByRole("link", { name: "خرید اقساطی" }).click();
  await expect(page).toHaveURL(/\/fa\/shop\/p_headphones/);

  // Pay the 25% down payment from the wallet (balance 10,000,000).
  await page.getByRole("button", { name: /از کیف پول/ }).click();
  await page.getByRole("button", { name: "ثبت نهایی سفارش" }).click();

  await expect(page).toHaveURL(/\/fa\/dashboard\/orders\/.+/);
  await expect(page.getByText("فعال", { exact: true }).first()).toBeVisible();

  await page.goto("/fa/dashboard/installments");
  const payFromWallet = page.getByRole("button", { name: "پرداخت از کیف پول" }).first();
  await expect(payFromWallet).toBeVisible();
  await payFromWallet.click();

  // After settlement the row flips to the paid state and the payment
  // lands in the history list.
  await expect(page.getByText("پرداخت‌شده", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("پرداخت قسط").first()).toBeVisible();
});
