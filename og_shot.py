"""공유 카드 그림을 진짜 화면으로 찍는다 — content/og/og-home · og-bookpage · og-guestbook(-<말>).jpg (1200×630)

11/21 동원 "공유 카드 이런식으로 보여주는 게 더 멋있을 거 같아 딱 이런 느낌"(꾸민 카드 대신 첫 화면을 그대로 찍은 모습).
12/30 동원 "계속 시안들 바뀌었잖아 이런 것도 알아서 바꿔야지" — 이름 카드(og.jpg)도 첫 화면 캡처를 그대로 쓰고, 시집 쪽(/book/) · 방명록(/guestbook/)은 제 화면을 찍는다.
빌드(build.py)는 크롬을 띄우지 않고 찍어 둔 그림을 docs/assets에 옮기기만 한다. 다시 찍기는 올리기 전 시험(tools/site_tests/run_all4.sh)이 매번 저절로 돌린다.

쓰는 법(웹사이트 폴더에서): 먼저 빌드 → tools/.venv/bin/python og_shot.py → '바뀜'이 있으면 다시 빌드하고 content/og를 커밋
- 지금 그림과 눈에 띄게 다를 때만 덮어씀(글자 가장자리 같은 작은 흔들림으로는 파일이 바뀌지 않음)
- 빌드된 docs를 이 맥 안 임시 서버로 열어 넓은 창 1440×756(1.91:1 · 화면 배율 2)에서 맨 위를 찍고 1200×630으로 줄임
- 커서 점 · 동의 창 · 언어 안내 띠 · 프리로더는 숨기고, 등장 움직임이 다 선 뒤에 찍음
- 헤드리스 크롬은 크롬 쪽지(tools/site_tests/크롬 쓰는 중.txt)에 내 줄을 덧붙이고 쓰며, 끝나면 내 줄만 뺌 — 시험 전체(QA · run_all) 줄이 있으면 기다리라고 알리고 멈춤
  (시험 전체 안에서 부를 때는 OG_NOTE=0 — 쪽지는 시험을 돌리는 세션이 잡고 있음)
- 임시 크롬 프로필은 끝나면 지움
"""
import base64
import functools
import http.server
import io
import os
import shutil
import sys
import tempfile
import threading
import time
from datetime import datetime
from pathlib import Path

from PIL import Image, ImageChops

HERE = Path(os.path.realpath(__file__)).parent
TOOLS = Path(os.path.realpath(HERE.parent / "tools"))
sys.path.insert(0, str(TOOLS))
import web_record as wr  # noqa: E402 — 헤드리스 크롬을 파이프로 다루는 도구(tools 저장소)

DOCS, OUT = HERE / "docs", HERE / "content" / "og"
LANGS = ("ko", "en", "ja", "ru", "es", "fr")
PAGES = (("og-home", ""), ("og-bookpage", "book/"), ("og-guestbook", "guestbook/"))  # (파일 이름 앞, 쪽 주소)
NOTE = TOOLS / "site_tests" / "크롬 쓰는 중.txt"
W, H, DPR = 1440, 756, 2
HIDE = "#cz,#pl,.cur,.ttp,.rip,.lsug,.gstory{display:none!important}.gstory+.bx-stage>#home.bx-hero{padding:var(--top) 20px 0!important}"  # .gstory — 시집 페이지 맨 위 장면 그림(12/31)은 빼고 전처럼 제목 화면을 찍음


def changed_between(a, b):
    """밝기가 32 넘게 다른 점이 0.05%를 넘으면 아직 그려지는 중."""
    hist = ImageChops.difference(a.convert("L"), b.convert("L")).histogram()
    return sum(hist[33:]) > a.width * a.height * 0.0005


def differs(path, im):
    """지금 파일과 눈에 띄게 다른가 — 밝기가 32 넘게 다른 점이 0.2%를 넘으면 다른 그림."""
    if not path.exists():
        return True
    with Image.open(path) as old:
        if old.size != im.size:
            return True
        hist = ImageChops.difference(old.convert("L"), im.convert("L")).histogram()
    return sum(hist[33:]) > im.width * im.height * 0.002


def main():
    if not (DOCS / "index.html").exists():
        raise SystemExit("docs가 없어요 — 먼저 build.py로 빌드하세요")
    mine = ""
    if os.environ.get("OG_NOTE", "1") != "0":
        now = NOTE.read_text(encoding="utf-8") if NOTE.exists() else ""
        if any(w in ln for ln in now.splitlines() for w in ("QA", "run_all")):
            raise SystemExit("크롬 쪽지에 시험 전체 줄이 있어요 — 끝난 뒤 다시 돌리세요:\n" + now)
        mine = f"{datetime.now():%m/%d %H:%M} og_shot.py — 공유 카드 찍기(약 1분)\n"
        with NOTE.open("a", encoding="utf-8") as f:
            f.write(("" if not now or now.endswith("\n") else "\n") + mine)
    srv = Server(("127.0.0.1", 0), functools.partial(QuietHandler, directory=str(DOCS)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    prof = tempfile.mkdtemp(prefix="ogshot-")
    c = None
    changed, same, unsettled = [], 0, []
    try:
        c = wr.CDP(["--headless=new", "--remote-debugging-pipe", "--no-first-run", "--hide-scrollbars", f"--user-data-dir={prof}", "about:blank"])
        tid = c.send("Target.createTarget", {"url": "about:blank"})["targetId"]
        s = c.send("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]
        c.send("Emulation.setDeviceMetricsOverride", {"width": W, "height": H, "deviceScaleFactor": DPR, "mobile": False}, s)
        for d in ("Runtime", "Page"):
            c.send(f"{d}.enable", None, s)
        c.send("Page.addScriptToEvaluateOnNewDocument", {"source": "try { localStorage.setItem('lsug', '1') } catch (e) {}"}, s)
        OUT.mkdir(parents=True, exist_ok=True)
        base = f"http://127.0.0.1:{srv.server_address[1]}/"
        for stem, path in PAGES:
            for lang in LANGS:
                url = base + ("" if lang == "ko" else f"{lang}/") + path
                ev = lambda x: c.send("Runtime.evaluate", {"expression": x, "awaitPromise": True, "returnByValue": True}, s)["result"].get("value")  # noqa: E731
                # main.js를 한 번 못 받으면 페이지가 'js' 표시를 떼고 스크립트 없는 화면으로 멈춰 있음(12/31 러시아어 시집 카드 — 검색 단추 · 밑줄 빠짐)
                # → 그 주소에서 스크립트가 돌고(밑줄 칸이 생김) 첫 화면 그림이 실제로 뜬 것만 준비된 것으로 봄 · 아니면 다시 열기 세 번
                pics = ("!!document.querySelector('.cvh-cv img.on')" if not path else
                        "[...document.images].filter(i => { const r = i.getBoundingClientRect(); return r.width && r.top < innerHeight && r.bottom > 0 }).every(i => i.complete && i.naturalWidth > 0)")
                ready = (f"location.href === {url!r} && document.documentElement.classList.contains('js') "
                         f"&& !!document.querySelector('.top nav > .ul') && ({pics})")
                drawn = False
                for _ in range(3):
                    c.send("Page.navigate", {"url": url}, s)
                    c.wait_event("Page.loadEventFired", 60)
                    end = time.time() + 15
                    while time.time() < end and not ev(ready):
                        c.pump(0.1)
                    drawn = bool(ev(ready))
                    if drawn:
                        break
                out = OUT / (f"{stem}-{lang}.jpg" if lang != "ko" else f"{stem}.jpg")
                if not drawn:
                    unsettled.append(out.name)
                    continue
                ev("document.fonts.ready.then(() => 1)")
                ev(f"(() => {{ const st = document.createElement('style'); st.textContent = {HIDE!r}; document.head.appendChild(st); return 1 }})()")
                def wait(sec):
                    t0 = time.time()
                    while time.time() - t0 < sec:
                        c.pump(0.1)

                end = time.time() + 15  # 숨기고 나서 화면에 올라온 그림(시집 앞표지 — 늦게 불러오기)까지 받고 찍음
                while time.time() < end and not ev(pics):
                    c.pump(0.1)

                def shot():
                    png = base64.b64decode(c.send("Page.captureScreenshot", {"format": "png"}, s)["data"])
                    return Image.open(io.BytesIO(png)).convert("RGB").resize((1200, 630), Image.LANCZOS)

                wait(3)  # 그림이 다 스며들도록
                # 맥이 바쁘면 3초 뒤에도 덜 그려진 화면이 찍힘(12/30 — 검색 글자 · 밑줄이 빠진 채 저장) → 움직임이 끝나고 앞뒤 두 장이 같을 때만 씀
                im, settled = shot(), False
                for _ in range(20):
                    wait(1)
                    nxt = shot()
                    still = ev("document.getAnimations().every(a => a.playState !== 'running' || a.effect.getComputedTiming().iterations === Infinity)")
                    settled = still and not changed_between(im, nxt)
                    im = nxt
                    if settled:
                        break
                if not settled:
                    unsettled.append(out.name)
                elif differs(out, im):
                    im.save(out, "JPEG", quality=88, optimize=True)
                    changed.append(out.name)
                else:
                    same += 1
    finally:
        if c:
            try:
                c.close()
            except Exception:
                pass
        shutil.rmtree(prof, ignore_errors=True)
        srv.shutdown()
        if mine and NOTE.exists():  # 내 줄만 뺌(그새 다른 세션이 덧붙인 줄은 그대로)
            left = NOTE.read_text(encoding="utf-8").replace(mine, "", 1)
            NOTE.write_text(left, encoding="utf-8")
    print(f"공유 카드: 바뀜 {len(changed)}장 · 그대로 {same}장" + (f" — {', '.join(changed)}" if changed else ""))
    if unsettled:  # 덜 그려진 화면은 저장하지 않고 지난 그림을 둠
        raise SystemExit(f"공유 카드: 화면이 멈추지 않아 못 찍은 것 {len(unsettled)}장 — {', '.join(unsettled)}")


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 64  # 한꺼번에 몰리는 요청을 거절하지 않게(기본 5)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


if __name__ == "__main__":
    main()
