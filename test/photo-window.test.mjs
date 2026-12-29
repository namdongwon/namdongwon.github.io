import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
function part(start, end, after = "") {
  const first = source.indexOf(after);
  const a = source.indexOf(start, first), b = source.indexOf(end, a);
  assert.ok(first >= 0 && a >= 0 && b > a, start);
  return source.slice(a, b);
}

test("사진을 넘기던 중 닫으면 예약한 이동이나 닫는 동안의 방향키가 창을 다시 열지 않는다", () => {
  const script = [
    part("let hopT =", "const pin ="),
    part("let shutT =", "const near =", "let hopT ="),
    part("const shut = () =>", 'document.querySelectorAll("#photo :is', "let hopT ="),
    part('docOn("keydown"', "const vh =", 'view.addEventListener("touchcancel"'),
  ].join("\n");
  function run(keys, reduce) {
    const timers = new Map(), classes = new Set(["on"]);
    const pv = { hidden: false, classList: { add: c => classes.add(c), remove: (...cs) => cs.forEach(c => classes.delete(c)) } };
    let id = 0, keydown, opened = 0, returned = 0;
    runInNewContext(script, {
      docOn: (_, fn) => { keydown = fn; }, pv, H: { classList: { remove() {} } },
      document: { querySelector: () => ({}) }, prev: {}, next: {}, zm: { z: 1 },
      view: { scrollLeft: 0, clientWidth: 100 }, cur: 0, posts: [["a"], ["b"]], n: 1, reduce,
      others() {}, from: { focus() { returned++; } }, open() { opened++; },
      setTimeout(fn, ms) { timers.set(++id, { fn, ms }); return id; },
      clearTimeout(key) { timers.delete(key); },
    });
    for (const key of keys) keydown({ key, preventDefault() {} });
    while (timers.size) {
      const [key, task] = [...timers].sort((a, b) => a[1].ms - b[1].ms)[0];
      timers.delete(key);
      task.fn();
    }
    return [opened, returned, pv.hidden, classes.has("hop")];
  }
  for (const reduce of [false, true]) {
    assert.deepEqual(run(["ArrowRight"], reduce), [1, 0, false, false]);
    assert.deepEqual(run(["ArrowRight", "Escape"], reduce), [0, 1, true, false]);
    assert.deepEqual(run(["Escape", "ArrowRight"], reduce), [0, 1, true, false]);
  }
});

test("중간 사진을 바로 열 때 현재와 양옆만 요청하고 역방향 이동도 한 장 앞서 준비한다", () => {
  const script = part("list.forEach((src, k) =>", "foot.innerHTML =", "let hopT =")
    + part('view.addEventListener("scroll", () =>', "let shutT =", "let hopT =");
  for (const start of [0, 4, 7]) {
    const list = Array.from({ length: 8 }, (_, i) => "pic-" + i);
    const requests = [];
    const view = {
      children: [], clientWidth: 100, scrollLeft: start * 100,
      append(f) { this.children.push(f); },
      addEventListener(type, fn) { this[type] = fn; },
    };
    const document = {
      createElement: () => ({
        dataset: {}, setAttribute() {}, addEventListener() {},
        append(ph, im) { this.querySelector = () => im; },
        set src(url) { requests.push(url); },
        removeAttribute() { delete this.dataset.src; },
      }),
    };
    runInNewContext(script, {
      document, view, list, start, sim: {}, alt: "photo", sceneAlt: "", uiText: () => "sample",
      i: 0, n: list.length, info: [],
    });
    assert.deepEqual(requests, list.filter((_, k) => Math.abs(k - start) <= 1));
    for (const k of [start, start - 1, start - 2, start + 1].filter(k => k >= 0 && k < list.length)) {
      view.scrollLeft = k * view.clientWidth;
      view.scroll();
      for (const j of [k - 1, k, k + 1]) {
        if (list[j]) assert.ok(requests.includes(list[j]), "인접 사진 누락 " + j);
      }
    }
    assert.equal(new Set(requests).size, requests.length);
  }
});
