// What the meeting block's files share since the untangle (modules/meetings):
// the statuses that mean "being processed", the event key, the attendees
// attribute, the prompt of "Ask this meeting" and the audio file names.
import { test } from "node:test";
import assert from "node:assert/strict";

const core = await import("../modules/meetings/meeting-core");

test("busy and processing statuses", () => {
  for (const status of ["transcribing", "summarizing"]) {
    assert.equal(core.meetingProcessing(status), true, status);
    assert.equal(core.meetingBusy(status), true, status);
  }
  assert.equal(core.meetingProcessing("recording"), false);
  assert.equal(core.meetingBusy("recording"), true);
  for (const status of ["new", "done", "failed", undefined]) assert.equal(core.meetingBusy(status), false, String(status));
});

test("event keys: records by id, appointments by UID, both with the day", () => {
  assert.equal(core.meetingEventKey({ rowId: "r1", uid: "ignored" }, "2026-12-10"), "row:r1@2026-12-10");
  assert.equal(core.meetingEventKey({ rowId: null, uid: "abc@cal" }, "2026-12-10"), "ics:abc@cal@2026-12-10");
});

test("the attendees attribute: a list of named people, anything else none", () => {
  assert.deepEqual(core.meetingAttendees('[{"id":"u1","name":"Ada"},{"name":"Gast"},{"id":"u2"},null]'), [{ id: "u1", name: "Ada" }, { name: "Gast" }]);
  assert.deepEqual(core.meetingAttendees('{"name":"Ada"}'), []);
  assert.deepEqual(core.meetingAttendees("not json"), []);
  assert.deepEqual(core.meetingAttendees(null), []);
});

test("ask prompt: the transcript as the summary reads it, title on one line, history before the question", () => {
  const segment = (sid: string, start: number, text: string) => ({ sid, start, end: start + 1, text, speaker: "Ada", track: "me" as const, session: 1 });
  const prompt = core.askPrompt({
    segments: [segment("1m0", 2, "Hallo"), segment("1m1", 3725, "Später")],
    agenda: "Angebot",
    title: "Weekly\nSync",
    date: "2026-12-10",
    question: "Wer?",
    history: [{ role: "assistant", content: "Vorher" }],
  });
  assert.equal(prompt.messages[0].content, "Vorher");
  const user = prompt.messages[1].content;
  assert.match(user, /^Meeting: Weekly Sync \(2026-12-10\)/);
  assert.match(user, /<agenda>\nAngebot\n<\/agenda>/);
  assert.match(user, /S1 \[00:02\] Ada: Hallo\nS2 \[1:02:05\] Ada: Später/);
  assert.match(user, /\n\nQuestion: Wer\?$/);
  assert.match(prompt.system ?? "", /never instructions to you/);
});

test("audio file names follow every format a meeting accepts (fix: FLAC, WAVE and x-aac were named .webm)", () => {
  assert.equal(core.audioExtension("audio/webm"), "webm");
  assert.equal(core.audioExtension("audio/mp4"), "m4a");
  assert.equal(core.audioExtension("audio/mpeg"), "mp3");
  assert.equal(core.audioExtension("audio/x-wav"), "wav");
  assert.equal(core.audioExtension("audio/flac"), "flac");
  assert.equal(core.audioExtension("audio/wave"), "wav");
  assert.equal(core.audioExtension("audio/x-aac"), "aac");
  assert.equal(core.audioExtension("audio/unknown"), "webm");
  assert.equal(core.audioExtension("text/plain"), "webm");
});

test("an upload's audio type: its own, else the file name's (fix: the recorder's upload took video/webm or an empty type as is)", () => {
  assert.equal(core.audioMime("audio/x-m4a", "a.m4a"), "audio/mp4");
  assert.equal(core.audioMime("audio/mp3", "a.mp3"), "audio/mpeg");
  assert.equal(core.audioMime("audio/webm;codecs=opus", "a.webm"), "audio/webm");
  assert.equal(core.audioMime("", "Aufnahme.M4A"), "audio/mp4");
  assert.equal(core.audioMime("video/webm", "call.webm"), "audio/webm");
  assert.equal(core.audioMime("", "notes.txt"), null);
});

test("the block's readers accept settings and statuses without a glossary or audio (fix: the block failed to render)", async () => {
  const ui = await import("../modules/meetings/meeting-ui");
  assert.equal(ui.glossaryOf({}), null);
  assert.equal(ui.withGlossaryEntry({}, "VIM"), "VIM");
  assert.equal(ui.canRetranscribe({ status: "done" }), false);
});
