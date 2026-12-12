import { expect, type Page } from "@playwright/test";

// Wait for browser-specific sign-in methods to settle before using the form.
export async function openPasswordForm(page: Page) {
  await page.locator(".login-ways:not([data-pending])").waitFor();
  await expect(page.locator("input[name=email]")).toBeVisible();
  await expect(page.locator("input[name=password]")).toBeVisible();
}
