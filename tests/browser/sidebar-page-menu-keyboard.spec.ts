import { test, expect } from "@playwright/test";

test("a page tree keyboard menu opens the add sub-page dialog and restores focus on escape", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "Keyboard page tree interaction");
  const origin = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
  await page.request.post("/api/auth/demo", { headers: { origin } });
  await page.request.post("/api/command", { headers: { origin }, data: { action: "profile.onboarded" } });
  const boot = await (await page.request.get("/api/bootstrap")).json();
  const response = await page.request.post("/api/command", { headers: { origin }, data: {
    action: "page.create", workspaceId: boot.workspace.id, spaceId: boot.spaces[0].id, title: "Keyboard parent",
  } });
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  await page.goto(`/#page=${id}`);
  await expect(page.locator(".tiptap")).toBeVisible();
  const row = page.locator(`.page-nav[data-page-id="${id}"]`);
  await expect(row).toBeVisible();
  await row.focus();
  await expect(row).toBeFocused();
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu", { name: /Keyboard parent/ });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Unterseite hinzufügen|Add sub-page|サブページを追加/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  await page.keyboard.press("Shift+F10");
  await menu.getByRole("menuitem", { name: /Unterseite hinzufügen|Add sub-page|サブページを追加/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(row).not.toBeFocused();
});
