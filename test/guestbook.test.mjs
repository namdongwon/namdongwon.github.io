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
    "let submitting = false, refitAfterSubmit = false;",
    section(book, "function validate(", "function reason("),
    section(book, "async function submit(", "function ask("),
    "submit",
  ].join("\n"), {
    originalConsent: checkbox, originalInput: input, originalForm: form, originalMsg: message,
    send, signal: { aborted: false }, zone: { dataset: {} }, strings: { needConsent: "동의 필요" },
    document: { documentElement: { lang: "ko" } },
    settle() {}, showProgress() {}, hideToast() {}, notify() {}, code429: () => false,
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
