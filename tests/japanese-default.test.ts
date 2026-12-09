import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.FLOWPLAN_DATA_DIR = mkdtempSync(join(tmpdir(), "flowplan-japanese-"));
process.env.APP_URL = "https://flowplan.example.test";
const { run, id } = await import("../modules/platform/db");
const { DEFAULT_LOCALE, LANGUAGES, LOCALES, docsLanguage, isLocale, localeTag, pickLocale, textLocale, translate } = await import("../modules/i18n/i18n");
const { userLocale } = await import("../modules/i18n/user-locale");
const { ensureCatalog } = await import("../modules/i18n/i18n-catalogs-server");
const { localizedMessage } = await import("../modules/i18n/i18n-errors");
const mail = await import("../modules/notifications/mail");

// The fork's default language is Japanese: whoever names no language Flowplan
// speaks (no profile language, no cookie, no supported browser language, no
// stored preference) gets it; German stays the code's source language.

test("Japanese is offered: its catalogue, ja-JP dates, the English docs", () => {
  assert.equal(DEFAULT_LOCALE, "ja");
  assert.ok(LOCALES.includes("ja") && isLocale("ja"));
  assert.equal(LANGUAGES.ja.name, "日本語");
  assert.equal(localeTag("ja"), "ja-JP");
  assert.equal(textLocale("ja"), "ja");
  assert.equal(docsLanguage("ja"), "en");
  assert.ok(LOCALES.includes("de"), "German stays selectable");
});

test("no supported language from the reader: Japanese; a supported one is kept", () => {
  assert.equal(pickLocale(null, null), "ja");
  assert.equal(pickLocale(undefined, ""), "ja");
  assert.equal(pickLocale("xx", "es-ES,it;q=0.9"), "ja");
  assert.equal(pickLocale(undefined, "ja-JP,ja;q=0.9"), "ja");
  assert.equal(pickLocale(undefined, "de-DE,de;q=0.9"), "de");
  assert.equal(pickLocale(undefined, "en-US"), "en-US");
  assert.equal(pickLocale("fr", "ja"), "fr");
});

test("the Japanese catalogue translates every text, placeholders kept", () => {
  const en = JSON.parse(readFileSync(new URL("../locales/en.json", import.meta.url), "utf8")) as Record<string, string>;
  const ja = JSON.parse(readFileSync(new URL("../locales/ja.json", import.meta.url), "utf8")) as Record<string, string>;
  const placeholders = (text: string) => (text.match(/\{\d+\}/g) || []).sort().join();
  const missing = Object.keys(en).filter((key) => !ja[key]);
  assert.deepEqual(missing, []);
  const broken = Object.keys(en).filter((key) => placeholders(key) !== placeholders(ja[key]));
  assert.deepEqual(broken, []);
});

test("texts and server messages come out in Japanese", async () => {
  await ensureCatalog("ja");
  assert.equal(translate("ja")("Anmelden", "Sign in"), "ログイン");
  assert.equal(localizedMessage("Seite nicht gefunden.", "ja"), "ページが見つかりません。");
  assert.equal(localizedMessage("Eigenschaft „Status“ wurde nicht gefunden.", "ja"), "プロパティ「Status」が見つかりませんでした。");
});

const account = async (locale: string | null) => {
  const uid = id();
  await run("INSERT INTO users(id,subject,name,email,locale) VALUES(?,?,?,?,?)", uid, `local:${uid}`, "Hana", `${uid}@example.test`, locale);
  return uid;
};

test("a person without a stored language gets Japanese; a stored one is kept", async () => {
  assert.equal(await userLocale(await account(null)), "ja");
  assert.equal(await userLocale(await account("tlh")), "ja");
  assert.equal(await userLocale(await account("de")), "de");
});

test("an e-mail to a person without a stored language is in Japanese", async () => {
  process.env.SMTP_HOST = "smtp.example.test";
  process.env.SMTP_FROM = "Flowplan <flowplan@example.test>";
  const sent: { to: string; subject: string; text: string; html: string }[] = [];
  mail.setMailSender(async (m) => void sent.push(m));
  try {
    const uid = await account(null);
    assert.equal(await mail.queueShareMail({ userId: uid, inviter: "Ada", pageId: id(), page: "計画", workspace: "チーム" }), true);
    await mail.flushMailQueue();
    const message = sent.find((m) => m.to === `${uid}@example.test`);
    assert.ok(message, "sent");
    assert.equal(message.subject, "Adaが「計画」をあなたと共有しました");
    assert.match(message.text, /ワークスペース「チーム」/);
    assert.match(message.html, /<html lang="ja">/);
  } finally {
    mail.setMailSender(undefined);
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_FROM;
  }
});
