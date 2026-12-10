import { expect, it } from "vitest";
import { minimizeFinancialNote } from "../src/features/chat/financial-context";

it("removes sensitive identifiers and codes from transaction notes before model tools run", () => {
  expect(minimizeFinancialNote("کد ورود ۱۲۳۴۵۶")).toBeNull();
  expect(minimizeFinancialNote("خوراک ۵۰ تومان")).toBe("خوراک ۵۰ تومان");
  expect(minimizeFinancialNote("خرید ۶۰۳۷-۹۹۱۲-۳۴۵۶-۷۸۹۰ برای name@example.com")).toBe("خرید •••• برای ••••");
});
