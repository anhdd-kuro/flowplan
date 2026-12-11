// What a refresh the person started says (modules/offline/ui/offline-messages.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshProblem, storageText } from "../modules/offline/ui/offline-messages";

const en = (_de: string, english: string) => english;

test("a run that is done leaves the text to the caller", () => {
  assert.equal(refreshProblem(en, "done"), null);
  assert.equal(refreshProblem(en, "done", true), null);
});

test("another tab or the service worker refreshing is said, not shown as done", () => {
  assert.equal(refreshProblem(en, "busy"), "The offline copy is being updated right now.");
  assert.equal(refreshProblem(en, "busy", true), "The offline copy is being updated right now.");
});

test("an incomplete first copy and an incomplete update read differently", () => {
  assert.match(refreshProblem(en, "incomplete", true)!, /could be stored/);
  assert.match(refreshProblem(en, "incomplete")!, /could be updated/);
});

test("signed out and a full device have their own texts", () => {
  assert.match(refreshProblem(en, "signed-out")!, /signed out/);
  assert.equal(refreshProblem(en, "storage"), storageText(en));
});
