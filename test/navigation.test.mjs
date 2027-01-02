import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");

// 페이지 초기화나 외부 접속 없이 해당 이벤트 처리 부분만 등록한다.
function handlers(start, end, context) {
  const from = main.indexOf(start), to = main.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  runInNewContext(main.slice(from, to), context);
}

test("검색 단축키는 닫힌 책 창을 무시하고 열린 안내·동의 창 뒤에는 작동하지 않는다", () => {
  let keydown, opened = 0;
  const srch = { tagName: "DIV", hidden: true };
  const book = { tagName: "DIALOG", hidden: false, open: false };
  const help = { tagName: "DIALOG", hidden: false, open: false };
  const consent = { tagName: "DIV", hidden: true };
  const modals = [srch, consent, book];
  const document = {
    querySelectorAll: s => s === '[aria-modal="true"]' ? modals : [],
    querySelector: s => s === "dialog[open]" ? [book, help].find(d => d.open) : null,
  };
  handlers('docOn("keydown", ev => {\n      if (ev.key === "Escape" && !srch.hidden)', "\n  }", {
    document, srch, Element: class {}, docOn: (_, fn) => { keydown = fn; },
    closeMobileMenuForSearch: () => null, open: () => opened++,
  });
  const shortcuts = () => {
    opened = 0;
    keydown({ key: "/", preventDefault() {} });
    keydown({ key: "k", ctrlKey: true, preventDefault() {} });
    keydown({ code: "KeyK", metaKey: true, preventDefault() {} });
    return opened;
  };
  const closed = shortcuts();
  book.open = true;
  const reading = shortcuts();
  book.open = false;
  modals.pop();  // 책 창을 만들지 않은 페이지
  help.open = true;
  const helping = shortcuts();
  help.open = false;
  consent.hidden = false;
  assert.deepEqual([closed, reading, helping, shortcuts()], [3, 0, 0, 0]);
});

test("언어 목록은 사이트나 운영체제에서 동작을 줄이면 사라짐 시간을 기다리지 않는다", () => {
  function delay(os, site) {
    const queue = [], classes = new Set();
    const picker = {
      querySelector: () => ({ addEventListener() {} }),
      addEventListener(event, fn) { this[event] = fn; },
      classList: { add: c => classes.add(c), contains: c => classes.has(c), remove: c => classes.delete(c) },
    };
    handlers('document.querySelectorAll(".lsw").forEach', "// 11/28", {
      document: { querySelectorAll: () => [picker] }, docOn() {},
      H: { getAttribute: () => site ? "reduce" : null },
      matchMedia: q => ({ matches: q.includes("hover") || os }), reduce: site || os,
      setTimeout(fn, ms) { queue.push({ fn, ms }); }, clearTimeout() {},
    });
    picker.pointerenter({ pointerType: "mouse" });
    picker.pointerleave({ pointerType: "mouse" });
    assert.equal(picker.open, true);
    const grace = queue.shift();
    assert.equal(grace.ms, 250);
    grace.fn();
    const fade = queue.shift();
    fade?.fn();
    assert.equal(picker.open, false);
    return fade?.ms ?? 0;
  }
  assert.deepEqual([delay(false, false), delay(true, false), delay(false, true)], [300, 0, 0]);
});

test("바닥글 언어 목록은 위쪽에 공간이 모자랄 때만 안에서 스크롤한다", () => {
  const events = {}, fold = {}, classes = new Set(), css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
  let bottom = 190.5, hidden = true;
  const list = {
    style: {}, scrollTop: 0,
    getBoundingClientRect: () => ({ bottom }),
    get offsetHeight() { return Math.min(274, parseInt(this.style.maxHeight) || 274); },
    get clientHeight() { return this.offsetHeight - 2; },
    get scrollHeight() { return 272; },
  };
  const lsw = {
    open: true, querySelector: () => list,
    addEventListener: (type, fn) => { events[type] = fn; },
    classList: {
      contains: c => classes.has(c),
      toggle: (c, active) => active ? classes.add(c) : classes.delete(c),
    },
  };
  handlers("const fitLanguages = ", "const setSt = ", {
    lsw, top: { classList: { contains: () => hidden }, offsetHeight: 48 },
    tbH: () => 6, window: {}, addEventListener: (type, fn) => { events[type] = fn; },
    fold, ResizeObserver: class {
      constructor(fn) { this.fn = fn; }
      observe(el) { if (el === fold) events.fold = this.fn; }
    },
  });
  events.toggle();
  assert.ok(classes.has("ls-scroll"));
  assert.equal(list.style.maxHeight, "184px");
  assert.ok(css.includes(".lsw.ls-scroll ul{overflow-y:auto"));
  assert.ok(css.includes(".lsw.ls-scroll ul::before{content:none}"));
  list.scrollTop = 60;
  hidden = false;
  events.resize();
  assert.equal(list.style.maxHeight, "142px");
  assert.equal(list.scrollTop, 60);
  // 설정이 함께 접히면 창 크기가 그대로여도 목록 아래끝이 올라간다.
  bottom = 159;
  events.fold?.();
  assert.equal(list.style.maxHeight, "111px");
  bottom = 720;
  events.resize();
  assert.equal(list.style.maxHeight, "");
  assert.ok(!classes.has("ls-scroll"));
  events.toggle();
  assert.equal(list.scrollTop, 0);
});

test("마지막 메뉴에서 Tab을 누르면 닫힌 목록 안의 링크 대신 언어 선택 단추로 간다", () => {
  const document = {};
  const focusable = label => ({ label, focus() { document.activeElement = this; } });
  const current = { ...focusable("card"), tabIndex: 0 };
  const trigger = focusable("summary"), hidden = { label: "link", focus() {} };
  const navA = ["music", "guestbook"].map(pg => ({ ...focusable(pg), dataset: { pg } }));
  const mmTop = {
    querySelector(selector) {
      const selectors = selector.split(/,\s*/);
      // 실제 .act 순서대로 언어 summary, 닫힌 목록 안 링크, 검색 단추를 놓는다.
      if (selectors.some(s => s.endsWith("summary"))) return trigger;
      if (selectors.includes(".act a")) return hidden;
      return focusable("search");
    },
  };
  for (const [cur, dest] of [["music", "guestbook"], ["guestbook", "summary"]]) {
    let keydown, closed = 0;
    const mm = { addEventListener: (_, fn) => { keydown = fn; } };
    current.focus();
    handlers("const links = () => { const p = panes.find", 'mmTop.addEventListener("focusin"', {
      document, kBtn: [], mm, mmTop, navA, cur, byKey: null,
      panes: [{ hidden: false, querySelectorAll: () => [current] }], close() { closed++; },
    });
    keydown({ key: "Tab", preventDefault() {} });
    assert.equal(document.activeElement.label, dest);
    assert.equal(closed, 1);
  }
});

test("모바일 메뉴와 단축키 안내에서는 한 화면 넘김이 스크롤을 가로채지 않는다", () => {
  const listeners = {}, classes = new Set();
  let dialog = null, moved = 0, prevented = 0;
  const context = {
    H: { classList: { contains: name => classes.has(name) }, style: { overflow: "" } },
    document: { querySelectorAll: () => [], querySelector: s => s === "dialog[open]" ? dialog : null },
    Element: class { closest() { return null; } },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    still: () => false, guestbookMoving: false, move: () => moved++,
    lastWheel: 0, movedAt: 0, lastAbs: 0, lastDir: 0, busy: false, armed: true,
    pend: 0, motionDir: 0, performance: { now: () => 1000 },
  };
  handlers("const shown = d => !d.hidden", "\n  })();", context);
  function scroll() {
    moved = prevented = 0;
    context.lastWheel = 0;
    const event = { target: new context.Element(), preventDefault: () => prevented++ };
    listeners.wheel({ ...event, deltaX: 0, deltaY: 40 });
    listeners.keydown({ ...event, key: "PageDown" });
    listeners.keydown({ ...event, key: "ArrowUp" });
    return [moved, prevented];
  }
  classes.add("mnu-on");
  const menu = scroll();
  classes.clear();
  dialog = { open: true };
  const help = scroll();
  dialog = null;
  assert.deepEqual([menu, help, scroll()], [[0, 0], [0, 0], [3, 3]]);
});

test("메뉴 안에서 Tab과 Shift+Tab은 탐색에서 제외한 사진을 건너뛴다", () => {
  const document = {};
  const item = tabIndex => ({
    tabIndex, focus() { document.activeElement = this; },
    addEventListener(type, fn) { if (type === "keydown") this.keydown = fn; },
  });
  const trigger = item(0), mm = item(-1), photo = item(-1), link = item(0);
  trigger.dataset = { mk: "" };
  const anchors = [photo, link];
  handlers("const links = () => { const p = panes.find", 'mmTop.addEventListener("focusin"', {
    document, kBtn: [trigger], mm, cur: "", panes: [{ hidden: false, querySelectorAll: () => anchors }],
  });
  const tab = { key: "Tab", preventDefault() { this.prevented = true; } };
  trigger.keydown(tab);
  assert.equal(document.activeElement, link);
  assert.equal(tab.prevented, true);
  mm.keydown({ ...tab, shiftKey: true });
  assert.equal(document.activeElement, trigger);

  anchors.pop();
  tab.prevented = false;
  trigger.keydown(tab);
  assert.equal(tab.prevented, false);
  photo.focus();
  mm.keydown(tab);
  assert.equal(tab.prevented, false);
});

test("연락하기의 복사 명령이 실패해도 숨은 입력칸을 남기지 않는다", () => {
  const fields = new Set(), outcomes = [];
  const document = {
    createElement: () => ({
      style: {}, setAttribute() {}, select() {}, remove() { fields.delete(this); },
    }),
    body: { append: node => fields.add(node) },
    execCommand() { throw new Error("unavailable"); },
  };
  const from = main.indexOf("const old = () => {", main.indexOf('const ct = document.querySelector("#contact.ct")'));
  const to = main.indexOf('li.querySelectorAll(".ct-copy")', from);
  assert.ok(from >= 0 && to > from);
  const copy = runInNewContext(main.slice(from, to) + "old", {
    document, m: "mock", say: ok => outcomes.push(ok),
  });
  copy();
  copy();
  assert.equal(fields.size, 0);
  document.execCommand = () => true;
  copy();
  assert.deepEqual(outcomes, [false, false, true]);
  assert.equal(fields.size, 0);
});
