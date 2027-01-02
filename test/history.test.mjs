import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");

test("첫 화면의 옛 질문 주소는 언어와 쿼리만 유지해 연락 페이지로 간다", () => {
  const build = readFileSync(new URL("../build.py", import.meta.url), "utf8");
  const block = build.match(/OLD_HASH_JS = \(([\s\S]*?)\nHEAD_JS,/)[1];
  const route = [...block.matchAll(/^\s*'([^']+)'/gm)]
    .map(([, s]) => s.replaceAll("\\\\", "\\")).join("");
  function redirect(pathname, hash, search = "") {
    const calls = [];
    runInNewContext(route, { location: { pathname, hash, search, replace: url => calls.push(url) } });
    return calls;
  }
  for (const base of ["/", "/en/", "/ja/", "/ru/", "/es/", "/fr/"]) {
    const page = readFileSync(new URL("../docs" + base + "contact/index.html", import.meta.url), "utf8");
    assert.ok(page.includes('id="contact"') && !/id="fq\d+"/.test(page));
    for (let n = 1; n <= 5; n++) {
      assert.deepEqual(redirect(base, "#fq" + n), [base + "contact/"]);
      assert.deepEqual(redirect(base + "index.html", "#fq" + n, "?q=a%23b&x=2"),
        [base + "contact/?q=a%23b&x=2"]);
    }
    assert.deepEqual(redirect(base, "#contact", "?x=1"), [base + "contact/?x=1#contact"]);
    assert.deepEqual(redirect(base, "#bookcard"), [base + "book/#bookcard"]);
    assert.deepEqual(redirect(base, "#toc"), [base + "book/"]);
    assert.deepEqual(redirect(base, "#fq1x"), []);
    assert.deepEqual(redirect(base + "contact/", "#fq1"), []);
  }
});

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

// 12/29 — 휴대폰 메뉴를 연 채 뒤로 가면 메뉴만 닫힘. 기록 · 뒤로 가기(늦게 옴)를 흉내 냄
function menuWorld() {
  const stack = [{ page: "/about/" }], watch = new Map(), pops = [], docClicks = [], timers = [];
  let at = 0, pending = 0;
  const history = {
    scrollRestoration: "manual",
    get state() { return stack[at]; },
    pushState(s) { stack.splice(at + 1, stack.length, s); at++; },
    replaceState(s) { stack[at] = s; },
    back() { pending++; },
  };
  const win = node => new Proxy(node, { set(o, k, v) { o[k] = v; if (k === "hidden") watch.get(o.proxy)?.(); return true; } });
  const make = () => { const o = { hidden: true }; o.proxy = win(o); return o.proxy; };
  const mnu = make(), srch = make(), mb = { click() { mnu.hidden = !mnu.hidden; } };
  const context = {
    history, mnu, mb, srch, window: { Turbo: { session: {} } }, location: { hash: "" }, leaving: false, performance: {},
    document: { querySelector: s => s === ".mnu" ? mnu : s === ".top .mb" ? mb : s === ".srch" ? srch : s === ".srch .x" ? { click() { srch.hidden = true; } } : null },
    setTimeout(fn) { timers.push(fn); },
    MutationObserver: class { constructor(fn) { this.fn = fn; } observe(el) { watch.set(el, this.fn); } },
    addEventListener(type, fn) { if (type === "popstate") pops.push(fn); },
    docOn(type, fn) { if (type === "click") docClicks.push(fn); },
    menu(on) { mnu.hidden = !on; },
  };
  runInNewContext([
    "let closeMobileMenuForSearch, mnuLayer = null;",
    part("// ▼ 메뉴 기록 칸", "// ▲ 메뉴 기록 칸"),
    part("const backClose = (", "// ── 마우스 반응 열"),
    "this.toSearch = () => closeMobileMenuForSearch();",
  ].join("\n"), context);
  const run = () => { while (timers.length) timers.shift()(); };
  return {
    history, mnu, srch, mb, toSearch: context.toSearch, depth: () => at, pending: () => pending,
    pop() { assert.ok(pending > 0, "뒤로 가기가 없음"); pending--; at--; pops.forEach(f => f()); run(); },
    userBack() { pending++; this.pop(); },
    tap(a) {
      const ev = { button: 0, defaultPrevented: false, target: { closest: () => a }, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
      docClicks.forEach(f => f(ev));
      return ev.defaultPrevented;
    },
  };
}
const link = (more = {}) => ({ protocol: "https:", target: "", hasAttribute: () => false, clicks: 0, click() { this.clicks++; }, ...more });

test("휴대폰 메뉴를 연 채 뒤로 가면 메뉴만 닫히고, 단추로 닫으면 쌓은 칸을 걷는다", () => {
  const w = menuWorld();
  w.mb.click();
  assert.equal(w.depth(), 1);
  w.userBack();
  assert.equal(w.mnu.hidden, true);
  assert.deepEqual([w.depth(), w.pending()], [0, 0]);
  w.mb.click();
  w.mb.click();
  assert.equal(w.pending(), 1);
  w.pop();
  assert.deepEqual([w.depth(), w.pending()], [0, 0]);
});

test("메뉴를 닫자마자 다시 열면 걷는 뒤로 가기가 온 뒤에 칸을 새로 쌓는다", () => {
  const w = menuWorld();
  w.mb.click();
  w.mb.click();
  w.mb.click();
  assert.deepEqual([w.depth(), w.pending()], [1, 1]);
  w.pop();
  assert.equal(w.mnu.hidden, false);
  assert.deepEqual([w.depth(), w.history.state.layer], [1, ".mnu"]);
});

test("메뉴 링크는 칸을 먼저 걷고 같은 링크를 다시 누르며, 두 번 눌러도 한 번만 뒤로 간다", () => {
  const w = menuWorld(), a = link();
  w.mb.click();
  assert.equal(w.tap(a), true);
  assert.equal(w.tap(a), true);
  assert.deepEqual([w.pending(), a.clicks], [1, 0]);
  w.pop();
  assert.deepEqual([w.depth(), a.clicks, w.mnu.hidden], [0, 1, false]);
  assert.equal(w.tap(a), false);  // 다시 누른 것은 그대로 지나감
});

test("새 창 링크와 메일 링크는 메뉴의 기록 칸을 건드리지 않는다", () => {
  const w = menuWorld();
  w.mb.click();
  assert.equal(w.tap(link({ target: "_blank" })), false);
  assert.equal(w.tap(link({ protocol: "mailto:" })), false);
  assert.equal(w.pending(), 0);
});

test("메뉴에서 검색을 열면 메뉴의 칸을 검색이 이어받아 뒤로 가기 한 번에 검색만 닫힌다", () => {
  const w = menuWorld();
  w.mb.click();
  w.toSearch();
  w.srch.hidden = false;
  assert.equal(w.mnu.hidden, true);
  assert.deepEqual([w.depth(), w.pending(), w.history.state.layer], [1, 0, ".srch"]);
  w.userBack();
  assert.equal(w.srch.hidden, true);
  assert.deepEqual([w.depth(), w.pending()], [0, 0]);
});
