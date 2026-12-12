import { expect, test } from "@playwright/test";

// Only scenarios that explicitly use the fixed bar opt in. The demo
// account is shared on each worker, so restore its preference even after a
// failed assertion. A separate API session leaves signed-out tests intact.
export const fixedToolbarTest = test.extend<{ fixedToolbar: void }>({
  fixedToolbar: [async ({ request }, use) => {
    const origin = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
    const headers = { origin };
    await expect(await request.post("/api/auth/demo", { headers })).toBeOK();
    const previous = (await (await request.get("/api/bootstrap")).json()).formattingToolbar;
    const set = async (formattingToolbar: "show" | "hide") => {
      const response = await request.post("/api/command", { headers, data: { action: "profile.formattingToolbar", formattingToolbar } });
      await expect(response).toBeOK();
    };
    if (previous === "show") return use();
    await set("show");
    try {
      await use();
    } finally {
      await set("hide");
    }
  }, { auto: true }],
});
