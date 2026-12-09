import { createWorkflowRecord } from "@/modules/workflows/store";
import { createNotebook } from "@/modules/notebooks/notebook";
import { and, eq, max, sql } from "drizzle-orm";
import { id, transaction } from "@/modules/platform/db";
import { orm } from "@/modules/platform/orm";
import { aiBlocksTable } from "@/modules/platform/db-schema/ai-blocks";
import { dashboardsTable } from "@/modules/platform/db-schema/dashboards";
import { databasesTable } from "@/modules/platform/db-schema/databases";
import { documentsTable } from "@/modules/platform/db-schema/documents";
import { membersTable } from "@/modules/platform/db-schema/members";
import { pagesTable } from "@/modules/platform/db-schema/pages";
import { rowsTable } from "@/modules/platform/db-schema/rows";
import { spacesTable } from "@/modules/platform/db-schema/spaces";
import { workspacesTable } from "@/modules/platform/db-schema/workspaces";
import { ct } from "@/modules/platform/content-locale";
import { databaseKinds, databaseSetup as setupDatabase, defaultFields as setupDefaultFields, defaultViews as setupDefaultViews, flashcardsSetup as setupFlashcards, type DatabaseKind } from "@/modules/database-model/database-setup";
import { forEachAsync } from "@/modules/shared/each-async";
// A new database starts as a task list, in the language of the request
// (modules/database-model/database-setup.ts, shared with databases made offline).
export const defaultFields = () => setupDefaultFields(ct);
export const defaultViews = () => setupDefaultViews(ct);
export { databaseKinds, type DatabaseKind };
export const flashcardsSetup = () => setupFlashcards(ct);
export const databaseSetup = (kind: DatabaseKind) => setupDatabase(kind, ct);
const setIcon = async (pageId: string, icon: string) => await orm.update(pagesTable).set({ icon }).where(eq(pagesTable.id, pageId));
const setHtml = async (pageId: string, html: string) => await orm.update(documentsTable).set({ html }).where(eq(documentsTable.page_id, pageId));
export async function createPage(
  workspace: string,
  space: string,
  user: string,
  title: string,
  kind = "document",
  parent: string | null = null,
  databaseKind: DatabaseKind = "tasks",
  // A journal day written into before it existed keeps its draft id.
  pid: string = id(),
  // An import (modules/import-export/importers/write.ts, #594) places its pages itself and
  // sets their icons in the same statement.
  place: { position?: number; icon?: string } = {},
) {
  // At the end of its siblings: the time, but never level with a page made
  // in the same millisecond (two would then sit in either order).
  const last =
    place.position === undefined
      ? (
          await orm
            .select({ position: max(pagesTable.position) })
            .from(pagesTable)
            .where(and(eq(pagesTable.space_id, space), sql`${pagesTable.parent_id} is not distinct from ${parent}`))
        )[0]
      : null;
  await orm.insert(pagesTable).values({
    id: pid,
    workspace_id: workspace,
    space_id: space,
    parent_id: parent,
    title,
    kind,
    created_by: user,
    position: place.position ?? Math.max(Date.now(), Math.floor(Number(last?.position ?? 0)) + 1),
    icon:
      place.icon ||
      (kind === "whiteboard" ? "whiteboard" : kind === "journal" ? "journal" : kind === "dashboard" ? "dashboard" : kind === "notebook" ? "notebook" : kind === "workflow" ? "workflow" : "file"),
  });
  if (kind === "database") {
    const setup = databaseSetup(databaseKind);
    await orm.insert(databasesTable).values({ page_id: pid, fields: JSON.stringify(setup.fields), views: JSON.stringify(setup.views) });
    if (setup.recordLayout)
      await orm.update(databasesTable).set({ record_layout: JSON.stringify(setup.recordLayout) }).where(eq(databasesTable.page_id, pid));
    if (setup.settings) await orm.update(databasesTable).set({ settings: JSON.stringify(setup.settings) }).where(eq(databasesTable.page_id, pid));
    // Contacts are personal data: closed to the AI until a manager of the
    // page opens it ("Für KI gesperrt", modules/ai/access.ts).
    if (databaseKind === "contacts")
      await orm
        .insert(aiBlocksTable)
        .values({ target_id: pid, kind: "page", workspace_id: workspace, created_by: user, created_at: Date.now() })
        .onConflictDoNothing({ target: aiBlocksTable.target_id });
  }
  else await orm.insert(documentsTable).values({ page_id: pid });
  if (kind === "dashboard") await orm.insert(dashboardsTable).values({ page_id: pid });
  // Notebooks start with one sheet of the default paper (modules/notebooks/notebook.ts).
  if (kind === "notebook") await createNotebook(pid);
  // Workflows (#168): the workflow row and an empty draft (modules/workflows/store.ts).
  if (kind === "workflow") await createWorkflowRecord(pid, workspace, user);
  return pid;
}
// The built-in first page of a personal workspace ("Willkommen bei Flowplan").
export async function seedWelcome(wid: string, sid: string, user: string) {
  const home = await createPage(wid, sid, user, ct("Willkommen bei Flowplan", "Welcome to Flowplan"));
  await setIcon(home, "hand");
  await setHtml(
    home,
    ct(
      '<h2>Ein guter Ort für große Ideen.</h2><p>Hier kommen Wissen, Projekte und Menschen zusammen. Halte Gedanken fest, plane die nächsten Schritte und bringe gemeinsam mit deinem Team Dinge voran.</p><blockquote><p>Dein Arbeitsbereich. So flexibel wie deine Ideen.</p></blockquote><h2>Mach es zu deinem Flowplan</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>Eine erste Seite schreiben</p></div></li><li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>Ein Projekt mit deinem Team planen</p></div></li></ul><h2>Alles an seinem Platz</h2><p>Nutze Seiten für Notizen und Dokumente. Datenbanken lassen sich als Tabelle, Board, Kalender, Galerie, Liste oder Timeline anzeigen.</p>',
      '<h2>A good place for big ideas.</h2><p>Knowledge, projects and people come together here. Capture thoughts, plan the next steps and move things forward with your team.</p><blockquote><p>Your workspace. As flexible as your ideas.</p></blockquote><h2>Make it your Flowplan</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>Write a first page</p></div></li><li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>Plan a project with your team</p></div></li></ul><h2>Everything in its place</h2><p>Use pages for notes and documents. Databases can be shown as a table, board, calendar, gallery, list or timeline.</p>',
    ),
  );
  return home;
}
// The built-in examples: a product roadmap and a team handbook.
export async function seedExamples(wid: string, sid: string, user: string) {
  const project = await createPage(wid, sid, user, ct("Produkt-Roadmap", "Product roadmap"), "database");
  await setIcon(project, "rocket");
  const titles = [
    ct("Onboarding vereinfachen", "Simplify onboarding"),
    ct("Designsystem dokumentieren", "Document the design system"),
    ct("Mobile Navigation optimieren", "Improve mobile navigation"),
    ct("Feedback aus Nutzertests", "Feedback from user tests"),
    ct("Release vorbereiten", "Prepare the release"),
    ct("Dokumentation überarbeiten", "Revise the documentation"),
  ];
  const [status, priority] = [defaultFields()[1].options!, defaultFields()[2].options!];
  await forEachAsync(titles, async (title, i) => {
    const date = new Date();
    date.setDate(date.getDate() + i * 2 - 2);
    await orm.insert(rowsTable).values({
      id: id(),
      page_id: project,
      cells: JSON.stringify({
        title,
        status: i === 4 ? status[2] : i % 2 ? status[0] : status[1],
        priority: priority[i % 3],
        date: date.toISOString().slice(0, 10),
        assignee: user,
        tags: [i % 2 ? ct("Produkt", "Product") : "Design"],
      }),
      position: i,
      created_by: user,
      updated_by: user,
    });
  });
  const notes = await createPage(wid, sid, user, ct("Team-Handbuch", "Team handbook"));
  await setIcon(notes, "book");
  await setHtml(
    notes,
    ct(
      "<h2>So arbeiten wir zusammen</h2><p>Wir halten Entscheidungen schriftlich fest, teilen Wissen offen und schaffen Raum für konzentrierte Arbeit.</p><h3>Unser Wochenrhythmus</h3><ul><li>Montag: Prioritäten und Planung</li><li>Mittwoch: Offene Fragen und Feedback</li><li>Freitag: Rückblick auf die Woche</li></ul>",
      "<h2>How we work together</h2><p>We write decisions down, share knowledge openly and make room for focused work.</p><h3>Our weekly rhythm</h3><ul><li>Monday: priorities and planning</li><li>Wednesday: open questions and feedback</li><li>Friday: looking back on the week</li></ul>",
    ),
  );
  await createPage(wid, sid, user, ct("Meeting-Notizen", "Meeting notes"), "document", notes);
}
// welcome: false leaves the space empty, for starter content an
// administrator chose instead (modules/workspaces/starter-content.ts).
export async function createWorkspace(user: string, name: string, examples = false, welcome = true) {
  return await transaction(async () => {
    const wid = id(),
      sid = id();
    await orm.insert(workspacesTable).values({ id: wid, name, created_by: user });
    // Chat on for new workspaces when the administrators chose so (#951).
    if ((await (await import("@/modules/instance/instance-settings")).instanceSettings()).chatDefault) await orm.update(workspacesTable).set({ modules_on: JSON.stringify(["chat"]) }).where(eq(workspacesTable.id, wid));
    await orm.insert(membersTable).values({ workspace_id: wid, user_id: user, role: "owner" });
    await orm.insert(spacesTable).values({ id: sid, workspace_id: wid, name: "Teamspace", owner_id: user });
    if (welcome) await seedWelcome(wid, sid, user);
    if (examples) await seedExamples(wid, sid, user);
    return wid;
  });
}
// The personal workspace of an account without any (first sign-in, also
// through SSO, LDAP or SCIM): the built-in pages, or the starter content an
// administrator chose (modules/workspaces/starter-content.ts). Accounts with a workspace
// stay as they are.
export async function ensureWorkspace(user: string) {
  if ((await orm.select({ workspace_id: membersTable.workspace_id }).from(membersTable).where(eq(membersTable.user_id, user))).length) return;
  // Loaded on use: starter-content.ts builds on page-tree.ts, which builds on this file.
  const { createPersonalWorkspace } = await import("./starter-content");
  await createPersonalWorkspace(user, ct("Mein Arbeitsbereich", "My workspace"));
}
