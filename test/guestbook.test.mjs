import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const book = readFileSync(new URL("../src/guestbook-book.js", import.meta.url), "utf8");
function section(source, start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return source.slice(from, to);
}

// 실제 검사·전송 함수만 실행하고 보안 확인과 요청은 메모리 안에서 대신한다.
test("방명록 확인 대기 중 동의를 취소하면 글을 유지하고 요청하지 않는다", async () => {
  let finish, focused;
  const calls = [];
  const checkbox = {
    checked: true, focus() { focused = this; },
    setAttribute(k, v) { this[k] = v; }, removeAttribute(k) { delete this[k]; },
  };
  const input = { value: "가", setAttribute() {}, removeAttribute() {} };
  const form = { dataset: {}, elements: {}, querySelector() {} };
  const send = {}, message = {};
  const submit = runInNewContext([
    "let submitting = false, refitAfterSubmit = false, attempt = null;",
    section(book, "function newIdentity(", "function readPosts("),
    section(book, "function validate(", "function reason("),
    section(book, "async function publish(", "function ask("),
    "submit",
  ].join("\n"), {
    originalConsent: checkbox, originalInput: input, originalForm: form, originalMsg: message,
    send, signal: { aborted: false }, zone: { dataset: {} }, strings: { needConsent: "동의 필요" },
    document: { documentElement: { lang: "ko" } },
    settle() {}, showProgress() {}, hideToast() {}, notify() {}, code429: () => false,
    crypto, local: { write: () => true },
    failureText: () => "요청 실패",
    challenge: () => new Promise(resolve => { finish = resolve; }),
    request: async (...args) => { calls.push(args); throw new Error("mock"); },
  });
  const pending = submit();
  assert.equal(send.disabled, true);
  checkbox.checked = false;
  finish("mock");
  await pending;
  assert.equal(calls.length, 0);
  assert.equal(input.value, "가");
  assert.equal(input.readOnly, false);
  assert.equal(send.disabled, false);
  assert.equal(focused, checkbox);
  assert.equal(message.textContent, "동의 필요");
  assert.equal(checkbox["aria-invalid"], "true");

  checkbox.checked = true;
  const retry = submit();
  finish("mock");
  await retry;
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2].consent, true);
  assert.equal(checkbox["aria-invalid"], undefined);
});

// 12/29 전체 점검 — 목록을 못 읽은 상태에서 글을 남겨도 내 글만 펼치지 않고 실패 표시 · 다시 시도가 남는다
test("방명록 목록을 못 불러온 동안에는 내 글이 있어도 다시 시도를 남긴다", async () => {
  const shown = [];
  const node = (tag, className, text) => ({ tag, text, kids: [], append(...k) { this.kids.push(...k); } });
  const context = {
    sheets: { replaceChildren: (...kids) => shown.push(kids), setAttribute() {} },
    nav: {}, create: node, button: text => node("button", "", text),
    strings: { loading: "읽는 중", loadFailed: "못 읽음", retry: "다시 시도" },
    signal: { aborted: false }, anchor: () => null,
    request: async () => { throw new Error("mock"); },
  };
  const api = runInNewContext([
    'let reading = false, readState = "loading", cursor = null;',
    'const posts = [{ id: "mine", text: "내 글" }], added = new Map(), removed = new Set();',
    section(book, "function render() {", "function settle("),
    section(book, "async function load(", "function navigate("),
    "({ render, load })",
  ].join("\n"), context);
  await api.load();
  const [pane] = shown.at(-1);
  assert.deepEqual(pane.kids.map(k => k.text), ["못 읽음", "다시 시도"]);
  assert.equal(context.nav.hidden, true);
});

test("한도에서 가운데 입력을 잘라낸 뒤 초안이 화면의 글과 같다", () => {
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  const storage = new Map(), ta = new EventTarget(), form = new EventTarget();
  const count = {};
  const el = () => Object.assign(new EventTarget(), { before() {}, appendChild() {}, lastChild: {} });
  Object.assign(ta, {
    value: "", getAttribute: () => "150", focus() {}, blur() {},
    setSelectionRange(start) { this.selectionStart = start; },
  });
  runInNewContext(section(main, 'const DK = "gb-draft"', "let waitingToOpenComposer"), {
    gbTa: ta, gbf: form, gbCnt: { ...el(), querySelector: () => count },
    gbMsg: { classList: { contains: () => false } }, gxPill: null, gbWorker: false,
    document: { activeElement: ta, createElement: el }, H: { lang: "ko" }, setTimeout: fn => fn(),
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
  });
  const full = "가".repeat(149) + "끝";
  ta.value = full;
  ta.dispatchEvent(new Event("input"));
  ta.value = full.slice(0, 4) + "ㄴ" + full.slice(4);
  ta.selectionStart = 5;
  ta.dispatchEvent(new Event("input"));
  assert.equal(ta.value, full);
  assert.equal(count.textContent, "150");
  assert.equal(JSON.parse(storage.get("gb-draft")).t, ta.value);
  ta.value = "";
  form.dispatchEvent(new Event("reset"));
  assert.equal(storage.has("gb-draft"), false);
});

test("프랑스어 방명록은 한 글자를 지워도 글자 수와 되돌리기 단추가 도구 줄 안에서 줄바꿈된다", () => {
  const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  const page = readFileSync(new URL("../docs/fr/guestbook/index.html", import.meta.url), "utf8");
  const label = page.match(/"gb_undo":\s*"([^"]+)"/)[1];
  const button = Object.assign(new EventTarget(), { lastChild: {} });
  const ta = Object.assign(new EventTarget(), { value: "a".repeat(150), getAttribute: () => "150" });
  const count = {};
  runInNewContext(section(main, 'const DK = "gb-draft"', "let waitingToOpenComposer"), {
    gbTa: ta, gbf: new EventTarget(), gbCnt: { before() {}, querySelector: () => count },
    gbMsg: { classList: { contains: () => false } }, gxPill: null, H: { lang: "fr" },
    document: { createElement: tag => tag === "button" ? button : { appendChild() {} } },
    localStorage: { getItem: () => null, setItem() {} }, uiText: key => key === "gb_undo" ? label : "",
  });
  ta.value = ta.value.slice(1);
  ta.dispatchEvent(new Event("input"));
  assert.equal(count.textContent, "149");
  assert.equal(button.hidden, false);
  assert.equal(button.lastChild.textContent, label);
  const mobile = section(css, "main>#guestbook.gx{padding-left:var(--mpad-l)", "#guestbook.gx .gx-fine .send");
  assert.ok(mobile.includes("html:lang(fr) #guestbook .gx-bar .gbback{white-space:normal}"));
  assert.ok(mobile.includes("html:lang(fr) #guestbook .gx-bar .gbback svg{flex:none}"));
  const height = mobile.match(/#guestbook \.gx-bar\{height:([^;]+)/)[1];
  assert.ok(mobile.includes("textarea{height:calc(100% - " + height + ")"));
});

// 12/30 — 보내는 중 떠나거나 답이 늦어도 지우기 열쇠가 남는다
function publisher(request, storage = new Map()) {
  const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  const api = runInNewContext([
    "let attempt = null;",
    section(book, "function mine() {", "function readPosts("),
    "const local = mine();",
    section(book, "async function publish(", "async function submit("),
    "({ publish, local })",
  ].join("\n"), { crypto, localStorage, request, document: { documentElement: { lang: "ko" } } });
  return { ...api, stored: () => JSON.parse(storage.get("gb-mine") || "{}") };
}
const lost = () => { throw new Error("aborted"); };
const refuse = status => { throw Object.assign(new Error("request"), { status }); };

test("방명록 열쇠를 보내기 전에 적어 두고, 답을 잃어도 남긴다", async () => {
  let sent, before;
  const p = publisher(async (path, method, data) => { sent = data; before = p.stored(); lost(); });
  await assert.rejects(p.publish("가", "t", ""));
  assert.match(sent.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(sent.deleteToken, /^[0-9a-f]{64}$/);
  assert.equal(before.tokens[sent.id], sent.deleteToken);
  assert.equal(p.stored().tokens[sent.id], sent.deleteToken);
  assert.equal(p.stored().pending, sent.id);
});

test("방명록 같은 글을 다시 보내면 같은 번호, 고친 글은 새 번호", async () => {
  const sent = [];
  let answer = lost;
  const p = publisher(async (path, method, data) => { sent.push(data); return answer(data); });
  await assert.rejects(p.publish("가", "t1", ""));
  answer = () => refuse(429);
  await assert.rejects(p.publish("가", "t2", ""));
  assert.equal(p.local.get(sent[0].id), sent[0].deleteToken);  // 앞 요청이 실렸을 수 있어 거절돼도 남김
  answer = lost;
  await assert.rejects(p.publish("나", "t3", ""));
  answer = ({ id, deleteToken }) => ({ id, deleteToken });
  assert.equal((await p.publish("나", "t4", "")).id, sent[2].id);
  assert.equal(sent[0].id, sent[1].id);
  assert.notEqual(sent[1].id, sent[2].id);
  assert.equal(sent[2].id, sent[3].id);
  assert.equal(p.stored().pending, undefined);
  assert.deepEqual(Object.keys(p.stored().tokens).sort(), [sent[0].id, sent[2].id].sort());
});

test("방명록 거절된 글의 열쇠는 지우고, 옛 서버가 준 번호 · 열쇠를 쓴다", async () => {
  let answer = () => refuse(422);
  const p = publisher(async () => answer());
  await assert.rejects(p.publish("가", "t", ""));
  assert.deepEqual(p.stored(), {});
  answer = () => ({ id: "old-server", deleteToken: "old-token" });
  assert.deepEqual({ ...await p.publish("가", "t", "") }, { id: "old-server", saved: true });
  assert.deepEqual(p.stored(), { tokens: { "old-server": "old-token" } });
});

test("방명록 다시 왔을 때 실린 글을 내 글로 알아보고 같은 임시 글만 비운다", async () => {
  for (const [typed, draft, cleared] of [["", "내 글", 1], ["내 글", "내 글", 1], ["다른 글", "다른 글", 0]]) {
    const storage = new Map([["gb-mine", JSON.stringify({ tokens: { a: "key" }, pending: "a" })], ["gb-draft", JSON.stringify({ t: draft })]]);
    let resets = 0;
    const api = runInNewContext([
      'let reading = false, readState = "loading", cursor = null, posts = [], submitting = false;',
      "const added = new Map(), removed = new Set();",
      section(book, "function mine() {", "window.mountGuestbookBook"),
      "const local = mine();",
      section(book, "function savedDraft(", "function navigate("),
      "({ load, local })",
    ].join("\n"), {
      localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
      sheets: { setAttribute() {} }, signal: { aborted: false, throwIfAborted() {} }, anchor: () => null,
      render() {}, rebuild() {}, get: () => ({}), prompt: {}, strings: {}, send: {},
      originalInput: { value: typed }, originalForm: { reset() { resets++; } },
      request: async () => ({ posts: [{ id: "a", text: "내 글" }], nextCursor: null, hasHidden: false }),
    });
    await api.load();
    assert.equal(api.local.get("a"), "key");
    assert.equal(api.local.pending(), undefined);
    assert.equal(resets, cleared);
  }
});
