import { expect, test } from "@playwright/test";

for (const [lang, label] of [["en", "Delete account …"], ["ja", "アカウントを削除 …"]]) {
  test(`cancelling account deletion returns focus to its trigger (${lang})`, async ({ page }) => {
    const origin = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
    await page.request.post("/api/auth/demo", { headers: { origin } });
    await page.context().addCookies([{ name: "flowplan-lang", value: lang, url: origin }]);
    await page.goto("/#settings/account");
    const trigger = page.getByRole("button", { name: label, exact: true });
    const dialog = page.locator(".delete-account");
    for (const dismiss of ["escape", "cancel"]) {
      await trigger.click();
      await expect(dialog).toBeVisible();
      if (dismiss === "escape") await page.keyboard.press("Escape");
      else await dialog.locator('.modal-actions button[type="button"]').click();
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    }
  });
}
