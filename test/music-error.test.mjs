import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const start = src.indexOf("(() => {", src.indexOf("// 음악 재생 줄(11/17"));
const end = src.indexOf("// 링크 쪽지(11/19", start);
assert.ok(start >= 0 && end > start);

function el(extra = {}) {
  const names = new Set(), props = {}, on = {};
  return {
    dataset: {}, textContent: "", innerHTML: "", value: 0, on, props,
    classList: { add: n => names.add(n), remove: n => names.delete(n), contains: n => names.has(n), toggle: (n, v) => (v ? names.add(n) : names.delete(n)) },
    style: { setProperty: (k, v) => { props[k] = v; }, removeProperty() {} },
    setAttribute() {},
    addEventListener: (type, fn) => { (on[type] ||= []).push(fn); },
    fire: (type, ev = {}) => (on[type] || []).forEach(fn => fn(ev)),
    querySelector: () => null, querySelectorAll: () => [],
    ...extra,
  };
}

// 12/30 — 곡 파일을 못 받으면 말없이 멈추고 막대가 앞 곡 자리에 남던 것
test("곡을 못 받으면 한 줄로 알리고 막대를 처음으로, 다시 누르면 새로 받는다", () => {
  const loads = [];
  const au = el({ paused: true, error: null, currentTime: 0, duration: NaN, readyState: 0,
    play() { this.paused = false; this.fire("play"); return Promise.resolve(); }, pause() { this.paused = true; this.fire("pause"); } });
  Object.defineProperty(au, "src", { set(v) { loads.push(v); au.error = null; } });
  const parts = { audio: au, ".mu-pl": el(), ".ma-now": el(), ".ma-cur": el(), ".ma-dur": el(), ".ma-seek": el(), ".ma-err": el() };
  const dock = el({ hidden: true, offsetHeight: 0, querySelector: s => parts[s] });
  const album = el();
  const rows = [1, 2].map(n => {
    const b = el(), ti = { firstChild: { textContent: "곡 " + n } };
    const row = el({ id: "mu" + n, closest: () => album, querySelector: s => (s === ".mu-pl" ? b : s === ".ma-ti" ? ti : el()) });
    row.dataset.src = `song${n}.m4a`;
    return row;
  });
  const sec = el({ querySelector: s => (s === ".ma-dock" ? dock : null), querySelectorAll: s => (s === ".ma-ol li" ? rows : []) });
  sec.dataset.error = "곡을 불러오지 못했어요.";
  runInNewContext(src.slice(start, end), {
    H: el(), OFF: [], on() {}, addEventListener() {}, matchMedia: () => ({ matches: false }), window: {}, navigator: {}, location: { hash: "" },
    document: { getElementById: () => sec, documentElement: el(), querySelector: () => null },
  });
  const [err, seek] = [parts[".ma-err"], parts[".ma-seek"]];

  rows[0].fire("click", { target: { closest: () => null } });
  seek.style.setProperty("--p", "70%");
  rows[1].fire("click", { target: { closest: () => null } });
  assert.equal(seek.props["--p"], "0%");

  au.error = { code: 4 };
  au.fire("error");
  assert.equal(err.textContent, "곡을 불러오지 못했어요.");
  assert.ok(err.classList.contains("on"));
  assert.equal(au.paused, true);
  assert.equal(seek.value, 0);
  assert.equal(album.classList.contains("out"), false);

  rows[1].fire("click", { target: { closest: () => null } });
  assert.deepEqual(loads, ["song1.m4a", "song2.m4a", "song2.m4a"]);
  assert.equal(err.classList.contains("on"), false);
});
