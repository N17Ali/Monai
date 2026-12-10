import { expect, test } from "@playwright/test";

test("saves a category through the manual form and reads it after reload", async ({ page }) => {
  const note = `ناهار ${Date.now()}`;
  await page.goto("/");
  await page.getByRole("button", { name: "ثبت تراکنش" }).first().click();
  await page.getByRole("button", { name: "ثبت", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("مبلغ به تومان").fill("45000");
  await dialog.getByLabel("توضیح").fill(note);
  await dialog.getByLabel("دسته تراکنش").selectOption("default-food");
  const saved = page.waitForResponse((response) =>
    response.request().method() === "POST" && response.url().endsWith("/api/transactions/manual"));
  await dialog.getByRole("button", { name: "ثبت تراکنش", exact: true }).click();
  expect((await saved).status()).toBe(201);
  await page.reload();
  const { transactions } = await (await page.request.get("/api/transactions")).json();
  expect(transactions.find((item: { userNote: string | null }) => item.userNote === note)).toMatchObject({
    categoryId: "default-food",
    categorySource: "manual",
  });
});
