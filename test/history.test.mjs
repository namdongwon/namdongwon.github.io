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
    srch, window: {}, history: { state: null }, scrollY: 720, gaSent: new Set(), inp: { focus() {} },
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

test("잘못 인코딩한 주소 조각도 초기화와 링크 클릭을 중단시키지 않는다", () => {
  for (const [hash, expected] of [["#100%", "100%"], ["#%EA%B0", "%EA%B0"], ["#%ED%95%9C", "한"], ["#t23", "t23"]]) {
    const ids = [];
    let click;
    const context = {
      location: { hash }, document: { getElementById(id) { ids.push(id); return null; } },
      docOn(_, fn) { click = fn; }, addEventListener() {},
    };
    runInNewContext([
      part("const H = document.documentElement;", "const reduce = matchMedia"),
      part('addEventListener("hashchange", () => {\n    if (!location.hash) return;', "// 뒤로 가기로 창 닫기"),
    ].join("\n"), context);
    click({ target: { closest: () => ({ getAttribute: () => hash }) } });
    assert.deepEqual(ids, [expected, expected]);
  }
});

test("공유 주소에서 바로 열린 사진도 뒤로 가기 한 번으로 닫힌다", () => {
  const entries = [], location = new URL("https://example.invalid/photo/#v-sample-1");
  const node = () => ({
    classList: { add() {}, remove() {} }, style: {},
    append() {}, setAttribute() {}, addEventListener() {}, focus() {},
    querySelectorAll: () => [], querySelector: () => null, matches: () => false,
  });
  const pv = { ...node(), hidden: true };
  let changed, back;
  const history = {
    replaceState(_state, _title, path) { location.href = new URL(path, location.href).href; },
    pushState(state) { entries.push(state.layer); },
  };
  const x = { ...node(), click() { pv.hidden = true; } };
  const context = {
    history, window: {}, location, posts: [["sample"]], pid: () => "sample",
    document: { createElement: node, querySelector(s) {
      if (s === ".pv") return pv;
      if (s === ".pvx") return x;
      if (s.startsWith("#photo .pop")) return node();
      return null;
    } },
    x, pv, H: node(), view: node(), foot: node(), dots: node(), side: null,
    info: [], pcaps: [], reduce: true, wide: () => false, uiText: (_, s) => s,
    upd() {}, pin() {}, others() {}, setTimeout(fn) { fn(); }, requestAnimationFrame(fn) { fn(); },
    performance: {}, leaving: false,
    addEventListener(type, fn) { if (type === "popstate") back = fn; },
    MutationObserver: class {
      constructor(fn) { changed = fn; }
      observe(el) { assert.equal(el, pv); }
    },
  };
  runInNewContext([
    "let from, n, cur, shutT = 0;",
    part("const open = (i, btn, start = 0)", "const shut = () =>"),
    part("const vh = /^#v-", "\n  }"),
    part("const backClose = (", "// ── 마우스 반응 열"),
  ].join("\n"), context);
  assert.equal(location.hash, "");
  assert.equal(pv.hidden, false);
  assert.deepEqual(entries, [".pv"]);
  back();
  changed();
  assert.equal(pv.hidden, true);
  assert.deepEqual(entries, [".pv"]);
});

test("검색 사진 주소에서 열린 창을 새로 고쳐도 같은 기록 칸을 한 번만 쓴다", () => {
  const pv = { hidden: false }, pushes = [], replacements = [];
  let back;
  const context = {
    window: {},
    location: { hash: "#p3" },
    document: { querySelector: s => s === ".pv" ? pv : s === ".pvx" ? { click: () => { pv.hidden = true; } } : null },
    performance: { getEntriesByType: () => [{ type: "reload" }] },
    sessionStorage: { getItem: () => ".pv", setItem() {} },
    history: {
      pushState: s => pushes.push(s.layer),
      replaceState: s => replacements.push(s.layer),
    },
    setTimeout(fn) { fn(); },
    MutationObserver: class { observe() {} },
    addEventListener(type, fn) { if (type === "popstate") back = fn; },
  };
  runInNewContext(part("const backClose = (", "// ── 마우스 반응 열"), context);
  assert.deepEqual(pushes, []);
  assert.deepEqual(replacements, [".pv"]);
  back();
  assert.equal(pv.hidden, true);
});


test("찾기 칸 위에서 다른 페이지로 갈 때는 칸을 걷고 화면 고정을 푼 뒤 옮긴다", () => {
  const listeners = {}, win = {}, style = {}, steps = [];
  const srch = { hidden: true, style: { setProperty() {} }, addEventListener(type, fn) { listeners[type] = fn; } };
  const history = { state: { layer: ".srch" }, scrollRestoration: "manual", back() { steps.push("back"); } };
  const context = {
    srch, history, scrollY: 720, gaSent: new Set(), inp: { focus() {} },
    window: { addEventListener(type, fn) { win[type] = fn; } }, setTimeout(fn) { fn(); },
    H: { dataset: {}, classList: { add() {}, remove() {} } },
    document: { body: { style, children: [] } },
    addEventListener() {},
    location: { replace() { steps.push("replace"); }, assign(url) { steps.push(["assign", url, style.position, history.scrollRestoration]); } },
    scrollTo({ top }) { steps.push(["scroll", top]); },
    res: { contains: () => false }, run() {}, phFit() {},
  };
  runInNewContext([
    part("let leaving = ", "const sq = document.querySelector"),
    "let from, lastQ;",
    part("const others = on => [...document.body.children].forEach(el => { if (el !== srch", "const goTo = href =>"),
    part('srch.addEventListener("click", ev => {\n      const a = ', "// ⌘K"),
    "this.search = { open };",
  ].join("\n"), context);
  context.search.open();
  const a = { href: "/photo/", getAttribute: () => "/photo/", dataset: {} };
  listeners.click({ target: { closest: () => a }, preventDefault() {} });
  assert.deepEqual(steps, ["back"]);
  win.popstate();
  assert.deepEqual(steps, ["back", ["scroll", 720], ["assign", "/photo/", "", "auto"]]);
});

test("Turbo가 있는 페이지는 뒤로 가기 뒤에도 자리 되살리기를 Turbo에 맡긴다", () => {
  for (const [window_, expected] of [[{ Turbo: { session: {} } }, "manual"], [{}, "auto"]]) {
    let back;
    const history = { scrollRestoration: "manual" };
    const context = {
      window: window_, history, location: { hash: "" }, performance: {},
      document: { querySelector: () => null }, setTimeout(fn) { fn(); },
      MutationObserver: class { observe() {} },
      addEventListener(type, fn) { if (type === "popstate") back = fn; },
    };
    runInNewContext(part("const backClose = (", "// ── 마우스 반응 열") + '\nbackClose(".x", { hidden: true }, {});', context);
    back();
    assert.equal(history.scrollRestoration, expected);
  }
});
