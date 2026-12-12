import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { RuleTester } from "oxlint/plugins-dev"

import { noFixedSleep } from "../no-fixed-sleep.ts"
import { noFlakeMasking } from "../no-flake-masking.ts"
import { noTestDoubles } from "../no-test-doubles.ts"
import { noUnsignaledPoll } from "../no-unsignaled-poll.ts"
import { pacedSleep } from "../paced-sleep.ts"
import { strictMsw } from "../strict-msw.ts"
import { testFileNames } from "../test-file-names.ts"

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })
const root = fileURLToPath(new URL("../../../../../", import.meta.url))

function at(path: string) {
  return join(root, path)
}

const filename = "fixture.test.ts"
const server = 'import { setupServer } from "msw/node";\n'
const nodeTest = 'import { test } from "node:test";\n'
const vitestTest = 'import { it } from "vitest";\n'
const helperSleep = "async function backoff(attempt) { await scheduler.wait(2 ** attempt); }\n"
const pollSleep =
  "export async function until(read) { while (true) { if (await read()) return; await new Promise((resolve) => setTimeout(resolve, 250)); } }\n"

const sleepStatement = "await new Promise((resolve) => setTimeout(resolve, 250));"

const recursivePoll = "async function settle(read) { if (await read()) return; await scheduler.wait(100); return settle(read); }\n"

function invalid(code: string, messageId: string) {
  return { code, filename, errors: [{ messageId }] }
}

tester.run("anti-slop/no-fixed-sleep", noFixedSleep, {
  valid: [
    { code: "test('x', async () => { await operation(); });", filename },
    { code: "test('x', async () => { const ready = Promise.withResolvers(); await ready.promise; });", filename },
    { code: "test('x', async () => { vi.useFakeTimers(); await new Promise((resolve) => { setTimeout(resolve, 250); }); });", filename },
    { code: "test('x', async () => { await new Promise((resolve) => { emitter.once('done', resolve); }); });", filename },
    { code: `${helperSleep}test('x', async () => { await backoff(1); });`, filename: at("packages/a/src/not-test-code.ts") },
    { code: pollSleep, filename: at("apps/web/e2e/msw/poll.ts") },
    { code: pollSleep, filename: at("apps/web/src/features/chat/poll.ts") },
    { code: helperSleep, filename: at("packages/plugins/notion/src/table-gate.fixture.ts") },
    { code: helperSleep, filename: at("packages/a/src/render.test-utils.ts") },
    { code: `${helperSleep}test('x', async () => { await backoff(1); });`, filename },
    { code: "export const yieldTick = async () => { await new Promise((resolve) => setTimeout(resolve, 0)); };\n", filename },
    { code: "export const yieldTick = async () => { await new Promise((resolve) => setTimeout(resolve)); };\n", filename },
    { code: "for (const item of items) { await scheduler.wait(0); }", filename },
    { code: "test('x', async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });", filename },
    { code: "test('x', async () => { await new Promise((resolve) => setTimeout(resolve)); });", filename },
    {
      code: "export async function until(read) { while (true) { if (await read()) return; await new Promise((resolve) => setTimeout(resolve, 250)); } }\n",
      filename: at("apps/web/src/lib/poll-helper.ts"),
    },
    { code: `vi.useFakeTimers();\n${pollSleep}`, filename },
    { code: `test('a', async () => { vi.useFakeTimers(); ${sleepStatement} });`, filename },
    { code: `describe('d', () => { beforeEach(() => { vi.useFakeTimers(); }); test('a', async () => { ${sleepStatement} }); });`, filename },
    { code: "test('x', async () => { for (const _ of items) { await page.waitForTimeout(0); } });", filename },
    { code: "test('x', async () => { await page.waitForTimeout(250); });", filename },
    { code: "test('x', async () => { vi.useFakeTimers(); for (;;) { await page.waitForTimeout(250); } });", filename },
    { code: `test('a', async () => { vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] }); ${sleepStatement} });`, filename },
    { code: `beforeEach(() => { vi.useFakeTimers(); });\ntest('a', async () => { ${sleepStatement} });`, filename },
    { code: `test('a', async () => { vi.useFakeTimers(); ${sleepStatement} vi.useRealTimers(); });`, filename },
    { code: `afterEach(() => { vi.useRealTimers(); });\ntest('a', async () => { vi.useFakeTimers(); ${sleepStatement} });`, filename },
    { code: "test('x', async () => { await new Promise((resolve) => { setTimeout(() => { cleanup(); }, 250); }); });", filename },
    {
      code: `beforeEach(() => { vi.useFakeTimers(); });\nafterEach(() => vi.useRealTimers());\ntest('a', async () => { ${sleepStatement} });`,
      filename,
    },
    { code: `test('a', async () => { ${sleepStatement} });\nvi.useFakeTimers();`, filename },
    { code: `beforeEach(() => { vi.useFakeTimers(); });\ntest('a', async () => { if (cond) { vi.useRealTimers(); } ${sleepStatement} });`, filename },
    {
      code: `beforeEach(() => { vi.useFakeTimers(); });\ntest('a', async () => { try { vi.useRealTimers(); } catch {} ${sleepStatement} });`,
      filename,
    },
    { code: `test('a', async () => { vi.useFakeTimers({ shouldAdvanceTime: false }); ${sleepStatement} });`, filename },
    { code: `test('a', async () => { vi.useFakeTimers({ now: 0 }); ${sleepStatement} });`, filename },
    { code: "test('x', async () => { await new Promise((r) => { const t = setTimeout(() => { cleanup(); }, 250); }); });", filename },
    { code: "test('x', async () => { await new Promise((r) => { return setTimeout(r, 0); }); });", filename },
    {
      code: `beforeEach(async () => { vi.useFakeTimers(); ${sleepStatement} });`,
      filename,
    },
    {
      code: `describe('o', () => { beforeEach(() => { vi.useFakeTimers(); }); describe('n', () => { beforeEach(() => { vi.useRealTimers(); }); }); test('u', async () => { ${sleepStatement} }); });`,
      filename,
    },
    {
      code: `describe('o', () => { beforeEach(() => { vi.useFakeTimers(); }); describe('n', () => { test('t', async () => { ${sleepStatement} }); }); });`,
      filename,
    },
    { code: `test('a', async () => { vi.useFakeTimers().setSystemTime(0); ${sleepStatement} });`, filename },
    {
      code: `describe('o', () => { beforeEach(() => { vi.useFakeTimers(); }); describe('n', () => { beforeEach(() => { if (cond) { vi.useRealTimers(); } }); test('t', async () => { ${sleepStatement} }); }); });`,
      filename,
    },
    { code: `beforeEach(() => { vi.useFakeTimers(); });\nafterEach(async () => { ${sleepStatement} });`, filename },
    {
      code: `describe('d', () => { beforeEach(() => { vi.useFakeTimers(); }); test('a', async () => { await Promise.all(items.map(async () => { ${sleepStatement} })); }); });`,
      filename,
    },
    { code: `test('a', async () => { vi.useFakeTimers(); await act(async () => { ${sleepStatement} }); });`, filename },
    {
      code: `test('a', async () => { try { vi.useFakeTimers(); } finally { vi.useRealTimers(); } vi.useFakeTimers(); ${sleepStatement} });`,
      filename,
    },
    {
      code: `beforeAll(() => { vi.useFakeTimers(); });\nafterAll(() => { vi.useRealTimers(); });\ntest('a', async () => { ${sleepStatement} });`,
      filename,
    },
    { code: `test('a', async () => { function helper() { return items.map(async () => { ${sleepStatement} }); } });`, filename },
    {
      code: `beforeEach(() => { vi.useFakeTimers(); });\nafterEach(() => { vi.useRealTimers(); });\nafterEach(async () => { ${sleepStatement} });`,
      filename,
    },
    {
      code: `describe('o', () => { beforeEach(() => { vi.useFakeTimers(); }); describe('i', () => { afterEach(async () => { ${sleepStatement} }); }); afterEach(() => { vi.useRealTimers(); }); });`,
      filename,
    },
    { code: `beforeEach(() => { vi.useFakeTimers(); });\nafterEach(async () => { ${sleepStatement} vi.useRealTimers(); });`, filename },
    {
      code: `beforeAll(() => { vi.useFakeTimers(); });\nafterAll(() => { vi.useRealTimers(); });\nafterAll(async () => { ${sleepStatement} });`,
      filename,
    },
    { code: `vi.useFakeTimers();\ntest('a', async () => { ${sleepStatement} });\ntest('b', () => { vi.useRealTimers(); });`, filename },
    {
      code: `vi.useFakeTimers();\ntest('a', () => { vi.useRealTimers(); });\ntest('b', async () => { vi.useFakeTimers(); ${sleepStatement} });`,
      filename,
    },
    {
      code: `vi.useFakeTimers();\ntest('a', async () => { if (cond) { vi.useRealTimers(); } });\ntest('b', async () => { ${sleepStatement} });`,
      filename,
    },
    {
      code: `vi.useFakeTimers();\ntest('a', () => { vi.useRealTimers(); vi.useFakeTimers(); });\ntest('b', async () => { ${sleepStatement} });`,
      filename,
    },
    {
      code: `vi.useFakeTimers();\ntest('a', async () => { ${sleepStatement} });\ndescribe('d', () => { afterAll(() => { vi.useRealTimers(); }); });`,
      filename,
    },
    {
      code: `vi.useFakeTimers();\ndescribe('d', () => { afterAll(() => { vi.useRealTimers(); }); test('a', async () => { ${sleepStatement} }); });`,
      filename,
    },
    {
      code: `beforeAll(() => { vi.useFakeTimers(); });\nafterEach(() => { vi.useRealTimers(); });\nbeforeAll(async () => { ${sleepStatement} });`,
      filename,
    },
    { code: `test('x', () => new Promise((resolve) => setTimeout(resolve, 0)));`, filename },
    { code: `test('x', async () => { vi.useFakeTimers(); return new Promise((resolve) => setTimeout(resolve, 250)); });`, filename },
    { code: `beforeEach(() => { vi.useFakeTimers(); });\ntest('x', () => new Promise((resolve) => setTimeout(resolve, 250)));`, filename },
    { code: `test('x', async () => { return await operation(); });`, filename },
    { code: "async function quiet() { await act(() => new Promise((resolve) => setTimeout(resolve, 400))); }", filename },
    {
      code: "for (const step of steps) { function quiet() { return act(() => new Promise((resolve) => setTimeout(resolve, 400))); } }",
      filename,
    },
    { code: `test('a', async () => { vi.useFakeTimers(); items.forEach(() => { vi.useRealTimers(); }); ${sleepStatement} });`, filename },
    { code: `test('a', async () => { vi.useFakeTimers(); onTestFinished(() => { vi.useRealTimers(); }); ${sleepStatement} });`, filename },
    { code: "test('x', async () => { await Promise.all([operation(), new Promise((resolve) => { emitter.once('done', resolve); })]); });", filename },
    { code: "test('x', async () => { await Promise.all([new Promise((resolve) => setTimeout(resolve, 0))]); });", filename },
    { code: "test('x', async () => { vi.useFakeTimers(); await Promise.all([new Promise((resolve) => setTimeout(resolve, 250))]); });", filename },
    { code: "const wait = new Promise((resolve) => setTimeout(resolve, 250));\ntest('x', async () => { await wait; });", filename },
    { code: "async function f() { for (const s of servers) { s.on('x', async () => { await scheduler.wait(50); }); } }", filename },
    { code: "async function f() { for (const s of servers) { s.addEventListener('x', async () => { await scheduler.wait(50); }); } }", filename },
    { code: "async function f() { for (const s of servers) { s.ready().then(async () => { await scheduler.wait(50); }); } }", filename },
    { code: "test('x', async () => { vi.useFakeTimers(); const p = new Promise((r) => setTimeout(r, 100)); await p; });", filename },
    { code: "test('x', async () => { vi.useFakeTimers(); let p; p = new Promise((r) => setTimeout(r, 100)); await p; });", filename },
    { code: "test('x', async () => { vi.useFakeTimers(); await new Promise((r) => setTimeout(r, 100)).then(() => work()); });", filename },
    { code: "test('x', async () => { const ready = new Promise((resolve) => { emitter.once('done', resolve); }); await ready; });", filename },
  ],
  invalid: [
    invalid(`function setup() { vi.useFakeTimers(); }\ntest('a', async () => { setup(); ${sleepStatement} });`, "sleep"),
    invalid(`const setup = () => { vi.useFakeTimers(); };\ntest('a', async () => { setup(); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { const setup = function () { vi.useFakeTimers(); }; setup(); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers({ toFake: ['Date'] }); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers({ toFake: ['scheduler'] }); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers(); vi.useRealTimers(); ${sleepStatement} });`, "sleep"),
    invalid(`beforeEach(() => { vi.useFakeTimers(); });\ntest('a', async () => { vi.useRealTimers(); ${sleepStatement} });`, "sleep"),
    invalid(`test('x', () => new Promise((resolve) => setTimeout(resolve, 250)).then(() => done()));`, "sleep"),
    invalid(`test('x', () => { return new Promise((resolve) => setTimeout(resolve, 250)).then(() => done()); });`, "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { setTimeout(() => { flag = true; r(); }, 250); }); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { setTimeout(() => { log(); return r(); }, 250); }); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { setTimeout(() => { r(); }, 250); }); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { setTimeout(() => { return r(); }, 250); }); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { setTimeout(function () { r(); return; }, 250); }); });", "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers(); });\ntest('b', async () => { ${sleepStatement} });`, "sleep"),
    invalid(`describe('d', () => { test('a', async () => { vi.useFakeTimers(); }); test('b', async () => { ${sleepStatement} }); });`, "sleep"),
    invalid(`describe('d', () => { beforeEach(() => { vi.useFakeTimers(); }); });\ntest('b', async () => { ${sleepStatement} });`, "sleep"),
    invalid(`describe('a', () => { vi.useFakeTimers(); });\ndescribe('b', () => { test('b', async () => { ${sleepStatement} }); });`, "sleep"),
    invalid(`test('a', async () => { ${sleepStatement} vi.useFakeTimers(); });`, "sleep"),
    invalid(`describe('d', () => { test('a', async () => { ${sleepStatement} }); vi.useFakeTimers(); });`, "sleep"),
    invalid(`beforeAll(() => { vi.useFakeTimers(); vi.useRealTimers(); });\ntest('a', async () => { ${sleepStatement} });`, "sleep"),
    invalid(`beforeEach(() => { vi.useFakeTimers(); });\ntest('a', async () => { if (cond) { vi.useRealTimers(); ${sleepStatement} } });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers({ shouldAdvanceTime: true }); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers(options); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers({ ...options }); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers({ toFake: names }); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers({ shouldAdvanceTime: flag }); ${sleepStatement} });`, "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { return setTimeout(r, 250); }); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => void setTimeout(r, 250)); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { void setTimeout(r, 250); }); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { const t = setTimeout(r, 250); }); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { const t = setTimeout(() => r(), 250); }); });", "sleep"),
    invalid("test('x', async () => { while (!done) { await page.waitForTimeout(250); } });", "sleep"),
    invalid("export async function settle(page) { for (let i = 0; i < 9; i++) { await page.waitForTimeout(250); } }", "sleep"),
    invalid("while (true) { await scheduler.wait(10); }", "sleep"),
    { code: pollSleep, filename: at("apps/web/e2e/features/chat/settled.ts"), errors: [{ messageId: "sleep" }] },
    { code: pollSleep, filename: at("apps/web/e2e/features/calendar-chat/nested/seed.ts"), errors: [{ messageId: "sleep" }] },
    { code: pollSleep, filename: at("apps/web/e2e/features/calendar-chat/__tests__/seed.ts"), errors: [{ messageId: "sleep" }] },
    { code: pollSleep, filename: at("packages/plugins/notion/src/table-gate.fixture.ts"), errors: [{ messageId: "sleep" }] },
    { code: pollSleep, filename: at("packages/a/src/render.test-utils.ts"), errors: [{ messageId: "sleep" }] },
    { code: pollSleep, filename: at("packages/a/src/render.e2e.ts"), errors: [{ messageId: "sleep" }] },
    invalid("for (let i = 0; i < 5; i++) { await scheduler.wait(10); }", "sleep"),
    invalid("do { await scheduler.wait(10); } while (!done);", "sleep"),
    invalid(recursivePoll, "sleep"),
    invalid("const settle = async (read) => { if (await read()) return; await scheduler.wait(100); return settle(read); };", "sleep"),
    invalid("test('x', async () => { await new Promise((resolve) => { setTimeout(resolve, 250); }); });", "sleep"),
    invalid("test('x', async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });", "sleep"),
    invalid("test('x', () => new Promise((resolve) => global.setTimeout(resolve, 5)));", "sleep"),
    invalid("test('x', () => new Promise((resolve) => setTimeout(() => void resolve(), 5)));", "sleep"),
    invalid('import { setTimeout as sleep } from "node:timers/promises"; test("x", async () => { await sleep(500); });', "sleep"),
    invalid("beforeEach(async () => { await scheduler.wait(10); });", "sleep"),
    invalid("test('x', async () => { await Bun.sleep(100); });", "sleep"),
    invalid("beforeEach(async () => { await new Promise((r) => setTimeout(r, 250)); vi.useFakeTimers(); });", "sleep"),
    invalid(`beforeEach(async () => { ${sleepStatement} vi.useFakeTimers(); });\ntest('a', async () => { ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { if (cond) { vi.useFakeTimers(); } ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { if (false) vi.useFakeTimers(); ${sleepStatement} });`, "sleep"),
    invalid(`beforeEach(() => { if (cond) { vi.useFakeTimers(); } });\ntest('a', async () => { ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { try { vi.useFakeTimers(); } finally {} ${sleepStatement} });`, "sleep"),
    invalid("test('x', async () => { await new Promise((r) => setTimeout(r, 250).unref()); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { setTimeout(r, 250).ref(); }); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => { const t = setTimeout(r, 250).refresh(); }); });", "sleep"),
    invalid('import * as t from "node:timers/promises"; test("x", async () => { await t.setTimeout(250); });', "sleep"),
    invalid('import t from "node:timers/promises"; test("x", async () => { await t.setTimeout(250); });', "sleep"),
    invalid('import t from "timers/promises"; test("x", async () => { await t.setTimeout(250); });', "sleep"),
    invalid('import { default as t } from "timers/promises"; test("x", async () => { await t.setTimeout(250); });', "sleep"),
    invalid(
      `describe('o', () => { beforeEach(() => { vi.useFakeTimers(); }); describe('n', () => { beforeEach(() => { vi.useRealTimers(); }); test('t', async () => { ${sleepStatement} }); }); });`,
      "sleep",
    ),
    invalid(
      `describe('o', () => { beforeEach(() => { vi.useFakeTimers(); }); describe('n', () => { beforeEach(() => vi.useRealTimers()); test('t', async () => { ${sleepStatement} }); }); });`,
      "sleep",
    ),
    invalid(`beforeEach(() => { vi.useFakeTimers(); });\nbeforeAll(async () => { ${sleepStatement} });`, "sleep"),
    invalid(`beforeEach(() => { vi.useFakeTimers(); });\nafterAll(async () => { ${sleepStatement} });`, "sleep"),
    invalid(`beforeEach(async () => { ${sleepStatement} });\nbeforeEach(() => { vi.useFakeTimers(); });`, "sleep"),
    invalid(`vi.useFakeTimers();\nafterEach(() => vi.useRealTimers());\ntest('a', async () => { ${sleepStatement} });`, "sleep"),
    invalid(
      `beforeAll(() => { vi.useFakeTimers(); });\nafterEach(() => { vi.useRealTimers(); });\ntest('a', async () => { ${sleepStatement} });`,
      "sleep",
    ),
    invalid(
      `beforeAll(() => { vi.useFakeTimers(); });\nafterEach(() => { try { cleanup(); } finally { vi.useRealTimers(); } });\ntest('a', async () => { ${sleepStatement} });`,
      "sleep",
    ),
    invalid(`beforeAll(() => { vi.useFakeTimers(); });\nafterAll(async () => { vi.useRealTimers(); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers(); try { run(); } finally { vi.useRealTimers(); } ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { await act(async () => { ${sleepStatement} }); });`, "sleep"),
    invalid(`test('a', async () => { await Promise.all(items.map(async () => { ${sleepStatement} })); });`, "sleep"),
    invalid(`test('a', async () => { await page.evaluate(async () => { ${sleepStatement} }); });`, "sleep"),
    invalid(`beforeAll(async () => { await run(async () => { ${sleepStatement} }); });`, "sleep"),
    invalid(
      `beforeEach(() => { vi.useFakeTimers(); });\nafterEach(async () => { ${sleepStatement} });\nafterEach(() => { vi.useRealTimers(); });`,
      "sleep",
    ),
    invalid(`beforeEach(() => { vi.useFakeTimers(); });\nafterEach(async () => { vi.useRealTimers(); ${sleepStatement} });`, "sleep"),
    invalid(
      `describe('o', () => { beforeEach(() => { vi.useFakeTimers(); }); afterEach(async () => { ${sleepStatement} }); describe('i', () => { afterEach(() => { vi.useRealTimers(); }); }); });`,
      "sleep",
    ),
    invalid(
      `beforeAll(() => { vi.useFakeTimers(); });\nafterAll(async () => { ${sleepStatement} });\nafterAll(() => { vi.useRealTimers(); });`,
      "sleep",
    ),
    invalid(
      `beforeAll(() => { vi.useFakeTimers(); });\nafterEach(() => { vi.useRealTimers(); });\nafterAll(async () => { ${sleepStatement} });`,
      "sleep",
    ),
    invalid(`vi.useFakeTimers();\nafterEach(() => { vi.useRealTimers(); });\nafterAll(async () => { ${sleepStatement} });`, "sleep"),
    invalid(
      `describe('d', () => { beforeAll(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); }); afterAll(async () => { ${sleepStatement} }); });`,
      "sleep",
    ),
    invalid(`vi.useFakeTimers();\ntest('a', () => { vi.useRealTimers(); });\ntest('b', async () => { ${sleepStatement} });`, "sleep"),
    invalid(
      `beforeAll(() => { vi.useFakeTimers(); });\ntest('a', () => { vi.useRealTimers(); });\ntest('b', async () => { ${sleepStatement} });`,
      "sleep",
    ),
    invalid(
      `beforeAll(() => { vi.useFakeTimers(); });\ntest('a', () => { try { run(); } finally { vi.useRealTimers(); } });\ntest('b', async () => { ${sleepStatement} });`,
      "sleep",
    ),
    invalid(
      `vi.useFakeTimers();\ndescribe('d', () => { test('a', () => { vi.useRealTimers(); }); test('b', async () => { ${sleepStatement} }); });`,
      "sleep",
    ),
    invalid(`vi.useFakeTimers();\ntest('a', () => { vi.useRealTimers(); });\nbeforeEach(async () => { ${sleepStatement} });`, "sleep"),
    invalid(`vi.useFakeTimers();\ntest('a', () => { vi.useRealTimers(); });\nafterEach(async () => { ${sleepStatement} });`, "sleep"),
    invalid(`vi.useFakeTimers();\ntest('a', () => { vi.useRealTimers(); });\nafterAll(async () => { ${sleepStatement} });`, "sleep"),
    invalid(`vi.useFakeTimers();\nafterAll(async () => { ${sleepStatement} });\ntest('a', () => { vi.useRealTimers(); });`, "sleep"),
    invalid(
      `vi.useFakeTimers();\ntest('a', () => { vi.useRealTimers(); });\ndescribe('d', () => { beforeAll(async () => { ${sleepStatement} }); });`,
      "sleep",
    ),
    invalid(
      `vi.useFakeTimers();\ndescribe('d', () => { afterAll(() => { vi.useRealTimers(); }); });\ntest('b', async () => { ${sleepStatement} });`,
      "sleep",
    ),
    invalid(
      `vi.useFakeTimers();\ndescribe('d', () => { afterAll(() => { vi.useRealTimers(); }); });\ndescribe('e', () => { test('b', async () => { ${sleepStatement} }); });`,
      "sleep",
    ),
    invalid(
      `vi.useFakeTimers();\ndescribe('d', () => { afterAll(() => { vi.useRealTimers(); }); });\nafterAll(async () => { ${sleepStatement} });`,
      "sleep",
    ),
    invalid(
      `vi.useFakeTimers();\ndescribe('d', () => { afterAll(() => { vi.useRealTimers(); }); });\nbeforeEach(async () => { ${sleepStatement} });\ntest('b', () => {});`,
      "sleep",
    ),
    invalid(
      `vi.useFakeTimers();\ndescribe('d', () => { afterEach(() => { vi.useRealTimers(); }); });\ntest('b', async () => { ${sleepStatement} });`,
      "sleep",
    ),
    invalid(
      `describe('o', () => { vi.useFakeTimers(); describe('d', () => { afterAll(() => { vi.useRealTimers(); }); }); test('b', async () => { ${sleepStatement} }); });`,
      "sleep",
    ),
    invalid(`beforeEach(() => { vi.useFakeTimers(); });\ntest('a', async () => { await scheduler.wait(100); });`, "sleep"),
    invalid(`vi.useFakeTimers();\ntest('a', async () => { await scheduler.wait(100); });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers(); await scheduler.wait(100); });`, "sleep"),
    invalid(`beforeAll(() => { vi.useFakeTimers(); });\nafterAll(async () => { await scheduler.wait(100); });`, "sleep"),
    invalid(`test('x', () => new Promise((resolve) => setTimeout(resolve, 250)));`, "sleep"),
    invalid(`test('x', async () => { return new Promise((resolve) => setTimeout(resolve, 250)); });`, "sleep"),
    invalid(`test('x', async () => { return scheduler.wait(100); });`, "sleep"),
    invalid(`beforeEach(() => new Promise((resolve) => setTimeout(resolve, 250)));`, "sleep"),
    invalid(`afterAll(async () => { return new Promise((resolve) => setTimeout(resolve, 250)); });`, "sleep"),
    invalid(`import { setTimeout as sleep } from "node:timers/promises"; test("x", () => sleep(500));`, "sleep"),
    invalid(`import { setTimeout as sleep } from "node:timers/promises"; test("x", async () => { return sleep(500); });`, "sleep"),
    invalid(`test('x', async () => { await Promise.all(items.map(() => new Promise((resolve) => setTimeout(resolve, 250)))); });`, "sleep"),
    invalid(`beforeEach(() => { vi.useFakeTimers(); });\ntest('x', () => scheduler.wait(100));`, "sleep"),
    invalid("async function quiet() { for (let i = 0; i < 2; i++) await act(() => new Promise((resolve) => setTimeout(resolve, 400))); }", "sleep"),
    invalid(
      "async function quiet() { while (busy) { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); }); } }",
      "sleep",
    ),
    invalid(
      "async function settle(read) { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); }); if (!(await read())) return settle(read); }",
      "sleep",
    ),
    invalid(`test('a', async () => { vi.useFakeTimers(); void vi.useRealTimers(); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers(); vi.clearAllTimers().useRealTimers(); ${sleepStatement} });`, "sleep"),
    invalid(`test('a', async () => { vi.useFakeTimers(); await act(async () => { vi.useRealTimers(); }); ${sleepStatement} });`, "sleep"),
    invalid(`vi.useFakeTimers();\ntest('a', () => vi.useRealTimers());\ntest('b', async () => { ${sleepStatement} });`, "sleep"),
    invalid(
      `vi.useFakeTimers();\ntest('a', () => { onTestFinished(() => { vi.useRealTimers(); }); });\ntest('b', async () => { ${sleepStatement} });`,
      "sleep",
    ),
    invalid(
      `beforeEach(() => { vi.useFakeTimers(); });\nafterEach(() => void vi.useRealTimers());\nafterAll(async () => { ${sleepStatement} });`,
      "sleep",
    ),
    invalid("test('x', async () => { const pause = new Promise((resolve) => setTimeout(resolve, 250)); await pause; });", "sleep"),
    invalid(
      "async function until(read) { while (true) { const pause = new Promise((resolve) => setTimeout(resolve, 250)); if (await read()) return; await pause; } }",
      "sleep",
    ),
    invalid("test('x', async () => { await Promise.all([operation(), new Promise((resolve) => setTimeout(resolve, 250))]); });", "sleep"),
    invalid("test('x', async () => { await Promise.race([operation(), new Promise((resolve) => setTimeout(resolve, 250))]); });", "timeout"),
    invalid(
      "test('x', async () => { const pause = new Promise((resolve) => setTimeout(resolve, 250)); await Promise.race([operation(), pause]); });",
      "timeout",
    ),
    invalid("test('x', async () => { await Promise.race([new Promise((resolve) => setTimeout(resolve, 250))]); });", "sleep"),
    invalid(
      "test('x', async () => { await Promise.race([operation(), new Promise((_, reject) => setTimeout(() => reject(new Error('late')), 250))]); });",
      "timeout",
    ),
    invalid(
      "test('x', async () => { await Promise.race([operation(), new Promise((resolve, reject) => { setTimeout(reject, 250); })]); });",
      "timeout",
    ),
    invalid(
      "test('x', async () => { const guard = new Promise((_, reject) => { setTimeout(() => { reject(new Error('late')); }, 250); }); await Promise.race([operation(), guard]); });",
      "timeout",
    ),
    { code: pollSleep, filename: at("packages/a/src/__test__/poll.ts"), errors: [{ messageId: "sleep" }] },
    invalid(
      `beforeEach(() => { vi.useFakeTimers(); });\ntest('x', async () => { await act(async () => { vi.useRealTimers(); ${sleepStatement} }); });`,
      "sleep",
    ),
    invalid(
      `beforeEach(() => { vi.useFakeTimers(); });\ntest('x', async () => { await withServer(async () => { vi.useRealTimers(); ${sleepStatement} }); });`,
      "sleep",
    ),
    invalid(`vi.useFakeTimers();\nafterEach(async () => { await act(async () => { vi.useRealTimers(); ${sleepStatement} }); });`, "sleep"),
    invalid("test('x', async () => { const p = new Promise((r) => setTimeout(r, 100)); vi.useFakeTimers(); await p; });", "sleep"),
    invalid("test('x', async () => { vi.useFakeTimers(); await Promise.all([scheduler.wait(100)]); });", "sleep"),
    invalid("test('x', async () => { let p = new Promise((r) => setTimeout(r, 100)); await p; });", "sleep"),
    invalid("test('x', async () => { let p; p = new Promise((r) => setTimeout(r, 100)); await p; });", "sleep"),
    invalid("test('x', async () => { const p = new Promise((r) => setTimeout(r, 100)); await act(async () => { await p; }); });", "sleep"),
    invalid("test('x', async () => { await new Promise((r) => setTimeout(r, 250)).then(() => work()); });", "sleep"),
    invalid("test('x', async () => { const p = new Promise((r) => setTimeout(r, 250)); await p.then(() => work()); });", "sleep"),
    invalid("async function f() { for (const s of servers) { await Promise.all(items.map(async () => { await scheduler.wait(50); })); } }", "sleep"),
    invalid("async function f() { for (const s of servers) { await (async () => { await scheduler.wait(50); })(); } }", "sleep"),
    invalid("async function f() { for (const s of servers) { await s.ready().then(async () => { await scheduler.wait(50); }); } }", "sleep"),
    invalid("test('x', async () => { await Promise.allSettled([new Promise((resolve) => setTimeout(resolve, 250))]); });", "sleep"),
    invalid(
      "test('x', async () => { const pause = new Promise((resolve) => setTimeout(resolve, 250)); await Promise.all([operation(), pause]); });",
      "sleep",
    ),
  ],
})

const pacedFile = at("apps/web/e2e/walkthroughs/engine/walkthrough.ts")

function pacedSleepAt(lead: string) {
  return `import { setTimeout as sleep } from "node:timers/promises";\nasync function glide() {\n  for (let i = 0; i < 9; i += 1) {\n    ${lead}    await sleep(16);\n  }\n}\n`
}

tester.run("anti-slop/paced-sleep", pacedSleep, {
  valid: [
    { code: pacedSleepAt(""), filename: pacedFile },
    { code: pacedSleepAt("// not a directive\n    "), filename: pacedFile },
    { code: pacedSleepAt("// paced: recording\n\n    "), filename: pacedFile },
    { code: pacedSleepAt("/* paced: recording */\n    "), filename: pacedFile },
    { code: pacedSleepAt("// paced:\n    "), filename: pacedFile },
    { code: pacedSleepAt("step(); // paced: recording\n"), filename: pacedFile },
    { code: pacedSleepAt("// paced: recording\n    "), filename: at("packages/a/src/not-test-code.ts") },
    { code: "test('x', async () => { await operation(); });", filename },
  ],
  invalid: [
    { code: pacedSleepAt("// paced: recording\n    "), filename: pacedFile, errors: [{ messageId: "paced" }] },
    {
      code: `test('x', async () => {\n  // paced: recording\n  await new Promise((resolve) => setTimeout(resolve, 250));\n});`,
      filename,
      errors: [{ messageId: "paced" }],
    },
  ],
})

tester.run("anti-slop/no-fixed-sleep paced directive", noFixedSleep, {
  valid: [{ code: pacedSleepAt("// paced: recording\n    "), filename: pacedFile }],
  invalid: [
    invalid(pacedSleepAt(""), "sleep"),
    invalid(pacedSleepAt("// paced: recording\n\n    "), "sleep"),
    invalid(pacedSleepAt("// recording\n    "), "sleep"),
    invalid(pacedSleepAt("step(); // paced: recording\n"), "sleep"),
    invalid(pacedSleepAt("//\u00a0paced: recording\n"), "sleep"),
  ].map((entry) => ({ ...entry, filename: pacedFile })),
})

tester.run("anti-slop/no-flake-masking", noFlakeMasking, {
  valid: [
    { code: 'test("loads", async () => {});', filename },
    { code: 'test.slow(false, "not needed"); page.setDefaultTimeout(500);', filename },
    { code: 'test("loads", { tags: ["slow"] }, async () => {});', filename },
    { code: "beforeAll(async () => { await server.listen(); }, 60_000);", filename },
    { code: `${nodeTest}test("loads", { timeout: 60_000 }, async () => {});`, filename },
    { code: `${nodeTest}test("loads", async () => {}, 60_000);`, filename },
    { code: 'import { describe } from "node:test";\ndescribe("d", { timeout: 5_000 }, () => {});', filename },
    { code: 'import { it as test } from "node:test";\ntest("loads", async () => {}, 60_000);', filename },
  ],
  invalid: [
    invalid(`${nodeTest}function register(test) { test("x", () => {}, 90000); }`, "timeout"),
    invalid(`${nodeTest}const register = (it) => { it("x", { timeout: 90000 }, () => {}); };`, "timeout"),
    invalid(`${nodeTest}vi.setConfig({ testTimeout: 45_000 });`, "timeout"),
    invalid(`${nodeTest}vi.setConfig({ hookTimeout: 45_000 });`, "timeout"),
    invalid(`${nodeTest}${vitestTest}it("loads", { timeout: 60_000 }, async () => {});`, "timeout"),
    invalid(`${nodeTest}${vitestTest}it("loads", async () => {}, 60_000);`, "timeout"),
    invalid(`${nodeTest}test("a", { timeout: 1 }, () => {});\nit("b", { timeout: 1 }, () => {});`, "timeout"),
    invalid(`import { describe } from "vitest";\n${nodeTest}describe("d", { timeout: 5_000 }, () => {});`, "timeout"),
    invalid(`${nodeTest}test("loads", { retry: 2 }, async () => {});`, "retry"),
    invalid(`${nodeTest}test("loads", { retry: 2, timeout: 5_000 }, async () => {});`, "retry"),
    invalid('test("loads", { retry: 2 }, async () => {});', "retry"),
    invalid("vi.setConfig({ retry: 2 });", "retry"),
    invalid('test("loads", async () => {}, 60_000);', "timeout"),
    invalid('test("loads", { timeout: 60_000 }, async () => {});', "timeout"),
    invalid("vi.setConfig({ testTimeout: 45_000 });", "timeout"),
    invalid("test.setTimeout(45_000);", "timeout"),
    invalid("test.slow();", "timeout"),
    invalid('test.slow(isMobile, "mobile");', "timeout"),
  ],
})

tester.run("anti-slop/no-unsignaled-poll", noUnsignaledPoll, {
  valid: [
    { code: "const request = Promise.withResolvers(); await request.promise;", filename },
    { code: "await expect.poll(() => document.title).toBe('Slack');", filename },
    { code: "await expect.poll(() => ref.current).not.toHaveLength(0);", filename },
    { code: "await vi.waitFor(() => expect(screen.getByText('Saved')).toBeVisible());", filename },
  ],
  invalid: [
    invalid("await expect.poll(() => requests.length).toBe(1);", "poll"),
    invalid("await expect.poll(() => requests).not.toHaveLength(0);", "poll"),
    invalid("await expect.poll(() => onComplete).toHaveBeenCalledTimes(1);", "poll"),
    invalid("await expect.poll(() => onComplete.mock.calls.length).toBe(1);", "poll"),
    invalid("await vi.waitFor(() => expect(preload).toHaveBeenCalledTimes(2));", "poll"),
    invalid("await vi.waitFor(() => expect(requests).toHaveLength(1));", "poll"),
  ],
})

const double = "vi.stubGlobal('fetch', handler);\n"
const doublePath = at("packages/a/src/thing.test.ts")
const allowOne = [{ allow: { "packages/a/src/thing.test.ts": 1 } }]
const clipboardInstall = "Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });\n"
const fetchReplacement = "globalThis.fetch = () => new Response();\n"
const vitestImport = "import { vi } from 'vitest';\n"
const setup = at("tools/test-setup.ts")
const env = at("tools/test-env.ts")

tester.run("anti-slop/no-test-doubles", noTestDoubles, {
  valid: [
    { code: double, filename: doublePath, options: allowOne },
    { code: double.repeat(2), filename: doublePath, options: [{ allow: { "packages/a/src/thing.test.ts": 2 } }] },
    { code: clipboardInstall, filename: setup },
    { code: clipboardInstall, filename: env },
    { code: "window.matchMedia ??= (query) => new MediaList(query);", filename: setup },
    { code: "globalThis.ResizeObserver ??= class {};", filename: setup },
    { code: "window.scrollTo = () => {};", filename: setup },
    { code: "window.navigator.clipboard = clipboard;", filename: setup },
    { code: "Object.defineProperty(Navigator.prototype, 'clipboard', { value: clipboard });", filename: setup },
    { code: "Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 });", filename: env },
    { code: "Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });", filename: env },
    { code: "globalThis.Blob ??= NodeBlob;", filename: env },
    { code: "Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });", filename: env },
    { code: "Reflect.deleteProperty(navigator, 'clipboard');", filename: env },
    { code: "Reflect.deleteProperty(document, 'hidden');", filename: env },
  ],
  invalid: [
    { code: "", filename: doublePath, options: allowOne, errors: [{ messageId: "stale" }] },
    { code: double.repeat(2), filename: doublePath, options: allowOne, errors: [{ messageId: "replacement" }, { messageId: "replacement" }] },
    {
      code: double,
      filename: at("packages/b/src/thing.test.ts"),
      options: allowOne,
      errors: [{ messageId: "replacement" }],
    },
    {
      code: double,
      filename: at("nested/packages/a/src/thing.test.ts"),
      options: allowOne,
      errors: [{ messageId: "replacement" }],
    },
    { code: double, filename: at("packages/a/src/__test__/render.ts"), errors: [{ messageId: "replacement" }] },
    { code: fetchReplacement, filename: at("packages/a/src/render.test-utils.ts"), errors: [{ messageId: "replacement" }] },
    { code: fetchReplacement, filename: at("apps/web/e2e/features/chat/render.e2e.ts"), errors: [{ messageId: "replacement" }] },
    { code: `${clipboardInstall}${fetchReplacement}`, filename: setup, errors: [{ messageId: "replacement" }] },
    { code: "vi.mock('./module');", filename: setup, errors: [{ messageId: "replacement" }] },
    { code: "vi.stubGlobal('matchMedia', handler);", filename: env, errors: [{ messageId: "replacement" }] },
    {
      code: `${vitestImport}window.scrollTo = () => {};`,
      filename: at("packages/plugin-sdk/src/local-http-testing.ts"),
      errors: [{ messageId: "replacement" }],
    },
    { code: `${vitestImport}${clipboardInstall}`, filename: at("nested/tools/test-env.ts"), errors: [{ messageId: "replacement" }] },
    { code: `${vitestImport}${clipboardInstall}`, filename: at("nested/tools/test-setup.ts"), errors: [{ messageId: "replacement" }] },
    { code: `${vitestImport}window.scrollTo = () => {};`, filename: at("nested/tools/test-setup.ts"), errors: [{ messageId: "replacement" }] },
    { code: "Object.defineProperty(window, 'fetch', { value: handler });", filename: env, errors: [{ messageId: "replacement" }] },
    { code: "scrollTo = () => {};", filename: setup, errors: [{ messageId: "replacement" }] },
    { code: clipboardInstall, filename: doublePath, errors: [{ messageId: "replacement" }] },
    { code: "window.matchMedia = () => matches;", filename: doublePath, errors: [{ messageId: "replacement" }] },
    { code: "Object.defineProperty(document, 'hidden', { get: () => true });", filename: setup, errors: [{ messageId: "replacement" }] },
    { code: "Reflect.deleteProperty(navigator, 'clipboard');", filename: setup, errors: [{ messageId: "replacement" }] },
    { code: "Reflect.deleteProperty(window, 'fetch');", filename: env, errors: [{ messageId: "replacement" }] },
    { code: "Reflect.deleteProperty(navigator, 'clipboard');", filename: doublePath, errors: [{ messageId: "replacement" }] },
  ],
})

tester.run("anti-slop/strict-msw", strictMsw, {
  valid: [
    { code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: "error" });`, filename },
    { code: `${server}setupServer().listen({ onUnhandledFrame: "error" as const } satisfies Options);`, filename },
    { code: 'import { createServer } from "node:http";\nconst server = createServer(); server.listen();', filename },
    {
      code: `${server}function a() { const ctx = { net: setupServer() }; ctx.net.listen({ onUnhandledFrame: "error" }); }\nfunction b() { const ctx = makeHttp(); ctx.net.listen(); }`,
      filename,
    },
    {
      code: `${server}function a() { const ctx = {}; ctx.net = setupServer(); ctx.net.listen({ onUnhandledFrame: "error" }); }\nfunction b() { const ctx = {}; ctx.net = makeHttp(); ctx.net.listen(); }`,
      filename,
    },
    { code: `${server}class A { net = setupServer(); }\nclass B { net = makeHttp(); start() { this.net.listen(); } }`, filename },
    { code: `${server}const network = setupServer(); network.close(); network.resetHandlers();`, filename },
    { code: 'import * as msw from "msw/node";\nconst network = msw.setupServer(); network.listen({ onUnhandledFrame: "error" });', filename },
    { code: 'import * as other from "./other";\nconst network = other.setupServer(); network.listen();', filename },
    { code: `${server}const a = setupServer(); const b = a; b.listen({ onUnhandledFrame: "error" });`, filename },
    { code: `${server}const a = setupServer(); const b = a; const { close } = b; close();`, filename },
    { code: `${server}const { listen } = setupServer(); listen({ onUnhandledFrame: "error" });`, filename },
    { code: `${server}const { listen } = makeHttp(); listen();`, filename },
    { code: 'import { server } from "./msw-server";\nserver.listen({ onUnhandledFrame: "error" });', filename },
    { code: 'import { server } from "./http-fixture";\nserver.listen();', filename },
    { code: 'import { server } from "./msw-server";\nserver.close();', filename },
    { code: 'import { network } from "./msw-server";\nnetwork.listen();', filename },
    { code: 'import { server } from "./helpers";\nimport { setupServer } from "msw/node";\nserver.listen();', filename },
    { code: 'import { http } from "msw";\nimport { createServer } from "vite";\nconst server = createServer();\nserver.listen();', filename },
    { code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: "bypass", onUnhandledFrame: "error" });`, filename },
    { code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: (frame) => { throw new Error(frame.url) } });`, filename },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { throw new Error() } catch (e) { throw e } } });`,
      filename,
    },
    { code: `${server}const network = setupServer(); network["listen"]({ onUnhandledFrame: "error" });`, filename },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) throw new Error(); else throw new Error() } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) { throw new Error() } else { throw new Error() } } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) throw new Error(); throw new Error() } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) { log() } throw new Error() } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) { if (other) throw new Error(); else throw new Error() } else throw new Error() } });`,
      filename,
    },
    { code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (true) throw new Error() } });`, filename },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (false) {} else throw new Error() } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (kind) { case 1: throw new Error(); default: throw new Error() } } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (kind) { case 1: case 2: throw new Error(); default: throw new Error() } } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (kind) { case 1: log(); default: throw new Error() } } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { throw new Error() } catch (e) { throw e } finally { cleanup() } } });`,
      filename,
    },
    { code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { for (;;) { throw new Error() } } });`, filename },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { do { throw new Error() } while (retry) } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { outer: { if (frame) { throw new Error() } throw new Error() } } });`,
      filename,
    },
    { code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { log(); throw new Error() } });`, filename },
    { code: `${server}const ctx = { server: setupServer() }; ctx.server.listen({ onUnhandledFrame: 'error' })`, filename },
    { code: `${server}const ctx = { server: setupServer() }; ctx.server.close(); ctx.server.resetHandlers()`, filename },
    { code: "const ctx = makeCtx(); ctx.server.listen()", filename },
    { code: "const ctx = { server: createServer() }; ctx.server.listen(0)", filename },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (1) { case 1: throw new Error() } } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (3) { case 2: break; default: throw new Error() } } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { throw new Error() } finally { cleanup() } } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { cleanup() } finally { throw new Error() } } });`,
      filename,
    },
    {
      code: `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { throw new Error() } finally { for (;;) { break } } } });`,
      filename,
    },
    { code: `${server}const mock = {}; mock.net = setupServer(); const local = {}; local.net.listen(0)`, filename },
    { code: `${server}class Harness { #net = setupServer(); start(other) { other.net.listen(0) } }`, filename },
  ],
  invalid: [
    invalid(`${server}const mock = {}; mock.net = setupServer(); mock.net.listen(0)`, "lenient"),
    invalid(`${server}const ctx = { inner: { net: setupServer() } }; ctx.inner.net.listen()`, "lenient"),
    invalid(`${server}const network = setupServer(); network["listen"]();`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => () => { throw new Error() } });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame({ defaults: print }) { return print.error() } });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: (frame, { print }) => print.error() });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: (frame, print) => { print.error() } });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: ({ frame }) => { return frame.error() } });`, "lenient"),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (1) { case 2: throw new Error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (1) { case 1: break; case 2: throw new Error() } } });`,
      "lenient",
    ),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (false) throw new Error() } });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (0) { throw new Error() } } });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { throw new Error() } catch {} } });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { return () => { throw new Error() } } });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: "error", ...{ onUnhandledFrame: "bypass" } });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ ...options, onUnhandledFrame: "error" });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen(options);`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: "error", onUnhandledFrame: "bypass" });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ [key]: "error", onUnhandledFrame: "error" });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => {} });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => undefined });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: handler });`, "lenient"),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { const later = () => { throw new Error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { function later() { throw new Error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame(frame, print) { function later() { print.error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { throw new Error() } finally { return } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { throw new Error() } finally { if (x) { return } } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { for (;;) { try { throw new Error() } finally { break } } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { for (;;) { try { throw new Error() } finally { continue } } } });`,
      "lenient",
    ),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { return; throw new Error() } });`, "lenient"),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (true) {} else throw new Error() } });`,
      "lenient",
    ),
    invalid(`${server}const network = setupServer(); network.listen();`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) throw new Error() } });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) { throw new Error() } } });`, "lenient"),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) throw new Error(); else log() } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) log(); else throw new Error() } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) { return } throw new Error() } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) throw new Error(); return } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (a) throw new Error(); else if (b) throw new Error() } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (kind) { case 1: throw new Error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (kind) { case 1: throw new Error(); default: log() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (kind) { case 1: log(); break; default: throw new Error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (kind) { case 1: throw new Error(); default: return } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { switch (kind) { default: if (a) { break } throw new Error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { throw new Error() } catch (e) { log(e) } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { run() } catch (e) { throw e } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { try { throw new Error() } catch (e) { if (e) { throw e } } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { for (const item of items) { throw new Error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { while (retry) { throw new Error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { for (;;) { if (done) { throw new Error() } } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { for (;;) { if (done) { break } throw new Error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { do { if (done) { break } throw new Error() } while (retry) } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { outer: for (;;) { break outer } log() } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { outer: { if (frame) { break outer } throw new Error() } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { while (true) { try { throw new Error() } finally { break } } } });`,
      "lenient",
    ),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: () => { if (frame) { return } else { throw new Error() } } });`,
      "lenient",
    ),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: function* () { throw new Error() } })`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ *onUnhandledFrame() { throw new Error() } })`, "lenient"),
    invalid('import * as msw from "msw/node";\nconst network = msw.setupServer(); network.listen();', "lenient"),
    invalid('import * as msw from "msw/node";\nmsw.setupServer().listen({ quiet: true });', "lenient"),
    invalid('import * as msw from "msw/node";\nconst network = msw["setupServer"](); network.listen();', "lenient"),
    invalid('import * as msw from "msw/browser";\nconst worker = msw.setupWorker(); worker.start();', "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ set onUnhandledFrame(value) { throw new Error() } });`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ get onUnhandledFrame() { return "error" } });`, "lenient"),
    invalid(
      `${server}const network = setupServer(); network.listen({ onUnhandledFrame: "error", get onUnhandledFrame() { return "bypass" } });`,
      "lenient",
    ),
    invalid(`${server}const a = setupServer(); const b = a; b.listen();`, "lenient"),
    invalid(`${server}const a = setupServer(); const b = a; const c = b; c.listen();`, "lenient"),
    invalid(`${server}const { listen } = setupServer(); listen();`, "lenient"),
    invalid(`${server}const { listen: start } = setupServer(); start({ onUnhandledFrame: "bypass" });`, "lenient"),
    invalid(`${server}const a = setupServer(); const { listen } = a; listen();`, "lenient"),
    invalid('import { server } from "./msw-server";\nserver.listen();', "lenient"),
    invalid(`${server}const s = setupServer(); s!.listen();`, "lenient"),
    invalid(`${server}setupServer().listen({ onUnhandledFrame: "warn" as "error" } as const);`, "lenient"),
    invalid(`${server}const s = setupServer(); (s as any).listen();`, "lenient"),
    invalid(`${server}const s = setupServer(); (s satisfies object).listen();`, "lenient"),
    invalid(`${server}class Harness { net = setupServer(); start() { (this.net as any).listen() } }`, "lenient"),
    invalid(`${server}const s = setupServer() as any; s.listen();`, "lenient"),
    invalid('import { server as network } from "./msw-server";\nnetwork.listen();', "lenient"),
    invalid('import { server as network } from "./msw-server";\n(network as any).listen();', "lenient"),
    invalid('import { testServer } from "../msw/server";\ntestServer.listen({ onUnhandledFrame: "bypass" });', "lenient"),
    invalid(`${server}class Harness { server = setupServer(); start() { this.server.listen() } }`, "lenient"),
    invalid(`${server}class Harness { server = setupServer(); start() { this.server.listen({ onUnhandledFrame: 'bypass' }) } }`, "lenient"),
    invalid(`${server}class Harness { #net = setupServer(); start() { this.#net.listen() } }`, "lenient"),
    invalid(`${server}class Harness { constructor() { this.network = setupServer() } start() { this.network.listen() } }`, "lenient"),
    invalid(`${server}const ctx = { network: setupServer() }; ctx.network.listen()`, "lenient"),
    invalid(`${server}const ctx = {}; ctx.server = setupServer(); ctx.server.listen()`, "lenient"),
    invalid(`${server}const ctx = {}; ctx['server'] = setupServer(); ctx['server'].listen()`, "lenient"),
    invalid(`${server}const made = setupServer(); const ctx = { net: made }; ctx.net.listen()`, "lenient"),
    invalid(`${server}const ctx = makeCtx(); ctx.server.listen()`, "lenient"),
    invalid(`${server}const ctx = makeCtx(); ctx.deep.server.listen({ quiet: true })`, "lenient"),
    invalid(`${server}class Harness { start() { this.server.listen(options) } }`, "lenient"),
    invalid(`import { setupWorker } from "msw/browser";\nconst ctx = { worker: setupWorker() }; ctx.worker.start()`, "lenient"),
    invalid(`${server}const network = setupServer(); network.listen({ onUnhandledFrame: "bypass" });`, "lenient"),
    invalid(`${server}setupServer().listen({ quiet: true });`, "lenient"),
    invalid(`${server}const ctx = {};\nbeforeAll(() => { ctx.net = setupServer(); });\nbeforeEach(() => { ctx.net.listen(); });`, "lenient"),
    invalid(`${server}class Harness { net = setupServer(); start() { this.net.listen(); } }\nclass Other { net = makeHttp(); }`, "lenient"),
  ],
})

function named(path: string) {
  return { code: "export {}", filename: at(path) }
}

function misnamed(path: string, messageId: string) {
  return { ...named(path), errors: [{ messageId }] }
}

tester.run("anti-slop/test-file-names", testFileNames, {
  valid: [
    named("packages/a/src/__tests__/render.test.ts"),
    named("packages/a/src/__tests__/render.test-utils.ts"),
    named("packages/a/src/__tests__/render.fixture.ts"),
    named("packages/a/src/__test__/render.fixture.ts"),
    named("packages/a/src/__tests__/render.browser.test.tsx"),
    named("packages/a/src/__tests__/stream.ts"),
    named("packages/a/src/helpers.ts"),
    named("packages/a/src/date.helpers.ts"),
    named("packages/a/src/render.mocks.ts"),
    named("packages/a/src/mocks.ts"),
    named("packages/a/src/stream-harness.ts"),
    named("packages/a/src/test-utils.ts"),
    named("packages/a/src/latest/render.ts"),
  ],
  invalid: [
    misnamed("packages/a/src/__tests__/stream-harness.ts", "helper"),
    misnamed("packages/a/src/__test__/stream_harness.ts", "helper"),
    misnamed("packages/a/src/__tests__/mocks.ts", "helper"),
    misnamed("packages/a/src/test/helpers.mjs", "helper"),
    misnamed("packages/a/src/__tests__/notion-mock.ts", "helper"),
    misnamed("packages/a/src/testing/test-utils.ts", "helper"),
    misnamed("packages/a/src/__tests__/render-test-utils.ts", "helper"),
    misnamed("packages/a/src/__tests__/render.helpers.ts", "helper"),
    misnamed("packages/a/src/render.spec.ts", "test"),
  ],
})
