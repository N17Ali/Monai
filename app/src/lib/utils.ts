import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { rialToToman } from "@shared/money";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatToman(amountRial: number) {
  const amount = Math.round(rialToToman(amountRial));
  return `${new Intl.NumberFormat("fa-IR").format(amount)} تومان`;
}

export function formatJalali(date: string) {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Tehran",
  }).format(new Date(date));
}

const shortJalaliDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  day: "numeric", month: "long", timeZone: "Asia/Tehran",
});
const tehranTime = new Intl.DateTimeFormat("fa-IR", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran",
});

export function formatJalaliShort(iso: string, includeTime = false) {
  const date = new Date(iso);
  const day = shortJalaliDate.format(date);
  return includeTime ? `${day} · ${tehranTime.format(date)}` : day;
}

export function toPersianDigits(value: string) {
  return value.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}
