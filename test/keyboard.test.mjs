import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");

function register(start, end, context) {
  const from = main.indexOf(start), to = main.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  runInNewContext(main.slice(from, to), context);
}

test("사진 선택 띠에서 위아래 키를 쓰면 사진만 바뀌고 뒤 페이지는 넘어가지 않는다", () => {
  let scrubKey, pageKey;
  const selected = [], moves = [];
  class Element { closest() { return null; } }
  const scrub = new Element();
  scrub.addEventListener = (_, fn) => { scrubKey = fn; };
  register('scrub.addEventListener("keydown"', "let on = -1", {
    scrub, strips: [{}, {}, {}], mobileIndex: 1, selectMobile: n => selected.push(n),
  });
  register("const shown = d => !d.hidden", "\n  })();", {
    Element, H: { classList: { contains: () => false }, style: {} },
    document: { querySelector: () => null, querySelectorAll: () => [] },
    addEventListener: (type, fn) => { if (type === "keydown") pageKey = fn; },
    still: () => false, guestbookMoving: false, move: dir => moves.push(dir),
  });
  for (const key of ["ArrowUp", "ArrowDown"]) {
    const ev = { key, target: scrub, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    scrubKey(ev);
    assert.equal(ev.defaultPrevented, true);
    pageKey(ev);
  }
  assert.deepEqual(selected, [2, 0]);
  assert.deepEqual(moves, []);
  for (const key of ["ArrowUp", "ArrowDown"]) pageKey({ key, target: new Element(), preventDefault() {} });
  assert.deepEqual(moves, [-1, 1]);
});

test("방명록 확인 창과 영상 안내 패널 위에는 물음표로 단축키 안내가 겹쳐 열리지 않는다", () => {
  let keydown, opened = 0, prevented = 0;
  const dialog = { tagName: "DIALOG", open: true };
  const panel = { tagName: "DIV", hidden: true };
  const H = { className: "", classList: { contains: name => H.className.split(" ").includes(name) } };
  const document = {
    activeElement: { tagName: "BUTTON" },
    querySelector: sel => sel === "dialog[open]" && dialog.open ? dialog : null,
    querySelectorAll: sel => sel === '[aria-modal="true"]' ? [panel] : [],
  };
  register('const row = document.querySelector(".colo .ksh-b")', "\n  })();", {
    H, document, dlg: null, open: () => opened++,
    addEventListener: (_, fn) => { keydown = fn; },
  });
  const press = () => {
    opened = prevented = 0;
    keydown({ key: "?", preventDefault: () => prevented++ });
    return [opened, prevented];
  };
  const confirming = press();
  dialog.open = false;
  const afterConfirm = press();
  H.className = "vx-lock";
  panel.hidden = false;
  const watching = press();
  H.className = "";
  panel.hidden = true;
  assert.deepEqual([confirming, afterConfirm, watching, press()], [[0, 0], [1, 1], [0, 0], [1, 1]]);
});
