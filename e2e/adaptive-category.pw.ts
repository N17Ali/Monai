import { expect, test as base } from "@playwright/test";

const test = base.extend<{ addedTransactions: string[] }>({
  addedTransactions: async ({ request }, use) => {
    const ids: string[] = [];
    try {
      await use(ids);
    } finally {
      await Promise.all(ids.map((id) => request.delete(`/api/transactions/${encodeURIComponent(id)}`)));
    }
  },
});

test("saves a category through the manual form and reads it after reload", async ({ page, addedTransactions }) => {
  const note = `ناهار ${Date.now()}`;
  await page.goto("/");
  await page.getByRole("button", { name: "ثبت تراکنش" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "ثبت دستی", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("مبلغ به تومان").fill("45000");
  await dialog.getByLabel("توضیح").fill(note);
  await dialog.getByLabel("دسته تراکنش").selectOption("default-food");
  const favorite = dialog.getByRole("button", { name: "دسته محبوب" });
  try {
    await favorite.click();
    await expect(favorite).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.locator('optgroup[label="محبوب"] option[value="default-food"]')).toHaveCount(1);
    await favorite.click();
    await expect(favorite).toHaveAttribute("aria-pressed", "false");
  } finally {
    await page.request.patch("/api/categories/default-food/favorite", { data: { favorite: false } });
  }
  const saved = page.waitForResponse((response) =>
    response.request().method() === "POST" && response.url().endsWith("/api/transactions/manual"));
  await dialog.getByRole("button", { name: "ثبت تراکنش", exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  addedTransactions.push((await response.json()).id);
  await page.reload();
  const { transactions } = await (await page.request.get("/api/transactions")).json();
  expect(transactions.find((item: { userNote: string | null }) => item.userNote === note)).toMatchObject({
    categoryId: "default-food",
    categorySource: "manual",
  });
  const preferences = await (await page.request.get("/api/categories/preferences")).json();
  expect(preferences.recent).toContain("default-food");
});

test("applies only the checked preview rows and allows undo", async ({ page, addedTransactions }) => {
  const note = "تمرین فلوت";
  const created = await page.request.post("/api/transactions/manual", {
    data: { kind: "expense", note, amountToman: 75_000, occurredAt: "2026-12-10T07:00:38.420Z" },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  addedTransactions.push(id);
  const another = await page.request.post("/api/transactions/manual", {
    data: { kind: "expense", note: `${note} گروهی`, amountToman: 22_000, occurredAt: "2026-12-10T07:01:00Z" },
  });
  expect(another.status()).toBe(201);
  const unselectedId = (await another.json()).id;
  addedTransactions.push(unselectedId);
  const categoryOf = async (targetId = id) => {
    const { transactions } = await (await page.request.get("/api/transactions")).json();
    return transactions.find((item: { id: string }) => item.id === targetId)?.categoryId;
  };
  await page.goto("/?view=settings");
  await page.getByRole("button", { name: /مرور گروهی تراکنش‌های بدون دسته/u }).click();
  const review = page.getByRole("region", { name: "مرور گروهی تراکنش‌های بدون دسته" });
  await review.getByRole("textbox", { name: "توضیح دقیق تراکنش‌ها" }).fill(`${note} = آموزش`);
  await expect(review.getByRole("combobox", { name: "دسته موردنظر" })).toHaveValue("default-education");
  await review.getByRole("button", { name: "پیش‌نمایش تغییر گروهی" }).click();
  const preview = review.getByRole("region", { name: "پیش‌نمایش تغییر گروهی" });
  const confirm = preview.getByRole("button", { name: "اعمال دسته" });
  await expect(confirm).toBeDisabled();
  await expect(preview.getByRole("checkbox")).toHaveCount(2);
  expect(await categoryOf()).toBeNull();
  await preview.getByRole("button", { name: "انصراف" }).click();
  await expect(confirm).not.toBeVisible();
  expect(await categoryOf()).toBeNull();
  await review.getByRole("button", { name: "پیش‌نمایش تغییر گروهی" }).click();
  await preview.getByRole("listitem").filter({ has: page.getByText(note, { exact: true }) }).getByRole("checkbox").check();
  await confirm.click();
  const undo = review.getByRole("button", { name: "بازگردانی تغییر گروهی" });
  await expect(undo).toBeVisible();
  expect(await categoryOf()).toBe("default-education");
  expect(await categoryOf(unselectedId)).toBeNull();
  await undo.click();
  await expect(review.getByRole("status")).toHaveText("تغییر گروهی بازگردانده شد.");
  expect(await categoryOf()).toBeNull();
});
