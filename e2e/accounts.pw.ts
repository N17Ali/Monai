import { expect, test } from "@playwright/test";

test.use({ timezoneId: "UTC" });

test("attaches evidence without a duplicate and retains a reconciliation note", async ({ page, request }, testInfo) => {
  test.slow();
  await page.clock.setFixedTime(new Date("2026-09-10T09:00:00Z"));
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
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "ثبت تراکنش", exact: true }).click();
  await page.getByRole("button", { name: /انتقال بین حساب‌ها/ }).click();
  const dialog = page.getByRole("dialog", { name: "انتقال بین حساب‌ها" });
  await dialog.getByLabel("حساب مبدأ", { exact: true }).selectOption(from);
  await dialog.getByLabel("حساب مقصد", { exact: true }).selectOption(to);
  await dialog.getByRole("button", { name: /^۱۴۰۵\/۶\// }).click();
  const transferDate = page.getByRole("dialog", { name: "انتخاب تاریخ و ساعت" });
  await transferDate.getByRole("button", { name: /ماه قبل/ }).click();
  await transferDate.locator('[data-jalali-calendar-day][aria-label="۱۱ مرداد ۱۴۰۵"]').click();
  await transferDate.locator('[data-jalali-timepicker-field="hour"]').selectOption("11");
  await transferDate.locator('[data-jalali-timepicker-field="minute"]').selectOption("30");
  await transferDate.getByRole("button", { name: "تأیید تاریخ و ساعت" }).click();
  await dialog.getByLabel("مبلغ (ریال)", { exact: true }).fill("27123456");
  const saved = page.waitForResponse((response) => response.url().endsWith("/api/transfers") && response.request().method() === "POST");
  await dialog.getByRole("button", { name: "ثبت انتقال" }).click();
  const transfer = await saved;
  expect(transfer.status()).toBe(201);
  expect(transfer.request().postDataJSON()).toMatchObject({ occurredAt: "2026-08-02T08:00:00.000Z" });
  const { link } = await transfer.json();
  const imported = await request.post("/api/imports/clipboard", { data: {
    text: `حساب5352013699\nبرداشت27,123,456\nمانده510,123\n05/05/11-11:30\n${suffix}`,
  } });
  expect(imported.ok()).toBe(true);
  const draft = await imported.json();
  expect(draft).toMatchObject({ status: "draft_created" });

  await page.goto("/?view=enrichment");
  await page.getByRole("combobox", { name: "حساب", exact: true }).selectOption({ value: from });
  const attached = page.waitForResponse((response) => response.url().endsWith(`/api/enrichment/${draft.id}/transfer-match`) && response.request().method() === "POST");
  await page.getByRole("button", { name: "اتصال به همین انتقال" }).click();
  expect((await attached).ok()).toBe(true);
  const ledger = await (await request.get("/api/transactions")).json();
  expect(ledger.transactions.filter((item: { accountRef: string }) => item.accountRef === from)).toMatchObject([
    { id: link.outTxId, balanceAfterRial: 510_123 },
  ]);

  await page.goto("/?view=settings");
  await page.getByRole("button", { name: /حساب‌ها و مانده‌ها/u }).click();
  const account = page.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp(name, "u") }) });
  await account.getByRole("button", { name: "ثبت یا اصلاح مانده" }).click();
  await account.getByRole("combobox", { name: "وضعیت رسیدگی" }).selectOption("deferred");
  await account.getByLabel("یادداشت رسیدگی").fill("منتظر صورت‌حساب");
  await account.getByRole("button", { name: "ذخیره وضعیت" }).click();
  await expect(account.getByText("وضعیت فعلی · موکول‌شده")).toBeVisible();
  await page.reload();
  await account.getByRole("button", { name: "ثبت یا اصلاح مانده" }).click();
  await expect(account.getByLabel("یادداشت رسیدگی")).toHaveValue("منتظر صورت‌حساب");

  await account.getByLabel("مانده (ریال)", { exact: true }).fill("510123");
  await account.getByLabel("دلیل ثبت").fill("مانده صورت‌حساب");
  const observed = account.getByPlaceholder("انتخاب تاریخ و زمان مشاهده");
  await expect(observed).toHaveValue("");
  await observed.click();
  const picker = page.getByRole("dialog", { name: "انتخاب تاریخ و زمان" });
  await picker.locator('[data-jalali-calendar-day][aria-label="۱۳ شهریور ۱۴۰۵"]').click();
  await picker.locator('[data-jalali-timepicker-field="hour"]').selectOption("1");
  await picker.locator('[data-jalali-timepicker-field="minute"]').selectOption("52");
  await page.keyboard.press("Escape");
  const snapshotSaved = page.waitForRequest((req) => req.url().endsWith(`/api/accounts/${from}/snapshots`) && req.method() === "POST");
  await account.getByRole("button", { name: "ثبت مانده", exact: true }).click();
  expect((await snapshotSaved).postDataJSON()).toMatchObject({ observedAt: "2026-09-03T22:22:00.000Z" });
  await expect(account.getByText("مانده ثبت شد.")).toBeVisible();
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

  await page.getByRole("button", { name: /تطبیق و ادغام حساب‌ها/u }).click();
  await page.getByRole("button", { name: "باز کردن ادغام حساب‌ها" }).click();
  const source = page.getByRole("article").filter({ has: page.getByRole("heading", { name: new RegExp(sourceName, "u") }) });
  await source.getByText("ادغام حساب تکراری", { exact: true }).click();
  await source.getByRole("combobox", { name: "حساب مقصد" }).selectOption({ value: target });
  await source.getByRole("button", { name: "پیش‌نمایش ادغام" }).click();
  await expect(source.getByText(/مانده پیش‌بینی‌شده مقصد/u)).toBeVisible();
  await source.getByRole("button", { name: "تأیید ادغام این دو حساب" }).click();
  await expect(source.getByRole("heading")).toContainText("بایگانی‌شده");
  await page.getByRole("button", { name: "باز کردن تطبیق شناسه بانکی" }).click();
  await expect(page.getByText(new RegExp(`${sourceName} در ${targetName}`, "u"))).toBeVisible();
});

test("chooses a bank and uses a full-width Jalali opening date", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-09-10T09:00:00Z"));
  await page.goto("/?view=settings&section=accounts");
  await page.getByRole("button", { name: "حساب جدید" }).click();
  const type = page.getByRole("combobox", { name: "نوع", exact: true });
  const bank = page.getByRole("combobox", { name: "بانک", exact: true });
  await expect(bank).toBeVisible();
  await type.selectOption("cash");
  await expect(bank).toHaveCount(0);
  await type.selectOption("bank");
  await bank.selectOption("mellat");
  await page.getByLabel("نام", { exact: true }).fill("حساب آزمایشی");
  await page.getByLabel("۴ رقم پایانی حساب").fill("۱۲۳۴");
  const amount = page.getByLabel("مانده آغازین (ریال)");
  await amount.fill("100000");
  const opening = page.getByPlaceholder("انتخاب تاریخ و زمان مانده آغازین");
  expect((await opening.boundingBox())!.width).toBeCloseTo((await amount.boundingBox())!.width, 0);
  await opening.click();
  const picker = page.getByRole("dialog", { name: "انتخاب تاریخ و زمان" });
  await picker.locator('[data-jalali-calendar-day][aria-label="۱۳ شهریور ۱۴۰۵"]').click();
  await picker.locator('[data-jalali-timepicker-field="hour"]').selectOption("1");
  await page.keyboard.press("Escape");
  const saved = page.waitForResponse((response) => response.url().endsWith("/api/accounts") && response.request().method() === "POST");
  await page.getByRole("button", { name: "ذخیره حساب" }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  expect(response.request().postDataJSON()).toMatchObject({
    bankId: "mellat", maskedIdentifier: "۱۲۳۴", opening: { observedAt: "2026-09-03T21:30:00.000Z", balanceRial: 100000 },
  });
  await page.getByRole("button", { name: "بازگشت به تنظیمات" }).click();
  await expect(page.getByRole("button", { name: /حساب‌ها و مانده‌ها/u })).toBeVisible();
});
