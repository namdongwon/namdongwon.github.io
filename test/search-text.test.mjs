import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const start = src.indexOf("const K = ", src.indexOf('document.getElementById("sidx")'));
const end = src.indexOf("const VOC = ", start);
assert.ok(start >= 0 && end > start);

test("긴 제목 안의 이모지나 소문자로 늘어나는 글자 뒤에도 찾은 낱말만 강조한다", () => {
  const prefix = "긴 제목 ".repeat(60);
  for (const [before, word, query] of [
    ["📚 ", "읽기", "읽기"], ["📚 ", "읽기", "ㅇㄱ"], ["📚 ", "읽기", "읽ㄱ"],
    ["", "📚", "📚"], ["İ ", "Book", "book"], ["", "한 글", "한글"],
  ]) {
    const title = prefix + before + word;
    const find = runInNewContext(src.slice(start, end) + "\nfind", {
      H: { lang: "ko" }, items: [["sample", title, "", "#sample"]],
    });
    const rows = find(query);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].html.slice(prefix.length), before + "<b>" + word + "</b>");
    assert.equal(rows[0].html.replace(/<\/?b>/g, ""), title);
  }
});
