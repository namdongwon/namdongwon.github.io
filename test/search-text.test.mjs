import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const src = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const start = src.indexOf("const K = ", src.indexOf('document.getElementById("sidx")'));
const end = src.indexOf("const VOC = ", start);
assert.ok(start >= 0 && end > start);

// 12/29 전체 점검 — GA4로 보내기 전 거르기(처리방침 '메일 주소나 전화번호처럼 보이는 검색어는 보내지 않아요')
test("점 · 괄호를 넣은 전화번호와 메일 주소는 거르고 날짜 · 판 번호는 보낸다", () => {
  const from = src.indexOf("const DAY_Q = "), to = src.indexOf("const gaSearch = ", from);
  assert.ok(from >= 0 && to > from);
  const privateQ = runInNewContext(src.slice(from, to) + "\nprivateQ", {});
  for (const q of [
    "010-1234-5678", "010 1234 5678", "01012345678", "010.1234.5678", "02.123.4567", "02)123-4567", "(02) 123-4567",
    "010·1234·5678", "010ㆍ1234ㆍ5678", "010/1234/5678", "010_1234_5678", "010–1234–5678", "０１０．１２３４．５６７８",
    "+82 10.1234.5678", "1588.1234", "a@example.com", "a＠example.com", "2026.11.01 010.1234.5678",
  ]) assert.equal(privateQ(q), true, q);
  for (const q of [
    "탁본", "2026.11.01", "2026. 11. 1.", "2026/11/01", "2026.11.01~2026.11.07", "2026.11.01 - 2026.11.07",
    "v1.2.3", "3.14", "12,000,000", "61쪽", "1995 2013", "ISBN 979",
  ]) assert.equal(privateQ(q), q === "1995 2013", q);  // 띄어 쓴 숫자 여덟 자 이상은 전처럼 거름
});

// 12/30 — 'a propos' · 'sobre mi'가 결과 없음이던 것
test("라틴 글자는 악센트 없이 쳐도 찾고, 한글 · 가나 · 키릴은 그대로 가린다", () => {
  const find = runInNewContext(src.slice(start, end) + "\nfind", {
    H: { lang: "fr" }, items: ["À propos", "Sobre mí", "がくや", "Мой", "한글"].map(t => ["sample", t, "", "#sample"]),
  });
  for (const [query, title] of [["a propos", "À propos"], ["sobre mi", "Sobre mí"], ["SOBRE MÍ", "Sobre mí"]]) {
    const rows = find(query);
    assert.equal(rows.length, 1, query);
    assert.equal(rows[0].it[1], title);
    assert.match(rows[0].html, /^<b>.*<\/b>$/);
  }
  assert.equal(find("かくや").length, 0);
  assert.equal(find("Мои").length, 0);
  assert.equal(find("Мой").length, 1);
});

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
