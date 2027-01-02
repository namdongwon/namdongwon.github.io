import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const source = process.env.CONSENT_REF
  ? execFileSync("git", ["show", `${process.env.CONSENT_REF}:src/consent.js`], {
    cwd: new URL("../", import.meta.url), encoding: "utf8",
  })
  : readFileSync(new URL("../src/consent.js", import.meta.url), "utf8");
const id = "G-TESTONLY";
const disableFlag = `ga-disable-${id}`;
const key = "consent-ga";
const allow = JSON.stringify({ p1: true, p2: true, g: true });
const deny = JSON.stringify({ p1: true, p2: true, g: false });

class Target {
  listeners = new Map();
  dataset = {};
  hidden = true;
  addEventListener(type, fn) {
    const callbacks = this.listeners.get(type) || [];
    callbacks.push(fn);
    this.listeners.set(type, callbacks);
  }
  emit(type, event = { target: this }) {
    for (const callback of this.listeners.get(type) || []) callback(event);
  }
  focus() {}
}

function consentPanel(cf = "", clarity = "") {
  const panel = new Target();
  panel.dataset.ga = id;
  if (clarity) panel.dataset.clarity = clarity;
  if (cf) panel.dataset.cf = cf;
  const buttons = new Map();
  const button = selector => {
    if (!buttons.has(selector)) buttons.set(selector, new Target());
    return buttons.get(selector);
  };
  const boxes = new Map([".cz-1", ".cz-2", ".cz-3"].map(selector => {
    const box = new Target();
    box.querySelector = button;
    return [selector, box];
  }));
  const radio = (name, value) => {
    const control = new Target();
    control.dataset.v = String(+value);
    control.closest = () => ({ dataset: { k: name } });
    return control;
  };
  const enableGoogle = radio("g", true);
  const disableGoogle = radio("g", false);
  panel.querySelector = selector => boxes.get(selector);
  panel.querySelectorAll = selector => ({
    ".cz-rd [role=radio]": [enableGoogle, disableGoogle],
    ".cz-sv": [button(".cz-sv")],
  })[selector] || [];
  return { panel, button, enableGoogle, disableGoogle };
}

function page(storage = new Map(), cf = "", clarity = "") {
  const document = new Target();
  const window = new Target();
  const scripts = [];
  document.documentElement = {
    classList: { add() {}, remove() {}, contains: () => false },
  };
  document.body = { children: [] };
  document.cookie = "";
  document.contains = () => false;
  document.querySelector = () => null;
  document.createElement = () => ({ attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } });
  document.head = { appendChild: script => scripts.push(script) };
  const localStorage = {
    getItem: name => storage.get(name) ?? null,
    setItem: (name, value) => storage.set(name, value),
  };
  let consent = consentPanel(cf, clarity);
  document.getElementById = () => consent.panel;
  window.dataLayer = [];
  runInNewContext(source, {
    document, window, localStorage,
    location: new URL("https://namdongwon.com/"), navigator: { webdriver: false },
  });
  const commands = () => window.dataLayer.map(values => Array.from(values));
  const events = () => commands().filter(([command]) => command === "event").map(([, name]) => name);
  const updates = () => commands().filter(([command, action]) => command === "consent" && action === "update")
    .map(([, , settings]) => settings.analytics_storage);
  const chooseGoogle = enabled => {
    document.emit("click", { target: { closest: selector => selector === ".cz-open" } });
    (enabled ? consent.enableGoogle : consent.disableGoogle).emit("click");
    consent.button(".cz-sv").emit("click");
  };
  const sendEvents = () => {
    for (const name of ["search", "search_empty", "search_click", "poem_read", "share"]) {
      document.emit("ndw-ga", { detail: { n: name, q: "synthetic-query" } });
    }
    document.emit("click", {
      target: { closest: selector => selector === "[data-ga-click]" ? { dataset: { gaClick: "synthetic" } } : null },
    });
  };
  const renderPage = replacePanel => {
    document.emit("turbo:before-render");
    if (replacePanel) consent = consentPanel(cf, clarity);
    document.emit("turbo:render");
  };
  const press = (key, repeat = false) => consent.panel.emit("keydown", { key, repeat, preventDefault() {}, stopPropagation() {} });
  const outside = (detail = 1) => {
    consent.panel.emit("pointerdown", { target: consent.panel });
    consent.panel.emit("click", { target: consent.panel, detail });
  };
  return {
    commands, events, updates, scripts, chooseGoogle, sendEvents, renderPage, press, outside,
    grant: () => consent.button(".cz-yes").emit("click"),
    isOpen: () => !consent.panel.hidden,
    blockCookies: () => Object.defineProperty(document, "cookie", {
      get() { throw new DOMException("cookies unavailable", "SecurityError"); },
    }),
    isTagDisabled: () => window[disableFlag] === true,
    cfScripts: () => scripts.filter(s => /cloudflareinsights/.test(s.src || "")),
    notifyStorage: () => window.emit("storage", { key, storageArea: localStorage }),
    restorePage: () => window.emit("pageshow", { persisted: true }),
  };
}

const eventNames = ["search", "search_empty", "search_click", "poem_read", "share", "kyobo_click"];

test("280 폭의 일본어 파트너 목록은 선택 표시가 있어도 두 단추가 한 줄에 들어간다", () => {
  const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
  const page = readFileSync(new URL("../docs/ja/index.html", import.meta.url), "utf8");
  const partner = page.split('class="cz-box cz-3"')[1];
  const pairs = [...partner.matchAll(/<span class="cz-rd"[^>]*>(.*?)<\/span>/g)];
  assert.ok(pairs.length >= 2);
  const narrow = css.split("@media (max-width:319px){")[1].split("\n}")[0];
  const pad = narrow.match(/html:lang\(ja\) \.cz-3 \.cz-rd button\{padding-inline:([\d.]+)em/);
  const font = 12, inset = pad ? Number(pad[1]) * font : 20;
  const box = 280 - 2 * (16 + 1 + 16);
  const available = Math.min(box - 2 * 12, box - 2 * (2 + 12) - 15);
  for (const [, group] of pairs) {
    const labels = [...group.matchAll(/<button[^>]*>([^<]+)<\/button>/g)];
    assert.equal(labels.length, 2);
    // 글자와 선택 표시를 각각 전각 한 자로 넉넉히 잡고 간격, 선, 여백을 더한다.
    const chars = labels.reduce((sum, [, label]) => sum + [...label].length, 1);
    assert.ok(chars * font + 4 + 5 + 4 * (inset + 1) <= available);
  }
});

test("쿠키 읽기가 막혀 있어도 거절과 철회를 마치고 창을 닫는다", () => {
  const storage = new Map();
  const site = page(storage);
  site.blockCookies();
  site.press("Escape");
  assert.equal(site.isOpen(), false);
  assert.equal(JSON.parse(storage.get(key)).g, false);
  assert.equal(site.scripts.length, 0);

  const returning = page(new Map([[key, allow]]));
  returning.blockCookies();
  returning.chooseGoogle(false);
  assert.equal(returning.isOpen(), false);
  assert.equal(returning.isTagDisabled(), true);
  returning.sendEvents();
  assert.deepEqual(returning.events(), []);
});

test("withdrawal suppresses every site event and disables the tag until re-consent", () => {
  const site = page();
  site.sendEvents();
  assert.equal(site.scripts.length, 0);
  assert.deepEqual(site.events(), []);

  site.grant();
  site.sendEvents();
  assert.deepEqual(site.events(), eventNames);

  site.chooseGoogle(false);
  site.sendEvents();
  assert.deepEqual(site.events(), eventNames, "withdrawal must stop new event calls");
  assert.equal(site.isTagDisabled(), true);
  assert.deepEqual(site.updates(), ["denied"]);

  site.chooseGoogle(true);
  assert.equal(site.isTagDisabled(), false);
  assert.deepEqual(site.updates(), ["denied", "granted"]);
  site.sendEvents();
  assert.deepEqual(site.events(), [...eventNames, ...eventNames]);
  assert.equal(site.scripts.length, 1);
  assert.equal(site.commands().filter(([command]) => command === "config").length, 1);
});

test("withdrawal survives Turbo navigation and suppresses tag loading on re-entry", () => {
  const storage = new Map([[key, allow]]);
  const site = page(storage);
  site.chooseGoogle(false);
  site.renderPage(false);
  site.sendEvents();
  site.renderPage(true);
  site.sendEvents();
  assert.deepEqual(site.events(), []);
  assert.equal(site.isTagDisabled(), true);
  assert.deepEqual(site.updates(), ["denied"]);

  const reentry = page(storage);
  reentry.sendEvents();
  assert.equal(reentry.scripts.length, 0);
  assert.equal(reentry.isTagDisabled(), true);
  assert.deepEqual(reentry.events(), []);
});

test("a failed save cannot undo withdrawal on restore or panel replacement", () => {
  const storage = new Map([[key, allow]]);
  const site = page(storage);
  storage.set = () => { throw new Error("storage unavailable"); };
  site.chooseGoogle(false);
  assert.equal(storage.get(key), allow);
  site.restorePage();
  site.sendEvents();
  site.renderPage(true);
  site.sendEvents();
  assert.deepEqual(site.updates(), ["denied"]);
  assert.deepEqual(site.events(), []);
  assert.equal(site.isTagDisabled(), true);

  delete storage.set;
  site.chooseGoogle(true);
  site.restorePage();
  assert.deepEqual(site.updates(), ["denied", "granted"]);
  storage.set(key, deny);
  site.notifyStorage();
  assert.equal(site.isTagDisabled(), true);
});

test("복원 전에 다른 탭에서 철회하면 저장에 실패한 허용보다 새 선택을 따른다", () => {
  const storage = new Map();
  const site = page(storage);
  storage.set = () => { throw new Error("storage unavailable"); };
  site.grant();
  assert.equal(site.isTagDisabled(), false);
  delete storage.set;
  storage.set(key, deny);
  site.restorePage();  // 중단된 동안 storage 이벤트를 받지 못함
  site.sendEvents();
  assert.equal(site.isTagDisabled(), true);
  assert.deepEqual(site.events(), []);
});

test("a storage change or restored page refreshes the active tag's consent", () => {
  const storage = new Map([[key, allow]]);
  const site = page(storage);
  storage.set(key, deny);
  site.notifyStorage();
  site.sendEvents();
  assert.deepEqual(site.events(), []);
  assert.equal(site.isTagDisabled(), true);

  storage.set(key, allow);
  site.restorePage();
  assert.deepEqual(site.updates(), ["denied", "granted"]);
  site.sendEvents();
  assert.deepEqual(site.events(), eventNames);

  storage.delete(key);
  site.restorePage();
  assert.equal(site.isTagDisabled(), true);
  site.sendEvents();
  assert.deepEqual(site.events(), eventNames);
});

// 12/17 Cloudflare Web Analytics 비콘(파트너 f) — 동의(p1 · p2 · f)가 있을 때만 beacon.min.js를 붙임 · 쪽에는 비콘 줄이 없음
const cfToken = "0123456789abcdef0123456789abcdef";
const cfAllow = JSON.stringify({ p1: true, p2: true, g: true, f: true });
const cfNo = JSON.stringify({ p1: true, p2: true, g: true, f: false });
const cfOld = JSON.stringify({ p1: true, p2: true, g: true });  // Cloudflare를 더하기 전에 고른 기기 — f 없음

test("Clarity도 목적 두 개와 파트너가 모두 참인 경우에만 불러온다", () => {
  const choice = { p1: true, p2: true, c: true, g: false };
  const loads = v => page(new Map([[key, JSON.stringify(v)]]), "", "mockonly").scripts.length;
  assert.equal(loads(choice), 1);
  for (const field of ["p1", "p2", "c"]) {
    for (const value of [false, "false", 1, undefined]) {
      assert.equal(loads({ ...choice, [field]: value }), 0, field + " " + String(value));
    }
  }
});

test("cloudflare beacon is added only after consent and only once", () => {
  const none = page(new Map(), cfToken);
  assert.equal(none.cfScripts().length, 0, "no beacon before any choice");
  none.grant();
  const [s] = none.cfScripts();
  assert.equal(none.cfScripts().length, 1);
  assert.equal(s.type, "module");
  assert.equal(s.src, "https://static.cloudflareinsights.com/beacon.min.js");
  assert.equal(s.attrs["data-cf-beacon"], JSON.stringify({ token: cfToken }));
  none.renderPage(false);
  none.renderPage(true);
  assert.equal(none.cfScripts().length, 1, "Turbo navigation must not add a second beacon");
});

test("cloudflare beacon is skipped when refused, when f is missing, or when no token is configured", () => {
  assert.equal(page(new Map([[key, cfNo]]), cfToken).cfScripts().length, 0);
  assert.equal(page(new Map([[key, cfOld]]), cfToken).cfScripts().length, 0, "old stored value is not Cloudflare consent");
  assert.equal(page(new Map([[key, cfAllow]])).cfScripts().length, 0, "no token, no beacon");
  assert.equal(page(new Map([[key, cfAllow]]), cfToken).cfScripts().length, 1, "stored consent loads it on return");
});

// 12/28 첫 창 — 거절 글 단추 없음: 바깥 누르기 · Esc가 거절, 저장한 선택이 있으면 닫기만
for (const [how, act] of [["outside click", site => site.outside()], ["Escape", site => site.press("Escape")]]) {
  test(`first window ${how} refuses when nothing is stored`, () => {
    const storage = new Map();
    const site = page(storage);
    act(site);
    const v = JSON.parse(storage.get(key));
    assert.deepEqual([v.p1, v.p2, v.g], [false, false, false]);
    assert.equal(site.scripts.length, 0, "no tag after refusing");
  });

  test(`first window ${how} only closes when a choice is stored`, () => {
    const old = JSON.stringify({ p1: true, p2: true, g: true });
    const storage = new Map([[key, old]]);  // Cloudflare(f)를 더한 뒤라 첫 창이 다시 뜸
    const site = page(storage, cfToken);
    act(site);
    assert.equal(storage.get(key), old);
  });
}

test("a held key or a second click does not refuse", () => {
  const storage = new Map();
  const site = page(storage);
  site.press("Escape", true);
  site.outside(2);
  assert.equal(storage.has(key), false);
});
