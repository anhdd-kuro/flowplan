// Save and continue later (modules/forms/ui/form-draft.tsx, useFormDraft): a
// stored draft that could not be read must not be replaced, so the form
// then offers no draft button at all.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

const win = new Window({ url: "https://flowplan.test/forms/tok" });
Object.assign(globalThis, { window: win, document: win.document, HTMLElement: win.HTMLElement, Node: win.Node });
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { useFormDraft } = await import("../modules/forms/ui/form-draft");

type Seen = ReturnType<typeof useFormDraft>;
async function load(answer: () => Promise<Response>) {
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const logged: unknown[] = [];
  globalThis.fetch = (() => answer()) as typeof fetch;
  console.error = (...args: unknown[]) => void logged.push(args);
  let seen: Seen | null = null;
  function Probe() {
    seen = useFormDraft("tok", true);
    return null;
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(React.createElement(Probe)));
    await act(async () => {});
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
  }
  await act(async () => root.unmount());
  return { seen: seen as Seen | null, logged };
}

test("a stored draft is shown with the draft button", async () => {
  const { seen } = await load(async () => Response.json({ draft: { cells: { a: "x" }, page: 1 } }));
  assert.equal(seen?.loaded, true);
  assert.deepEqual(seen?.draft, { cells: { a: "x" }, page: 1 });
  assert.ok(seen?.controls, "the person can save a draft");
});

test("a draft that could not be read leaves the form without a draft button, and the failure is logged", async () => {
  for (const answer of [async () => new Response("{}", { status: 500 }), async () => Promise.reject(new TypeError("offline"))]) {
    const { seen, logged } = await load(answer);
    assert.equal(seen?.loaded, true, "the form still opens");
    assert.equal(seen?.draft, null);
    assert.equal(seen?.controls, undefined, "no save that would replace the unread draft");
    assert.equal(logged.length, 1);
  }
});

test("a form without drafts (anonymous, preview) offers none and asks nothing", async () => {
  let asked = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => (asked++, Response.json({ draft: null }))) as typeof fetch;
  let seen: Seen | null = null;
  function Probe() {
    seen = useFormDraft("tok", false);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  try {
    await act(async () => root.render(React.createElement(Probe)));
  } finally {
    globalThis.fetch = realFetch;
  }
  await act(async () => root.unmount());
  const result = seen as Seen | null;
  assert.equal(asked, 0);
  assert.equal(result?.loaded, true);
  assert.equal(result?.controls, undefined);
});
