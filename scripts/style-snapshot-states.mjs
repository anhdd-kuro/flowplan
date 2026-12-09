// The app states scripts/style-snapshot.mjs records: the screens of the
// visual tests (tests/visual/screens.spec.ts) plus menus, dialogs, viewers,
// a whiteboard, Mermaid, KaTeX, the workflow canvas, dark mode, a workspace
// look and a personal font. Fork-owned (Tailwind step, docs/research/tailwind-v4.md).
//
// Each state: { name, signedOut?, phone?, dark?, locale?, alert?, open(page, ctx) }.
// open() leaves the page as it should be recorded; it waits for what it
// needs – a viewer for its content (the PDF's drawn pages, the HTML file in
// its frame), not only for its dialog. A state that shows an error
// ([role="alert"], shownErrors) fails instead of being recorded. A state
// that is an error message names it, `alert: { dialog, text }`: once the page
// has settled it must show exactly that message (the whole text), inside the
// dialog of that name, and no other (style-snapshot.mjs, unexpectedErrors). The seed (seedSnapshot) runs once per server, and the states run in
// this order: the look and the font change the account, so they come last.
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import * as Y from "yjs";
import { seedAccount } from "./production-server.mjs";

// The same moment as the visual tests: Thursday, 15 October 2026, 09:30 in Berlin.
export const FIXED_TIME = new Date("2026-10-15T09:30:00+02:00");

const MERMAID = "flowchart LR\n  A[Entwurf] --> B{Review}\n  B -->|ok| C[Release]\n  B -->|nein| A";
const CSV = "Stadt;Einwohner\nKöln;1084831\nBonn;336465\nAachen;261000\n";
const HTML_FILE = `<!doctype html><html><head><meta charset="utf-8"><title>Bericht</title></head><body><h1>Bericht</h1><p>Text</p></body></html>`;

// Pages and files the states open, in addition to seedAccount's document,
// database and workflow. `api` is a signed-in Playwright request context.
export async function seedSnapshot(api, origin, dataDir) {
  const ids = await seedAccount(api, origin);
  const command = async (data) => {
    const response = await api.post("/api/command", { headers: { origin }, data });
    if (!response.ok()) throw new Error(`${data.action}: ${response.status()} ${await response.text()}`);
    return response.json();
  };
  const where = { workspaceId: ids.workspaceId, spaceId: ids.spaceId };
  const { htmlState } = await import("../modules/document-model/document-server.ts");
  const { samplePdf } = await import("../tests/helpers/pdf.ts");
  const writeDocument = async (pageId, html) => {
    const { generation } = await (await api.get(`/api/pages/${pageId}`)).json();
    const update = Buffer.from(htmlState(html)).toString("base64");
    await command({ action: "document.sync", workspaceId: ids.workspaceId, pageId, generation, update });
  };
  const upload = async (pageId, name, mimeType, buffer) => {
    const response = await api.post("/api/upload", { headers: { origin }, multipart: { pageId, file: { name, mimeType, buffer } } });
    if (!response.ok()) throw new Error(`upload ${name}: ${response.status()}`);
    return (await response.json()).url;
  };

  const diagrams = await command({ action: "page.create", ...where, title: "Diagramme und Formeln", kind: "document" });
  await writeDocument(
    diagrams.id,
    `<h2>Ablauf</h2><div data-mermaid="${escapeAttr(MERMAID)}" class="mermaid-block"></div>` +
      `<p>Energie <span data-math="E = mc^2" class="math-inline">E = mc^2</span> im Text.</p>` +
      `<div data-math="\\int_0^1 x^2\\,dx = \\frac{1}{3}" class="math-block"></div>`,
  );

  const files = await command({ action: "page.create", ...where, title: "Dateien", kind: "document" });
  const pdf = await upload(files.id, "Angebot.pdf", "application/pdf", samplePdf(["Seite eins", "Seite zwei"]));
  const csv = await upload(files.id, "staedte.csv", "text/csv", Buffer.from(CSV));
  const html = await upload(files.id, "bericht.html", "text/html", Buffer.from(HTML_FILE));
  await writeDocument(
    files.id,
    `<p>Anhänge:</p>` +
      `<div data-pdf="${pdf}" data-title="Angebot.pdf" class="pdf-block"><a href="${pdf}">Angebot.pdf</a></div>` +
      `<div data-sheet-file="true" data-title="staedte.csv" class="sheet-block"><a href="${csv}">staedte.csv</a></div>` +
      `<div data-html-file="true" data-title="bericht.html" class="html-block"><a href="${html}">bericht.html</a></div>`,
  );

  const board = await command({ action: "page.create", ...where, title: "Planung", kind: "whiteboard" });
  await fillBoard(api, command, board.id);

  fixEditTimes(dataDir);
  const db = await (await api.get(`/api/pages/${ids.databaseId}`)).json();
  const row = (db.rows ?? db.database?.rows ?? []).find((r) => JSON.stringify(r).includes("Release vorbereiten"));
  return { ...ids, diagramsId: diagrams.id, filesId: files.id, boardId: board.id, rowId: row?.id };
}

const escapeAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A frame, a note, a shape, a pen stroke and a text, with fixed ids (the
// items' order in the DOM must not depend on random keys).
async function fillBoard(api, command, pageId) {
  const data = await (await api.get(`/api/pages/${pageId}`)).json();
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Buffer.from(data.whiteboard.state, "base64"));
  const before = Y.encodeStateVector(doc);
  const items = [
    { type: "frame", x: -40, y: -80, w: 760, h: 380, z: 0, text: "Planung" },
    { type: "pen", x: 0, y: 0, w: 200, h: 120, z: 1, points: [0, 0, 0.3, 0.8, 0.6, 0.2, 1, 1], stroke: "#000000", strokeWidth: 5 },
    { type: "sticky", x: 240, y: 0, w: 180, h: 180, z: 2, fill: "#fff6b6", text: "Gelbe Notiz" },
    { type: "shape", shape: "rectangle", x: 460, y: 0, w: 200, h: 120, z: 3, fill: "#ffffff", stroke: "#1f2937", text: "Form" },
    { type: "text", x: 0, y: 200, w: 260, h: 40, z: 4, text: "Freier Text", fontSize: 20, align: "left" },
  ];
  items.forEach((props, i) => {
    const map = new Y.Map();
    for (const [k, v] of Object.entries(props)) map.set(k, v);
    doc.getMap("items").set(`item-${i + 1}`, map);
  });
  await command({ action: "whiteboard.sync", pageId, generation: data.whiteboard.generation, update: Buffer.from(Y.encodeStateAsUpdate(doc, before)).toString("base64") });
}

// As tests/visual/global-setup.ts: fixed edit times, so the start page's
// "Zuletzt bearbeitet" comes in the same order on every run – here for
// every page, the snapshot's own pages too.
const EDIT_ORDER = ["Projektbriefing", "Projekte", "Willkommen bei Flowplan", "Team-Handbuch", "Diagramme und Formeln", "Dateien", "Planung", "Projektseiten verlinken"];
function fixEditTimes(dataDir) {
  const db = new DatabaseSync(join(dataDir, "flowplan.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout = 15000");
    const set = db.prepare("UPDATE pages SET updated_at=? WHERE title=? AND deleted_at IS NULL");
    const others = db.prepare("SELECT title FROM pages WHERE deleted_at IS NULL ORDER BY title").all().map((r) => r.title).filter((t) => !EDIT_ORDER.includes(t));
    [...EDIT_ORDER, ...others].forEach((title, i) => {
      const at = new Date(FIXED_TIME.getTime() - (i + 1) * 5000).toISOString().slice(0, 19).replace("T", " ");
      set.run(at, title);
    });
  } finally {
    db.close();
  }
}

// ---- helpers for open() ----

export async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
const go = async (page, ctx, hash) => {
  await page.goto(`${ctx.origin}/${hash}`);
  await page.locator(".sidebar").first().waitFor({ state: "attached", timeout: 30_000 });
  await settle(page);
};
const visible = (locator, timeout = 30_000) => locator.first().waitFor({ state: "visible", timeout });
// The error message inside the dialog of that name (a state that is that message).
const visibleAlert = (page, dialog, text) => visible(page.getByRole("dialog", { name: dialog }).getByRole("alert").filter({ hasText: text }));
const docText = (page) => page.locator(".page-content .ProseMirror").first();

const openDocument = async (page, ctx, id = ctx.ids.documentId) => {
  await go(page, ctx, `#page=${id}`);
  await visible(docText(page));
};
const openBoard = async (page, ctx) => {
  await go(page, ctx, `#page=${ctx.ids.databaseId}`);
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await visible(page.locator(".board"));
};
const openFileCard = async (page, ctx, label, dialog) => {
  await openDocument(page, ctx, ctx.ids.filesId);
  const card = page.getByRole("button", { name: label });
  await visible(card);
  await card.click();
  await visible(page.getByRole("dialog", { name: dialog }));
};

// The visible error messages ([role="alert"]) on the page: { text, dialog },
// `dialog` the label of the dialog the message stands in (null outside one).
const errorsInPage = () =>
  [...document.querySelectorAll('[role="alert"]')]
    .filter((el) => el.checkVisibility() && el.textContent.trim())
    .map((el) => ({ text: el.textContent.trim().replace(/\s+/g, " "), dialog: el.closest('[role="dialog"]')?.getAttribute("aria-label") ?? null }));
export const shownErrors = (page) => page.evaluate(errorsInPage);

// Waits until `ready()` holds in the page (at most 30 s); throws as soon as
// the page shows an error instead.
async function reached(page, what, ready) {
  const timeout = 30_000;
  const failed = page
    .waitForFunction(() => {
      const el = [...document.querySelectorAll('[role="alert"]')].find((e) => e.checkVisibility() && e.textContent.trim());
      return el ? el.textContent.trim().replace(/\s+/g, " ").slice(0, 120) : false;
    }, null, { timeout })
    .then((handle) => handle.jsonValue(), () => null);
  const done = page.waitForFunction(ready, null, { timeout }).then(
    () => "ok",
    (error) => `not reached: ${String(error?.message || error).split("\n")[0]}`,
  );
  const result = await Promise.race([done, failed.then((text) => (text ? `shows an error: ${text}` : done))]);
  if (result !== "ok") throw new Error(`${what} ${result}`);
}

// Every page of the PDF viewer drawn (a canvas with pixels; before the
// drawing it has its default 300×150 and nothing on it).
const pdfDrawn = () => {
  const canvases = [...document.querySelectorAll(".pdf-viewer canvas.pdf-page")];
  return (
    canvases.length > 0 &&
    canvases.every((canvas) => {
      if (!canvas.width || !canvas.height) return false;
      const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) return true;
      return false;
    })
  );
};

// ---- the states ----

export const STATES = [
  // The visual tests' screens.
  { name: "home", open: (p, c) => go(p, c, "#home") },
  { name: "home-dark", dark: true, open: (p, c) => go(p, c, "#home") },
  {
    name: "command-palette",
    open: async (p, c) => {
      await go(p, c, "#home");
      await p.keyboard.press("ControlOrMeta+k");
      await p.getByLabel("Suchen oder Befehl").fill("Pro");
      await visible(p.getByRole("dialog", { name: "Schnellsuche" }).getByText("Projektbriefing"));
    },
  },
  { name: "settings-home", open: (p, c) => go(p, c, "#settings") },
  { name: "settings-account", open: (p, c) => go(p, c, "#settings/account") },
  { name: "settings-workspace", open: (p, c) => go(p, c, "#settings/workspace") },
  { name: "settings-appearance", open: (p, c) => go(p, c, "#settings/appearance") },
  { name: "phone-home", phone: true, open: (p, c) => go(p, c, "#home") },
  { name: "phone-settings-home", phone: true, open: (p, c) => go(p, c, "#settings") },
  {
    name: "phone-drawer-dark",
    phone: true,
    dark: true,
    open: async (p, c) => {
      await go(p, c, "#home");
      await p.locator(".mobile-tab-bar").getByRole("button", { name: "Navigation öffnen", exact: true }).click();
      await visible(p.locator("aside.sidebar"));
    },
  },
  {
    name: "sign-in",
    signedOut: true,
    open: async (p, c) => {
      await p.goto(`${c.origin}/login`);
      await visible(p.locator(".login-ways:not([data-pending])"));
    },
  },
  { name: "document", open: (p, c) => openDocument(p, c) },
  { name: "document-en", locale: "en-US", open: (p, c) => openDocument(p, c) },
  { name: "phone-document", phone: true, open: (p, c) => openDocument(p, c) },
  {
    name: "database-table",
    open: async (p, c) => {
      await go(p, c, `#page=${c.ids.databaseId}`);
      await visible(p.locator(".data-table"));
    },
  },
  { name: "database-board", open: openBoard },
  { name: "database-board-dark", dark: true, open: openBoard },
  // Menus and dialogs.
  {
    name: "page-actions-menu",
    open: async (p, c) => {
      await openDocument(p, c);
      await p.getByRole("button", { name: "Seitenaktionen" }).first().click();
      await visible(p.getByRole("menu"));
    },
  },
  {
    name: "slash-menu",
    open: async (p, c) => {
      await openDocument(p, c);
      await p.getByRole("button", { name: "Block hinzufügen", exact: true }).first().click();
      await visible(p.locator(".slash-menu"));
    },
  },
  {
    name: "sidebar-context-menu",
    open: async (p, c) => {
      await go(p, c, "#home");
      await p.locator("aside.sidebar").getByText("Projektbriefing", { exact: true }).first().click({ button: "right" });
      await visible(p.getByRole("menu"));
    },
  },
  {
    name: "templates-dialog",
    open: async (p, c) => {
      await go(p, c, "#home");
      await p.locator(".sidebar-tools").getByRole("button", { name: "Vorlagen" }).click();
      await visible(p.getByRole("dialog", { name: "Vorlagen" }));
    },
  },
  {
    name: "record-dialog",
    open: async (p, c) => {
      if (!c.ids.rowId) throw new Error("no row id from the seed");
      await go(p, c, `#page=${c.ids.databaseId}&row=${c.ids.rowId}`);
      await visible(p.getByRole("dialog", { name: "Eintrag", exact: true }));
    },
  },
  {
    name: "confirm-dialog",
    open: async (p, c) => {
      await go(p, c, "#settings/tags");
      await p.getByRole("button", { name: "Snapshot-Tag löschen", exact: true }).click();
      await visible(p.getByRole("alertdialog"));
    },
    async prepare(command, ids) {
      await command({ action: "tag.save", workspaceId: ids.workspaceId, name: "Snapshot-Tag", spaceId: ids.spaceId });
    },
  },
  // Viewers.
  {
    name: "pdf-viewer",
    open: async (p, c) => {
      await openFileCard(p, c, "PDF „Angebot.pdf“ öffnen", "Angebot.pdf");
      await reached(p, "PDF pages", pdfDrawn);
    },
  },
  {
    name: "sheet-viewer",
    open: async (p, c) => {
      await openFileCard(p, c, "Vorschau von „staedte.csv“ öffnen", "staedte.csv");
      await reached(p, "sheet", () => !!document.querySelector("table.sheet-grid td"));
    },
  },
  {
    name: "html-viewer",
    open: async (p, c) => {
      await openFileCard(p, c, "Vorschau von „bericht.html“ öffnen", "bericht.html");
      await reached(p, "HTML preview", () => !!document.querySelector("iframe.html-viewer-frame"));
      await visible(p.frameLocator("iframe.html-viewer-frame").getByRole("heading", { name: "Bericht" }));
    },
  },
  {
    name: "html-viewer-phone",
    phone: true,
    open: async (p, c) => {
      await openFileCard(p, c, "Vorschau von „bericht.html“ öffnen", "bericht.html");
      await visible(p.frameLocator("iframe.html-viewer-frame").getByRole("heading", { name: "Bericht" }));
    },
  },
  {
    // Scripts running, and the frame holding the keys (#731).
    name: "html-viewer-scripts",
    open: async (p, c) => {
      await openFileCard(p, c, "Vorschau von „bericht.html“ öffnen", "bericht.html");
      await p.getByRole("button", { name: "Skripte ausführen" }).click();
      await visible(p.frameLocator('iframe[sandbox="allow-scripts"]').getByRole("heading", { name: "Bericht" }));
      await p.locator('iframe[sandbox="allow-scripts"]').focus();
      await visible(p.getByText("Tasten gehen jetzt an die Vorschau", { exact: false }));
    },
  },
  {
    // "Always allow" refused by the server: the box unticked again, the reason beside it.
    name: "html-viewer-problem",
    alert: { dialog: "bericht.html", text: "Auf dem Server ist etwas schiefgelaufen. Bitte erneut versuchen." },
    open: async (p, c) => {
      await p.route("**/api/command", async (route) => {
        if (route.request().postDataJSON()?.action !== "profile.htmlScripts") return route.fallback();
        await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
      });
      await openFileCard(p, c, "Vorschau von „bericht.html“ öffnen", "bericht.html");
      await p.getByRole("checkbox", { name: "Bei dieser Datei immer zulassen" }).check({ force: true }).catch(() => {});
      await visibleAlert(p, "bericht.html", "Auf dem Server ist etwas schiefgelaufen. Bitte erneut versuchen.");
    },
  },
  {
    // A file too large for the preview: the message and the download.
    name: "html-viewer-large",
    alert: { dialog: "bericht.html", text: "Die Datei ist zu groß für die Vorschau. Du kannst sie herunterladen. Herunterladen" },
    open: async (p, c) => {
      await p.route("**/html", (route) => (route.request().method() === "HEAD" ? route.fulfill({ status: 413 }) : route.fallback()));
      await openFileCard(p, c, "Vorschau von „bericht.html“ öffnen", "bericht.html");
      await visibleAlert(p, "bericht.html", "Die Datei ist zu groß für die Vorschau.");
    },
  },
  {
    // The viewer's frame while its code loads (#725): the chunks never arrive.
    name: "viewer-loading",
    open: async (p, c) => {
      await openDocument(p, c, c.ids.filesId);
      await p.route("**/_next/static/**", () => {});
      await p.getByRole("button", { name: "Vorschau von „bericht.html“ öffnen" }).click();
      await visible(p.getByRole("dialog", { name: "bericht.html" }).getByRole("status"));
    },
  },
  {
    // The viewer's frame when its code cannot load (#725): the "Try again" card.
    name: "viewer-unavailable",
    alert: { dialog: "bericht.html", text: "Dieser Teil der App konnte nicht geladen werden.Erneut versuchen" },
    open: async (p, c) => {
      await openDocument(p, c, c.ids.filesId);
      await p.route("**/_next/static/**", (route) => route.abort());
      await p.getByRole("button", { name: "Vorschau von „bericht.html“ öffnen" }).click();
      await visible(p.getByRole("dialog", { name: "bericht.html" }).getByRole("button", { name: "Erneut versuchen" }));
    },
  },
  // Whiteboard, diagrams, formulas, workflow canvas.
  {
    name: "whiteboard",
    open: async (p, c) => {
      await go(p, c, `#page=${c.ids.boardId}`);
      await visible(p.locator(".wb-sticky"));
    },
  },
  { name: "whiteboard-dark", dark: true, open: async (p, c) => {
    await go(p, c, `#page=${c.ids.boardId}`);
    await visible(p.locator(".wb-sticky"));
  } },
  {
    name: "mermaid-katex",
    open: async (p, c) => {
      await openDocument(p, c, c.ids.diagramsId);
      await visible(p.locator(".katex").first());
      await visible(p.locator(".mermaid-block img, .mermaid-block svg"));
    },
  },
  {
    name: "mermaid-katex-dark",
    dark: true,
    open: async (p, c) => {
      await openDocument(p, c, c.ids.diagramsId);
      await visible(p.locator(".katex").first());
      await visible(p.locator(".mermaid-block img, .mermaid-block svg"));
    },
  },
  {
    name: "workflow-canvas",
    open: async (p, c) => {
      await go(p, c, `#page=${c.ids.workflowId}`);
      await visible(p.locator(".react-flow__node"));
    },
  },
  // The account's look last: they change what every later state sees.
  {
    name: "workspace-look",
    async prepare(command, ids) {
      await command({ action: "workspace.theme", workspaceId: ids.workspaceId, theme: { accent: "#be123c", background: "sepia", fonts: { ui: "ibm-plex-sans", display: "lora", mono: "fira-code" } } });
    },
    open: (p, c) => openDocument(p, c),
  },
  { name: "workspace-look-dark", dark: true, open: (p, c) => openDocument(p, c) },
  {
    name: "personal-font",
    async prepare(command) {
      await command({ action: "profile.font", font: "atkinson-hyperlegible-next" });
      await command({ action: "profile.textSize", textSize: "large" });
    },
    open: (p, c) => openDocument(p, c),
  },
];
