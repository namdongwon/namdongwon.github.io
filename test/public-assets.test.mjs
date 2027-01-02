import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const build = read("build.py");

test("로코코에는 원고에서 쓰는 화면과 공개 출처만 복사한다", () => {
  const rc = JSON.parse(read("content/rococo.json"));
  const shots = new Set([rc.shot_home, ...rc.features.map(f => f.shot)].filter(Boolean));
  const notice = "출처.txt";
  const dir = "img/rococo/";
  const files = readdirSync(new URL("../docs/assets/" + dir, import.meta.url));
  assert.deepEqual(files.map(f => f.normalize()).sort(), [...shots, notice].sort());
  for (const file of [...shots, notice]) {
    assert.ok(readFileSync(new URL("../content/" + dir + file, import.meta.url))
      .equals(readFileSync(new URL("../docs/assets/" + dir + file, import.meta.url))));
  }
  const credit = read("content/" + dir + notice).trim();
  assert.ok(credit === "로코코 앱 화면 캡처");
  assert.ok(!build.includes('copytree(CONTENT / "img/rococo"'));
  assert.ok(build.includes('shots = {rc.get("shot_home")'));
  assert.ok(build.includes("shot.name in shots and re.fullmatch"));
  // 같은 이름의 원본에 메모를 덧붙여도 그 파일 전체가 다시 공개되지 않아야 한다.
  assert.ok(!build.includes("copy2(notice,"));
  const guard = build.indexOf('if credit.strip() != "' + credit + '":');
  assert.ok(guard >= 0 && guard < build.indexOf("shutil.rmtree(DOCS)"));
  assert.ok(build.includes("(rc_out / notice.name).write_text(credit,"));
});

test("사진은 공개 목록에서 읽고 선별 기록은 다시 추적하지 않는다", () => {
  assert.ok(read(".gitignore").split(/\r?\n/).includes("/content/photo_pick.json"));
  assert.ok(build.includes('load("photos.json")'));
  const refs = build.split("\n").filter(line => line.includes("photo_pick.json"));
  assert.ok(refs.length === 1 && refs[0].startsWith("JA_SKIP = "));
});

test("오프라인 안내에는 언어별 문구만 삽입하고 로컬 경로를 남기지 않는다", () => {
  const source = read("src/sw.js"), worker = read("docs/sw.js");
  const text = worker.match(/^const TEXT = (.*);$/m)[1];
  assert.deepEqual(JSON.parse(text), JSON.parse(read("content/ui.json")).offline);
  assert.ok(source.replace("__TEXT__", () => text) === worker);
  for (const code of [source, build, read("src/main.js"), read("src/style.css")]) {
    assert.ok(!/(?:~|\/Users)\/|\/private\/tmp\//.test(code));
  }
});

test("출처와 원고 설명에는 로컬 경로나 작업 지시를 싣지 않는다", () => {
  const versions = readdirSync(new URL("../content/privacy_versions/", import.meta.url))
    .filter(f => f.endsWith(".json")).map(f => "privacy_versions/" + f);
  const files = ["site.json", "rococo.json", "search_rank.json", "privacy.json", ...versions];
  const notes = files.map(file => {
    const data = JSON.parse(read("content/" + file));
    return data._soon설명 ?? data._설명;
  });
  for (const name of ["rococo", "end", "kyobo"]) notes.push(read("content/img/" + name + "-출처.txt"));
  for (const note of notes) {
    assert.ok(note && !/(?:~|\/Users|기준)\/|\d{1,2}\/\d{1,2} .{1,8} ['"“‘]/.test(note));
  }
});
