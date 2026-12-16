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

function consentPanel() {
  const panel = new Target();
  panel.dataset.ga = id;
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

function page(storage = new Map(), path = "/") {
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
  document.createElement = () => ({});
  document.head = { appendChild: script => scripts.push(script) };
  const location = new URL(path, "https://namdongwon.com/");
  const localStorage = {
    getItem: name => storage.get(name) ?? null,
    setItem: (name, value) => storage.set(name, value),
  };
  let consent = consentPanel();
  document.getElementById = () => consent.panel;
  window.dataLayer = [];
  runInNewContext(source, {
    document, window, localStorage, location, URLSearchParams,
    history: { replaceState: (_, __, path) => { location.href = new URL(path, location); } },
    navigator: { webdriver: false },
  });
  const commands = () => window.dataLayer.map(values => Array.from(values));
  const events = () => commands().filter(([command, name]) => command === "event" && name !== "page_view").map(([, name]) => name);
  const updates = () => commands().filter(([command, action]) => command === "consent" && action === "update")
    .map(([, , settings]) => settings.analytics_storage);
  const chooseGoogle = enabled => {
    document.emit("click", { target: { closest: selector => selector === ".cz-open" } });
    (enabled ? consent.enableGoogle : consent.disableGoogle).emit("click");
    consent.button(".cz-sv").emit("click");
  };
  const sendEvents = () => {
    for (const n of eventNames.slice(0, -1)) {
      document.emit("ndw-ga", { detail: {
        n, r: 3, lang: "ko", m: "copy_link", t: "photo",
        q: "synthetic-query", u: "https://example.test/#synthetic-result", id: "synthetic-content",
      } });
    }
    document.emit("click", {
      target: { closest: selector => selector === "[data-ga-click]" ? { dataset: { gaClick: "synthetic" } } : null },
    });
  };
  const renderPage = (replacePanel, path) => {
    document.emit("turbo:before-render");
    if (path) location.href = new URL(path, location);
    if (replacePanel) consent = consentPanel();
    document.emit("turbo:render");
    document.emit("turbo:load");
  };
  return {
    commands, events, updates, scripts, chooseGoogle, sendEvents, renderPage,
    grant: () => consent.button(".cz-yes").emit("click"),
    isTagDisabled: () => window[disableFlag] === true,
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

test("analytics sends only public page paths and allowed event fields after consent", () => {
  const site = page(new Map(), "/en/photo/?utm_source=synthetic-campaign&q=synthetic-query#synthetic-hash");
  site.sendEvents();
  assert.equal(site.commands().length, 0);
  site.grant();
  site.sendEvents();
  site.renderPage(false, "/ja/music/?q=synthetic-next#synthetic-track");
  site.renderPage(false, "/ja/music/#synthetic-anchor");
  site.renderPage(false, "/synthetic-private/");
  site.sendEvents();
  site.renderPage(false, "/en/photo/?q=synthetic-return");
  site.chooseGoogle(false);
  site.renderPage(false, "/fr/guestbook/#synthetic-anchor");
  site.sendEvents();
  site.chooseGoogle(true);
  const commands = site.commands();
  const config = commands.find(([command]) => command === "config")[2];
  assert.equal(config.send_page_view, false);
  assert.equal(config.page_referrer, "");
  const views = commands.filter(([command, name]) => command === "event" && name === "page_view");
  assert.deepEqual(views.map(([, , fields]) => fields.page_location), [
    "https://namdongwon.com/en/photo/", "https://namdongwon.com/ja/music/",
    "https://namdongwon.com/en/photo/", "https://namdongwon.com/fr/guestbook/",
  ]);
  assert.strictEqual(commands.find(([, name]) => name === "search")[2].results, 3);
  assert.deepEqual(site.events(), eventNames);
  const [searches, others] = [true, false].map(want => commands.filter(([, name]) => /^search/.test(name) === want));
  assert.strictEqual(searches.find(([, name]) => name === "search_click")[2].search_term, "synthetic-query");
  assert.doesNotMatch(JSON.stringify(others), /synthetic-(campaign|query|hash|next|track|anchor|result|content|private|return)/);
  assert.doesNotMatch(JSON.stringify(searches), /synthetic-(campaign|hash|next|track|anchor|content|private|return)/);
});

test("an unlisted page can grant consent without loading the tag before a public page opens", () => {
  const site = page(new Map(), "/en/privacy/2026-10-27/?q=synthetic-query");
  site.grant();
  site.sendEvents();
  assert.equal(site.scripts.length, 0);
  site.renderPage(false, "/en/privacy/");
  assert.equal(site.scripts.length, 1);
  assert.equal(site.commands().find(([, name]) => name === "page_view")[2].page_location, "https://namdongwon.com/en/privacy/");
});
