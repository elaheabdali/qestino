import { expect, test } from "@playwright/test";

test.describe("landing page", () => {
  test("loads and the calculator reacts to a term change", async ({ page }) => {
    await page.goto("/fa");

    await expect(
      page.getByRole("heading", { name: "الان بخر، با خیال راحت اقساطی پرداخت کن" }),
    ).toBeVisible();

    const calculator = page.locator("#calculator");
    await expect(calculator).toBeVisible();

    // Default term is 6 months: six schedule rows, one per-installment figure.
    const scheduleItems = calculator.locator("li");
    await expect(scheduleItems).toHaveCount(6);
    const perInstallment = page.getByTestId("per-installment");
    const before = await perInstallment.textContent();

    // Note: the term buttons render the count with Latin digits
    // ("12 ماهه") — that is how next-intl formats this message.
    await calculator.getByRole("button", { name: "12 ماهه" }).click();

    await expect(scheduleItems).toHaveCount(12);
    await expect(perInstallment).not.toHaveText(before ?? "");
  });

  test("theme toggle switches the dark class and the locale switcher goes LTR English", async ({
    page,
  }) => {
    await page.goto("/fa");
    const html = page.locator("html");

    // Suite runs with a light color scheme, so the app starts light.
    await expect(html).not.toHaveClass(/dark/);
    await page.getByRole("button", { name: "روشن / تیره" }).click();
    await expect(html).toHaveClass(/dark/);

    await page.getByRole("button", { name: "English" }).click();
    await expect(page).toHaveURL(/\/en\/?$/);
    await expect(html).toHaveAttribute("dir", "ltr");
    await expect(
      page.getByRole("heading", { name: "Buy now, pay later with confidence" }),
    ).toBeVisible();
  });
});
