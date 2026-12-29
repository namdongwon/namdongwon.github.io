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
