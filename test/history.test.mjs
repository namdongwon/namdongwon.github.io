import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
function part(start, end) {
  const from = main.indexOf(start), to = main.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return main.slice(from, to);
}

test("검색 결과로 다른 페이지에 갔다 돌아와도 다시 연 검색을 닫으면 화면 고정이 풀린다", () => {
  const listeners = {}, style = {}, moves = [], visits = [];
  const srch = {
    hidden: true, style: { setProperty() {} },
    addEventListener(type, fn) { listeners[type] = fn; },
  };
  const context = {
    srch, window: {}, scrollY: 720, gaSent: new Set(), inp: { focus() {} },
    H: { dataset: {}, classList: { add() {}, remove() {} } },
    document: { body: { style, children: [] } },
    addEventListener(type, fn) { listeners[type] = fn; },
    location: { replace(url) { visits.push(url); } },
    scrollTo({ top }) { moves.push(top); },
    res: { contains: () => false }, run() {}, phFit() {},
  };
  runInNewContext([
    part("let leaving = ", "const sq = document.querySelector"),
    "let from, lastQ;",
    part("const others = on => [...document.body.children].forEach(el => { if (el !== srch", "const goTo = href =>"),
    part('srch.addEventListener("click", ev => {\n      const a = ', "// ⌘K"),
    "this.search = { open, shut };",
  ].join("\n"), context);
  const { open, shut } = context.search;
  const a = { href: "/photo/", getAttribute: () => "/photo/", dataset: {} };
  open();
  listeners.click({ target: { closest: () => a }, preventDefault() {} });
  assert.deepEqual(visits, ["/photo/"]);
  assert.equal(style.position, "fixed");
  listeners.pageshow({ persisted: true });
  assert.equal(style.position, "");
  context.scrollY = 300;
  open();
  assert.equal(style.position, "fixed");
  shut(false);
  assert.equal(style.position, "");
  assert.deepEqual(moves, [720, 300]);
});
