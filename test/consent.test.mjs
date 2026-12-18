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

function consentPanel(cf = "") {
  const panel = new Target();
  panel.dataset.ga = id;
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

function page(storage = new Map(), cf = "") {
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
  let consent = consentPanel(cf);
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
    if (replacePanel) consent = consentPanel(cf);
    document.emit("turbo:render");
  };
  return {
    commands, events, updates, scripts, chooseGoogle, sendEvents, renderPage,
    grant: () => consent.button(".cz-yes").emit("click"),
    isTagDisabled: () => window[disableFlag] === true,
    cfScripts: () => scripts.filter(s => /cloudflareinsights/.test(s.src || "")),
    notifyStorage: () => window.emit("storage", { key, storageArea: localStorage }),
    restorePage: () => window.emit("pageshow", { persisted: true }),
  };
}

const eventNames = ["search", "search_empty", "search_click", "poem_read", "share", "kyobo_click"];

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
