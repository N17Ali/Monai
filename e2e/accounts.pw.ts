import { expect, test } from "@playwright/test";

test("attaches evidence without a duplicate and retains a reconciliation note", async ({ page, request }, testInfo) => {
  test.slow();
  const suffix = `${testInfo.project.name} ${crypto.randomUUID().slice(0, 6)}`;
  const name = `حساب مبدأ ${suffix}`;
  async function createAccount(accountName: string) {
    const response = await request.post("/api/accounts", { data: {
      name: accountName, type: "bank", bankId: "mellat", maskedIdentifier: "**3699", includeInLiquidity: true,
      opening: { observedAt: "2026-08-01T08:00:00.000Z", balanceRial: 30_000_000 },
    } });
    expect(response.status()).toBe(201);
    return (await response.json()).account.id as string;
  }
  const from = await createAccount(name);
  const to = await createAccount(`حساب مقصد ${suffix}`);
  const transfer = await request.post("/api/transfers", { data: {
    fromAccountRef: from, toAccountRef: to, occurredAt: "2026-08-02T08:00:20.000Z", amountRial: 27_123_456,
  } });
  expect(transfer.status()).toBe(201);
  const { link } = await transfer.json();
  const imported = await request.post("/api/imports/clipboard", { data: {
    text: `حساب5352013699\nبرداشت27,123,456\nمانده510,123\n05/05/11-11:30\n${suffix}`,
  } });
  expect(imported.ok()).toBe(true);
  expect(await imported.json()).toMatchObject({ status: "draft_created" });

  await page.goto("/?view=enrichment");
  await page.getByRole("combobox", { name: "حساب", exact: true }).selectOption({ value: from });
  await page.getByRole("button", { name: "اتصال به همین انتقال" }).click();
  await expect(page.getByText("همه تراکنش‌ها بررسی شده‌اند")).toBeVisible();
  const ledger = await (await request.get("/api/transactions")).json();
  expect(ledger.transactions.filter((item: { accountRef: string }) => item.accountRef === from)).toMatchObject([
    { id: link.outTxId, balanceAfterRial: 510_123 },
  ]);

  await page.goto("/?view=settings");
  const account = page.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp(name, "u") }) });
  await account.getByRole("button", { name: "بررسی مانده" }).click();
  await account.getByRole("combobox", { name: "وضعیت رسیدگی" }).selectOption("deferred");
  await account.getByLabel("یادداشت رسیدگی").fill("منتظر صورت‌حساب");
  await account.getByRole("button", { name: "ذخیرهٔ وضعیت" }).click();
  await expect(account.getByText("وضعیت فعلی · موکول‌شده")).toBeVisible();
  await page.reload();
  await account.getByRole("button", { name: "بررسی مانده" }).click();
  await expect(account.getByLabel("یادداشت رسیدگی")).toHaveValue("منتظر صورت‌حساب");
});

test("previews a duplicate account merge and displays its saved audit", async ({ page, request }, testInfo) => {
  test.slow();
  const suffix = `${testInfo.project.name} ${crypto.randomUUID().slice(0, 6)}`;
  const sourceName = `حساب تکراری ${suffix}`;
  const targetName = `حساب اصلی ${suffix}`;
  const create = async (name: string) => {
    const response = await request.post("/api/accounts", { data: {
      name, type: "other", bankId: null, maskedIdentifier: null, includeInLiquidity: true,
    } });
    expect(response.status()).toBe(201);
    return (await response.json()).account.id as string;
  };
  await create(sourceName);
  const target = await create(targetName);
  await page.goto("/?view=settings");

  const source = page.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp(sourceName, "u") }) });
  await source.getByText("ادغام حساب تکراری", { exact: true }).click();
  await source.getByRole("combobox", { name: "حساب مقصد" }).selectOption({ value: target });
  await source.getByRole("button", { name: "پیش‌نمایش ادغام" }).click();
  await expect(source.getByText(/ماندهٔ پیش‌بینی‌شدهٔ مقصد/u)).toBeVisible();
  await expect(source.getByRole("button", { name: "بایگانی", exact: true })).toBeVisible();
  await source.getByRole("button", { name: "تأیید ادغام این دو حساب" }).click();
  await expect(source.getByRole("heading")).toContainText("بایگانی‌شده");
  await page.getByText("تعیین حساب داده‌های قبلی و سوابق ادغام", { exact: true }).click();
  await expect(page.getByText(new RegExp(`${sourceName} در ${targetName}`, "u"))).toBeVisible();
});
