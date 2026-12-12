import { expect, test } from "@playwright/test";

test("an extension script before the page bootstrap preserves dark mode and hydration", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (/hydration|hydrated|Minified React error #418/i.test(message.text())) errors.push(message.text().slice(0, 240));
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.addInitScript(() => {
    localStorage.setItem("flowplan-theme", "dark");
    const extension = document.createElement("script");
    const observer = new MutationObserver(() => {
      const bootstrap = document.head?.querySelector<HTMLScriptElement>("script:not([src])");
      if (!bootstrap) return;
      if (document.body) {
        extension.dataset.initialTheme = document.documentElement.dataset.theme;
        observer.disconnect();
      }
      if (extension.isConnected) return;
      // Synchronous extension scripts can be mistaken for React's first inline script.
      // Keep the test script inert so the browser never tries to load an extension.
      extension.async = false;
      extension.type = "application/json";
      extension.src = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/content/popups-script.js";
      extension.dataset.injectedAt = document.readyState;
      bootstrap.before(extension);
    });
    observer.observe(document, { childList: true, subtree: true });
  });

  await page.goto("/");
  const extension = page.locator('head script[src^="chrome-extension:"]');
  await expect(extension).toHaveAttribute("data-injected-at", "loading");
  await expect(extension).toHaveAttribute("data-initial-theme", "dark");
  expect(await page.locator("head script:not([src])").first().evaluate((script) => Boolean(script.nonce))).toBe(true);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator(".password-toggle").click();
  await expect(page.locator('input[name="password"]')).toHaveAttribute("type", "text");
  expect(errors).toEqual([]);
});
