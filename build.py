"""namdongwon.com 만들기 — content/와 src/를 읽어 docs/(GitHub Pages가 보여 줄 폴더)를 새로 만든다.

쓰는 법(남무비 폴더에서): tools/.venv/bin/python 웹사이트/build.py
필요한 것: 파이썬 3 + Pillow(사진 줄이기·미리보기 그림) + fontTools·brotli(글꼴을 쓰는 글자만 남겨 woff2로 줄임).
글꼴 원본은 맥의 정해진 자리에서 찾고, 없으면 docs/assets/fonts에 이미 있는 줄인 판을 그대로 쓴다(새 글자가 생겼으면 빠질 수 있어 알림).
"""
import base64
import colorsys
import hashlib
import html
import html as html_mod  # 함수 안에서 html 이름을 쪽 글로 쓰는 곳이 있어 새 창 안내(new_tab_mark)는 이 이름으로
import io
import itertools
import json
import math
import os
import re
import shutil
import subprocess
import sys
import unicodedata
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

from fontTools import subset as ftsubset
from PIL import Image, ImageDraw, ImageFont, ImageOps


HERE = Path(__file__).resolve().parent
CONTENT = HERE / "content"
ME_IMG = CONTENT / "img/me_back.png"  # 소개 첫 화면의 사람(11/1 TOKA식 A) — 동원 사진에서 사람만 남긴 흑백(뒤 작품은 지워짐). 없으면 첫 화면은 이름 · 글만
SRC = HERE / "src"
DOCS = HERE / "docs"
ASSETS = DOCS / "assets"
def _poem_dir():
    # 시집 작업 폴더(본명조 원본 글꼴 자리) — 12/9 03:1x 시집 폴더가 ~/Downloads/남동원 시집 → ~/작업/시집(새 저장소)으로 옮겨져 글꼴을 못 찾던 것
    # (어드민 세션 알림): 새 자리의 1집 폴더 → 새 자리 전체 → 옛 자리 차례로, 있는 곳을 씀
    new = Path.home() / "작업/시집"
    one = sorted(p for p in new.iterdir() if p.is_dir() and unicodedata.normalize("NFC", p.name).startswith("[1집]")) if new.is_dir() else []
    for p in (*one, new, Path.home() / "Downloads/남동원 시집"):
        if p.is_dir():
            return p
    return new


POEM_DIR = _poem_dir()
PTD_DIR = HERE.parent / "기준/폰트"

# 원본 글꼴 → 사이트에서 쓰는 줄인 판(woff2). 라이선스(OFL)상 이름이 예약된 글꼴(Pretendard)은 줄인 판에 다른 이름(NDW …)을 붙인다.
# 명조는 본명조 한 가족(10/26 동원 "응 바꿔" — 나눔명조 · 은바탕에서): 시집 작업 폴더의 BonMyeongjo KR(Noto Serif CJK KR을 TrueType으로 바꾸고
# 이름을 바꾼 판 — 원본 예약 이름 'Source'를 쓰지 않음)이라 이름은 그대로 두고 '줄인 판' 표시만 남긴다. Light는 첫 화면 큰 제목 글자만(LIGHT_ONLY)
FONTS = [
    ("BonMyeongjoKR-Light.ttf", POEM_DIR, "작업 파일)/fonts/out", "bon-myeongjo-light.woff2", False),
    ("BonMyeongjoKR-Regular.ttf", POEM_DIR, "작업 파일)/fonts/out", "bon-myeongjo.woff2", False),
    ("BonMyeongjoKR-Bold.ttf", POEM_DIR, "작업 파일)/fonts/out", "bon-myeongjo-bold.woff2", False),
    ("Pretendard-Light.otf", PTD_DIR, "", "ndw-sans-light.woff2", True),
    ("Pretendard-Regular.otf", PTD_DIR, "", "ndw-sans-regular.woff2", True),  # 본문 고딕(11/2 동원 '기본적인 글씨체들 전부 고딕체로' → 'A Regular 400')
    ("Pretendard-SemiBold.otf", PTD_DIR, "", "ndw-sans-semibold.woff2", True),
    ("Pretendard-Bold.otf", PTD_DIR, "", "ndw-sans-bold.woff2", True),  # 12/17 로코코 페이지 제목(PTDB — 토스 값 700)
]
# 사이트 글자 말고도 늘 남겨 둘 것: 영문·숫자·기호(주소·계정 이름·숫자 세기)와 쓰는 문장부호
SEARCH_ICON = ('<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true" focusable="false">'
               '<circle cx="8.5" cy="8.5" r="6"/><path d="M13 13l5 5" stroke-linecap="round"/></svg>')  # 맨 위 막대 · 찾기 창의 가는 선 돋보기(10/26)
FOOT_ICONS = {k: f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">{d}</svg>' for k, d in {  # 바닥글 원 아이콘(11/2 — 직접 그린 선 그림)
    "ig": '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r=".9" fill="currentColor" stroke="none"/>',
    "yt": '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="M10.2 9.4v5.2l4.4-2.6z" fill="currentColor" stroke="none"/>',
    "mail": '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3.6 7.2 12 13l8.4-5.8"/>',
    "book": '<path d="M12 7c-2.2-1.6-5.2-2-8-1.4v12.6c2.8-.6 5.8-.2 8 1.4 2.2-1.6 5.2-2 8-1.4V5.6c-2.8-.6-5.8-.2-8 1.4z"/><path d="M12 7v12.6"/>',
}.items()}
KYOBO_SVG = re.sub(r'\s*(width|height)="\d+"', "", (Path(__file__).parent / "content/img/kyobo.svg").read_text(encoding="utf-8").strip(), count=2)


def kyobo_mark(where, mono=False, chip=False):
    # 12/9 동원 "교보문고 표현할 때 약간 마크라던가 좀 더 특색있게" → 시안 기준/브랜드 시안/교보마크시안_v1 → 버튼 "B 교보 색 + 초록 불":
    # 사는 곳 글 '교보문고'(다른 판은 'Kyobo Book Centre · in Korean')의 이름 몫을 교보 공식 로고로(content/img/kyobo-출처.txt) · ' · 한국어판' 꼬리는 글 그대로 ·
    # 먹 단추 안은 mono(글자색 한 색) · 읽기 도구는 aria-label로 이름을 읽음
    brand, _, rest = where.partition(" · ")
    svg = KYOBO_SVG.replace("<svg ", f'<svg class="kbm" role="img" aria-label="{e(brand)}" focusable="false" ', 1)
    if mono:
        svg = svg.replace("#081D58", "currentColor").replace("#6DB329", "currentColor")
    if chip:  # 흰 칸에는 로고만 — 꼬리 글은 칸 밖(단추 바탕 위)이라야 읽힘(12/14 흰 바탕 흰 글씨)
        svg = f'<span class="kchip">{svg}</span>'
    return svg + (f'<span class="kbr"> · {rest}</span>' if rest else "")


SHARE_ICON = '<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10 12.5V3M6.5 6.5 10 3l3.5 3.5"/><path d="M4.5 10v6.5h11V10"/></svg>'  # 공유 — 위로 나가는 화살표 + 상자(휴대폰 공유 표시 관행)
THEME_ICONS = {k: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + v + '</svg>' for k, v in {
    "system": '<rect x="2.5" y="3.5" width="15" height="10" rx="1.5"/><path d="M7 17h6M10 13.5V17"/>',
    "light": '<circle cx="10" cy="10" r="3.4"/><path d="M10 1.8v2M10 16.2v2M1.8 10h2M16.2 10h2M4.2 4.2l1.4 1.4M14.4 14.4l1.4 1.4M4.2 15.8l1.4-1.4M14.4 5.6l1.4-1.4"/>',
    "dark": '<path d="M16.6 12.4A7 7 0 0 1 7.6 3.4a7 7 0 1 0 9 9z"/>',
}.items()}  # 판권면 화면 고르기 그림(10/28 동원 "이모지로 하자 글자 말고" → "B 선 그림 먹") — 돋보기와 같은 20칸 · 선 1.4 · 모니터 · 해 · 달
# 언어 펼침 목록의 국기(11/10 동원 "밖에서는 지구본 같은 거여도 이거 누를 때는 국기가 있어야 할 거 같아 각 나라의 국기로 하고 영어는 영국 국기로 해줘" — 11/9 '국기는 쓰지 않음'을 바꿈)
# 이모지 대신 SVG — 윈도우는 국기 이모지를 그리지 못해 'KR' 글자로 보임 · 색은 각 나라 공식 색(10/28 동원 '국기 무채색' 거절 — 색 그대로) · 3 : 2 칸에 맞춤(영국은 2 : 1의 가운데)
FLAG_ICON = {
    "ko": '<svg class="flg" viewBox="0 0 36 24" aria-hidden="true" focusable="false"><rect width="36" height="24" fill="#fff"/><g transform="translate(18 12) rotate(33.69)"><circle r="6" fill="#0047A0"/><path d="M-6 0A6 6 0 0 1 6 0A3 3 0 0 0 0 0A3 3 0 0 1-6 0Z" fill="#CD2E3A"/></g><g fill="#000"><g transform="translate(7.85 5.23) rotate(-56.31)"><rect x="-2.4" y="-1.9" width="4.8" height="1"/><rect x="-2.4" y="-0.3" width="4.8" height="1"/><rect x="-2.4" y="1.3" width="4.8" height="1"/></g><g transform="translate(28.15 18.77) rotate(-56.31)"><rect x="-2.4" y="-1.9" width="2.1" height="1"/><rect x=".3" y="-1.9" width="2.1" height="1"/><rect x="-2.4" y="-0.3" width="2.1" height="1"/><rect x=".3" y="-0.3" width="2.1" height="1"/><rect x="-2.4" y="1.3" width="2.1" height="1"/><rect x=".3" y="1.3" width="2.1" height="1"/></g><g transform="translate(28.15 5.23) rotate(-123.69)"><rect x="-2.4" y="-1.9" width="2.1" height="1"/><rect x=".3" y="-1.9" width="2.1" height="1"/><rect x="-2.4" y="-0.3" width="4.8" height="1"/><rect x="-2.4" y="1.3" width="2.1" height="1"/><rect x=".3" y="1.3" width="2.1" height="1"/></g><g transform="translate(7.85 18.77) rotate(-123.69)"><rect x="-2.4" y="-1.9" width="4.8" height="1"/><rect x="-2.4" y="-0.3" width="2.1" height="1"/><rect x=".3" y="-0.3" width="2.1" height="1"/><rect x="-2.4" y="1.3" width="4.8" height="1"/></g></g></svg>',
    "en": '<svg class="flg" viewBox="7.5 0 45 30" aria-hidden="true" focusable="false"><clipPath id="fgt"><path d="M30 15h30v15zv15H0zH0V0zV0h30z"/></clipPath><rect width="60" height="30" fill="#012169"/><path d="M0 0l60 30m0-30L0 30" stroke="#fff" stroke-width="6"/><path d="M0 0l60 30m0-30L0 30" clip-path="url(#fgt)" stroke="#C8102E" stroke-width="4"/><path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/><path d="M30 0v30M0 15h60" stroke="#C8102E" stroke-width="6"/></svg>',
    "ja": '<svg class="flg" viewBox="0 0 36 24" aria-hidden="true" focusable="false"><rect width="36" height="24" fill="#fff"/><circle cx="18" cy="12" r="7.2" fill="#BC002D"/></svg>',
    "ru": '<svg class="flg" viewBox="0 0 36 24" aria-hidden="true" focusable="false"><rect width="36" height="24" fill="#fff"/><rect y="8" width="36" height="8" fill="#0039A6"/><rect y="16" width="36" height="8" fill="#D52B1E"/></svg>',
    "es": '<svg class="flg" viewBox="0 0 36 24" aria-hidden="true" focusable="false"><rect width="36" height="24" fill="#AA151B"/><rect y="6" width="36" height="12" fill="#F1BF00"/><g transform="translate(12 12)"><rect x="-4" y="-3.2" width="1.1" height="7.6" fill="#E0E0E0"/><rect x="2.9" y="-3.2" width="1.1" height="7.6" fill="#E0E0E0"/><rect x="-4.3" y="-3.8" width="1.7" height=".7" fill="#C8A400"/><rect x="2.6" y="-3.8" width="1.7" height=".7" fill="#C8A400"/><rect x="-4.4" y="1.2" width="8.8" height=".8" fill="#AA151B"/><clipPath id="esS"><path d="M-2.2-2.3h4.4v3.6a2.2 2.2 0 0 1-4.4 0z"/></clipPath><g clip-path="url(#esS)"><rect x="-2.2" y="-2.3" width="2.2" height="2.2" fill="#C8102E"/><rect y="-2.3" width="2.2" height="2.2" fill="#F2F2F2"/><rect x="-2.2" y="-.1" width="2.2" height="3.6" fill="#F1BF00"/><rect x="-1.75" y="-.1" width=".4" height="3.6" fill="#C8102E"/><rect x="-.95" y="-.1" width=".4" height="3.6" fill="#C8102E"/><rect y="-.1" width="2.2" height="3.6" fill="#C8102E"/></g><path d="M-2.2-2.3h4.4v3.6a2.2 2.2 0 0 1-4.4 0z" fill="none" stroke="#C8A400" stroke-width=".35"/><ellipse cx="0" cy="-.1" rx=".6" ry=".7" fill="#2B4DA0" stroke="#AA151B" stroke-width=".15"/><path d="M-2.3-4.6h4.6v1.4h-4.6zM-1.8-5.3l.6.7.6-.9.6.9.6-.9.6.9.6-.7v.7h-3.6z" fill="#C8A400"/></g></svg>',  # 스페인(11/10) — 문장(기둥 둘 · 방패 · 왕관)을 깃대 쪽 높이 절반 자리에 단순하게(11/10 동원 "스페인 국기가 그 안에 마크가 없어서")
    "fr": '<svg class="flg" viewBox="0 0 36 24" aria-hidden="true" focusable="false"><rect width="36" height="24" fill="#fff"/><rect width="12" height="24" fill="#000091"/><rect x="24" width="12" height="24" fill="#E1000F"/></svg>',  # 프랑스(11/10 — 2020 공식 색)
}
GLOBE_ICON = '<svg class="gl" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7.5"/><path d="M2.5 10h15M10 2.5c2.2 2.3 3.2 4.8 3.2 7.5s-1 5.2-3.2 7.5M10 2.5C7.8 4.8 6.8 7.3 6.8 10s1 5.2 3.2 7.5"/></svg>'  # 바닥글 언어 고르기(11/9 A 지구본) — 국기 대신(나라 ≠ 언어)
CARET_ICON = '<svg class="cr" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true" focusable="false"><path d="M1.5 3h7L5 7z"/></svg>'  # 펼침 표시 — 열리면 CSS가 뒤집음 · 세모를 상자 한가운데(위아래 3~7)에 두어 뒤집어도 같은 높이(11/17)
MK_CARET = CARET_ICON.replace('class="cr"', 'class="mkc"')  # 메뉴 펼침 키보드 단추용 — 이름 cr은 언어 고르기 · 영상 출처 줄(.cr)과 겹쳐서(11/15 entest가 출처 줄 대신 집음)
PAL_FONT = "bon-myeongjo.woff2"  # 글자 팔레트(10/28)의 글자 612가지는 본명조 보통 판에만 담음 — 굵게 · 고딕 판은 늘지 않게(main)
LIGHT_ONLY = "bon-myeongjo-light.woff2"  # 굵기 300은 한국어판 첫 화면 큰 제목(#home .ht)에만 — 그 글자만 담아 가볍게. 다른 곳에 300을 쓰면 여기를 넓힐 것
FOOT = {}  # 12/8 푸터 F — 판마다 만든 바닥글(처리방침 · 404가 다시 씀)
LOGO_FONT = ("ndw-bodoni-logo.woff2", "NAM DONGWON.C", "BodoniModa/BodoniModa[opsz,wght].ttf", {"wght": 500, "opsz": 6})  # 맨 위 줄 표장만 담은 판(11/18 밤 Didot → 11/19 0시 동원 "표장을 굵은 글씨로 … 너무 얇은 느낌" → 시안 표장굵기 v4 → 버튼 "W5 Bodoni 500 · 보정 최대 (권장)") — Bodoni Moda(OFL · 예약 이름 없음) 가변 글꼴을 굵기 500 · 작은 크기 보정 6으로 고정한 뒤 표장 글자만 · GFS Didot(11/18 밤 하루)은 13px에서 가는 획이 사라져 얇아 보였음
ARROW = ("bon-myeongjo-arrow.woff2", "←↑→↓↗")  # 화살표만 담은 작은 판(11/7 밤부터 源ノ明朝 Regular에서 — 본명조와 같은 꼴 · ↗ 있음 · 파일 이름은 그대로)(CSS ARW · unicode-range) — 영어 · 일본어판 명조(Newsreader)에 화살표가 없어 → · ↗ 하나 때문에 본명조 통째 판 131KB를 받던 것(11/3 Lighthouse 점검)
# 첫 화면 작은 판(10/27 동원 "첫 화면 작은 글꼴은 B로 하자"): 한국어판 첫 화면에 보이는 글자만 담아 미리 받는 판(CSS BMJF · PTDF) — 통째 판(본명조 보통 · 굵게 182KB)을
# 미리 받느라 style.css · main.js가 늦던 것을 덜어 냄(시험용 복사본 실측: 느린 4G 문 열림 3.6 → 3.1초 · 보통 LTE 1.5 → 1.3초, 다 선 화면 같음). 통째 판은 아래 칸에서 그대로 씀
FIRST = {  # 작은 판: (같은 원본의 통째 판, 담을 글자 — first_text())
    "bon-myeongjo-first.woff2": ("bon-myeongjo.woff2", "door"),           # 문 글자(.door .t, 400)
    "bon-myeongjo-bold-first.woff2": ("bon-myeongjo-bold.woff2", "hs"),   # 첫 화면 부제(#home .hs, 700)
    "ndw-sans-light-first.woff2": ("ndw-sans-light.woff2", "home"),       # 첫 화면 작은 글자(#home, 300)
    "ndw-sans-semibold-first.woff2": ("ndw-sans-semibold.woff2", "home"), # 첫 화면 작은 글자(#home, 600)
}
ALWAYS = "".join(chr(c) for c in range(0x20, 0x7F)) + "‘’“”『』「」〈〉《》—–·…→←↑↓↗©\u00a0"  # ↗: 밖으로 나가는 링크(10/24) · 줄 안 바뀜 공백(keep()) · 〈〉《》: 작품 이름 부호(marked())
NOTE = "Subset for namdongwon.com (only the characters used on the site), 2026"
# 영어판 글꼴(10/24 ⑤ B): Newsreader — 기준/폰트/Newsreader/(Google Fonts 저장소에서 내려받음, OFL)
EN_FONTS = [("Newsreader[opsz,wght].ttf", "newsreader.woff2"), ("Newsreader-Italic[opsz,wght].ttf", "newsreader-italic.woff2")]
EN_FIRST = "newsreader-first.woff2"  # 영어판 첫 화면 작은 판(10/27 점검 큼 — 영어판 문이 한국어판보다 0.7초 늦었음): 문 글자 · 첫 화면 글자만 담은 Newsreader(가변 축 그대로)
# 판 셋(11/1 동원 "그리고 언어도 일본어도 넣자" → 버튼 "영어판처럼 전체 (권장)" — 기준/일본어판 칸 정의서_v1.md): 한국어 / · 영어 /en/ · 일본어 /ja/.
# 옮긴 판(TR)은 원고마다 한국어 옆 'en' · 'ja' 칸(같은 꼴) · ui.json은 {"ko", "en", "ja"}. 일본어판 짜임은 영어판을 따르고(원문 곁 한국어 · 대역 · 차례 접기), 표기는 일본어 관행(기울임 없음 · 『』「」 · 2026年11月1日)
LANGS = ("ko", "en", "ja", "ru", "es", "fr")
TR = ("en", "ja", "ru", "es", "fr")
LANG3 = {"ko": "KOR", "en": "ENG", "ja": "JPN", "ru": "RUS", "es": "SPA", "fr": "FRA"}  # 데스크톱 상단 언어 표기
LANG_NAME = {"ko": "한국어", "en": "English", "ja": "日本語", "ru": "Русский", "es": "Español", "fr": "Français"}  # 스페인어판(11/10 동원 "스페인어로 가자" — 짜임 · 글꼴은 영어판, 표기는 RAE: 책 · 영화 기울임 · 시 «» · 1 de noviembre de 2026) · 프랑스어판(11/10 동원 "스페인어 하고 바로 프랑스어" — 같은 짜임, 표기는 프랑스 조판: « » 안 · ; : ! ? 앞 좁은 붙임 공백 · 1er novembre 2026 · 1 000)  # 러시아어판(11/6 동원 "지인들이 러시아인들이 있어서" → "만들기 (권장)")  # 판권면 '언어' 줄 · 처리방침 다른 판 링크 — 낱말은 그 말 그대로
# 일본어판 글꼴(11/1 동원 버튼 "A 源ノ明朝 (권장)" — 시안 기준/브랜드 시안/일본어판_글꼴시안_v1_휴대폰.png): 본명조 자리는 Source Han Serif JP(Light · Regular · Bold),
# Pretendard 자리는 Pretendard JP(Light · Regular · SemiBold — Regular는 11/2 본문 고딕) — 기준/폰트/일본어/. 둘 다 OFL 예약 이름('Source' · 'Pretendard')이 있어 줄인 판 이름을 NDW Serif JP · NDW Sans JP로 바꿈(rename_font).
# 일본어판 쪽(+ 404 · 처리방침의 일본어)에 쓰인 글자만 담고, 한국어 · 영어판 글꼴은 전과 같은 글자로(일본어 글자를 섞지 않음 — 한국어판 손님이 받는 무게 그대로)
JA_DIR = PTD_DIR / "일본어"
JA_FONTS = [
    ("SourceHanSerifJP-Light.otf", "ndw-serif-jp-light.woff2"),
    ("SourceHanSerifJP-Regular.otf", "ndw-serif-jp.woff2"),
    ("SourceHanSerifJP-Bold.otf", "ndw-serif-jp-bold.woff2"),
    ("PretendardJP-Light.otf", "ndw-sans-jp-light.woff2"),
    ("PretendardJP-Regular.otf", "ndw-sans-jp-regular.woff2"),  # 일본어판 본문(11/2 본문 고딕 'A Regular 400' — 한국어 · 영어판과 같은 굵기)
    ("PretendardJP-SemiBold.otf", "ndw-sans-jp-semibold.woff2"),
]
# 러시아어판 글꼴(11/6): 키릴 글자가 있는 원본 — 명조는 Source Han Serif JP(본명조와 같은 가족), 고딕은 Pretendard(Inter 키릴). 러시아어판 글자만 남김 · 이름은 NDW …(rename)
RU_FONTS = [
    ("SourceHanSerifJP-Light.otf", "ndw-serif-ru-light.woff2"),
    ("SourceHanSerifJP-Regular.otf", "ndw-serif-ru.woff2"),
    ("SourceHanSerifJP-Bold.otf", "ndw-serif-ru-bold.woff2"),
    ("Pretendard-Light.otf", "ndw-sans-ru-light.woff2"),
    ("Pretendard-Regular.otf", "ndw-sans-ru-regular.woff2"),
    ("Pretendard-SemiBold.otf", "ndw-sans-ru-semibold.woff2"),
]
JA_LIGHT_ONLY = "ndw-serif-jp-light.woff2"  # 굵기 300은 일본어판 첫 화면 큰 제목에만(한국어판 LIGHT_ONLY와 같은 규칙)
JA_NAME = "ndw-sans-jp-name.woff2"  # 한국어 · 영어판 바닥글 언어 줄의 '日本語'만 담은 작은 판(CSS JPN · unicode-range) — 우리 고딕에 한자가 없어 기기 글꼴로 그려지던 것(11/3 Lighthouse 덤 → 목업 일본어이름글꼴시안_v1 'A 일본어판 고딕 (권장)')
JA_FIRST = {  # 일본어판 첫 화면 작은 판(한국어판 FIRST와 같은 짜임 — 시집 쪽 문 · 첫 화면 글자만, 미리 받음)
    "ndw-serif-jp-first.woff2": ("ndw-serif-jp.woff2", "door"),
    "ndw-serif-jp-bold-first.woff2": ("ndw-serif-jp-bold.woff2", "hs"),
    "ndw-sans-jp-light-first.woff2": ("ndw-sans-jp-light.woff2", "home"),
    "ndw-sans-jp-semibold-first.woff2": ("ndw-sans-jp-semibold.woff2", "home"),
}
HANGUL = re.compile("[ᄀ-ᇿ㄰-㆏가-힣]")  # 한글 — Source Han Serif JP에는 한글이 없어 일본어판의 한국어(시 원문 · 원제)는 본명조 · Pretendard 판이 그림
e = html.escape
NB = "\u00a0"  # 줄 안 바뀜 공백
# 일본어판 「拓本」 행의 말마디(文節) 끊을 자리(하7 — 11/7 동원 'B 말마디 (권장)') — 행 글 그대로: '|'로 나눈 꼴
JA_PHRASE = {
    "扉をあけて出ると生きているものたちで満ちている": "扉をあけて|出ると|生きている|ものたちで|満ちている",
    "息をするものたち": "息をする|ものたち",
    "動くものたちとは違う": "動く|ものたちとは|違う",
    "死んでいるものも動ける": "死んでいる|ものも|動ける",
    "乾いているだろう": "乾いている|だろう",
    "あまりに乾いているだろう": "あまりに|乾いている|だろう",
    "建物の壁にさわってみる": "建物の|壁に|さわってみる",
    "かさりと何かが落ちる": "かさりと|何かが|落ちる",
    "水気ひとつなく黒い朱肉をつけたようだ": "水気|ひとつなく|黒い|朱肉を|つけたようだ",
    "風に押されていくごみや": "風に|押されていく|ごみや",
    "一定の速度で転がっていく車輪": "一定の|速度で|転がっていく|車輪",
    "生きているふりをしようか": "生きている|ふりを|しようか",
    "死んでいるふりをしようか": "死んでいる|ふりを|しようか",
    "手についた朱肉を払い落とす": "手に|ついた|朱肉を|払い落とす",
    "風が吹く": "風が|吹く",
    "いま歩き出す": "いま|歩き出す",
}
SPLIT = {}  # 시집 제목 → (큰 제목, 작은 제목) — render()가 원고의 book.display에서 채움(이스케이프한 글, tt())
NOSP = set()  # SPLIT 가운데 두 토막을 빈칸 없이 잇는 제목 — 일본어(11/1 번역 메모: 일본어 제목은 빈칸 없이)
NAMES = []  # 채널 이름(한 · 영) — render()가 videos.json에서 채움(names())
NOWRAP = []  # 일본어판 사람 이름(ナム・ドンウォン) — 빈칸이 없어 붙임 공백으로 못 묶음, 한 덩어리 span(.nw)으로(11/1 — 소개 첫 문장 'ナム・ド / ンウォン')
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
MONTHS_RU = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]  # 러시아어판(11/6) — 날짜는 생격(1 ноября 2026 г.)
MONTHS_RU_NOM = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"]
MONTHS_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]  # 스페인어판(11/10) — 달은 소문자(RAE)
MONTHS_ES_SHORT = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sept.", "oct.", "nov.", "dic."]  # RAE 약어
MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]  # 프랑스어판(11/10) — 달은 소문자
MONTHS_FR_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
NNB = "\u202f"  # 좁은 붙임 공백 — 프랑스어 « » 안 · ; : ! ? 앞(프랑스 조판 관행 · Imprimerie nationale)
MONTHS_RU_SHORT = ["янв.", "февр.", "март", "апр.", "май", "июнь", "июль", "авг.", "сент.", "окт.", "нояб.", "дек."]


def keep(s):
    # 줄 끝(10/24 ⑨): 날짜(2026년 11월 1일)는 한 덩어리로, 가운뎃점은 앞 말에 붙여 줄 머리에 오지 않게 — 이스케이프까지 함께
    s = re.sub(r"(\d+년) (\d+월) (\d+일)", rf"\1{NB}\2{NB}\3", e(s))
    # 영어판(10/24): 치수 '128 × 188 mm'와 날짜 'November 1, 2026'도 한 덩어리로
    s = re.sub(r"(\d+) × (\d+) (mm|cm)", rf"\1{NB}×{NB}\2{NB}\3", s)
    s = re.sub(r"\b(" + "|".join(MONTHS) + r") (\d{1,2}), (\d{4})", rf"\1{NB}\2,{NB}\3", s)
    s = re.sub(r"(\d{1,2}) (" + "|".join(MONTHS_RU) + r") (\d{4}) г\.", rf"\1{NB}\2{NB}\3{NB}г.", s)  # 러시아어 날짜 한 덩어리(11/6)
    s = re.sub(r"\b(1er|\d{1,2}) (" + "|".join(MONTHS_FR) + r")(?: (\d{4}))?\b", lambda m: NB.join(x for x in m.groups() if x), s)  # 프랑스어 날짜 한 덩어리(11/10)
    s = re.sub(r"(\d{1,2}) de (" + "|".join(MONTHS_ES) + r")(?: de (\d{4}))?", lambda m: NB.join([m.group(1), "de", m.group(2)] + (["de", m.group(3)] if m.group(3) else [])), s)  # 스페인어 날짜 한 덩어리(11/10)
    s = s.replace("교보문고 퍼플", f"교보문고{NB}퍼플").replace("Kyobo PubPle", f"Kyobo{NB}PubPle")  # 상호는 한 덩어리(10/27 점검 남은 것 가2 — 1280 첫 화면 라벨에서 '교보문고 / 퍼플'로 갈렸음)
    s = s.replace("教保文庫 ", f"教保文庫{NB}")  # 일본어판(11/1)도 상호 '教保文庫 PubPle' 따위는 한 덩어리
    return names(s.replace(" · ", NB + "· "))


RU_SHORT = re.compile(r"(?<![A-Za-zА-Яа-яЁё\-])(в|во|и|с|со|к|ко|о|об|обо|у|а|я|на|по|за|из|от|до|не|ни|но) (?=\S)", re.I)
RU_SKIP = re.compile(r"(<script\b.*?</script>|<style\b.*?</style>|<[^>]+>)", re.S)


def ru_bind(html):
    # 러시아어판 줄 끝(11/6 동원 'A 러시아어만' — 시안 러시아어줄끝묶기시안_v1 · 러시아 조판 관행 · Typograf 규칙): 한두 글자 전치사 · 접속사(в · с · о · и · на …)는
    # 다음 낱말과 붙임 공백으로 묶어 줄 끝에 홀로 남지 않게, 줄표(—)는 앞 낱말에 붙여 줄 머리에 오지 않게 — 태그 · 스크립트 · 스타일 밖 글에만(원고는 그대로)
    def fix(t):
        return re.sub(r"(?<![А-Яа-яЁё])с\. (?=\d)", "с." + NB, RU_SHORT.sub(lambda m: m.group(1) + NB, t)).replace(" —", NB + "—")  # 쪽수 'с. 45'도 한 덩어리
    return "".join(x if i % 2 else fix(x) for i, x in enumerate(RU_SKIP.split(html)))


def names(s):
    # 채널 이름(아름다울 남 · Beautiful Nam)도 한 덩어리 — 10/25 마지막 점검 ②③을 고친 뒤 영어 '지금' 320px에서 'Beautiful / Nam'으로 갈려서
    for n in NAMES:
        s = s.replace(n, n.replace(" ", NB))
    for n in NOWRAP:
        s = s.replace(n, f'<span class="nw">{n}</span>')
    return s


def build_day():
    # 빌드한 날(서울) — 시집 상태 낱말 · 시집 소식 · 기록 '올해' · sitemap lastmod가 이 날을 봄(바닥글 '고친 날'은 11/2 뺌). 미리 볼 때는 환경 변수 SITE_TODAY=2026-11-01로 날을 정함
    s = os.environ.get("SITE_TODAY")
    return date.fromisoformat(s) if s else datetime.now(ZoneInfo("Asia/Seoul")).date()


def verify_tags(site):
    # 검색 등록 소유 확인(10/27 동원 "수락" · "네이버도 함께 (권장)") — site.json verify.google · verify.naver에 인증 태그의 content 값만 넣으면
    # 한국어 첫 쪽(주소 맨 앞 — 두 곳 모두 이 주소로 등록) 머리말에 한 줄씩. 비면 넣지 않음 · 인증 뒤에도 지우지 않음(구글 · 네이버가 다시 확인함). 순서 `기준/검색 등록 순서_v1.md`
    v, out = site.get("verify") or {}, []
    for key, name in (("google", "google-site-verification"), ("naver", "naver-site-verification")):
        code = (v.get(key) or "").strip()
        if code and not re.fullmatch(r"[A-Za-z0-9_-]{8,128}", code):
            raise SystemExit(f"검색 인증 값(verify.{key})은 태그의 content 값만 넣음(따옴표 · 태그 없이) — 지금 '{code[:40]}'")
        if code:
            out.append(f'<meta name="{name}" content="{code}">')
    return "".join(out)


def goatcounter(site):
    # 방문 셈(10/27 동원 "수락 — GoatCounter 자리 미리 만들어 줘"): site.json analytics.goatcounter에 GoatCounter 이름(주소 앞부분 — 이름.goatcounter.com)을
    # 넣으면 켜지고 비면 꺼짐. 쿠키 없음 · IP 주소 저장 안 함[출처 goatcounter.com/privacy]. 켜려면 처리방침에 방문 셈 문구(privacy.json의 when "goatcounter")가 먼저 있어야 함
    code = ((site.get("analytics") or {}).get("goatcounter") or "").strip()
    if code and not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,62}", code):
        raise SystemExit(f"GoatCounter 이름은 주소 앞부분만(영문 소문자 · 숫자 · -, 예: namdongwon) — 지금 '{code}'")
    if code and not any(i.get("when") == "goatcounter" for s in (load("privacy.json")["sections"] if (CONTENT / "privacy.json").exists() else []) for i in s["items"]):
        raise SystemExit("방문 셈(analytics.goatcounter)을 켜려면 개인정보 처리방침(content/privacy.json)에 방문 셈 문구(when \"goatcounter\")가 먼저 있어야 함")
    return code


def cf_beacon(site):
    # 방문 수 — Cloudflare Web Analytics(11/2 관리 화면 쿠키 동의율 카드의 분모 '들어온 방문' · 동원 버튼 'A 숫자 카드 (권장)'): site.json analytics.cloudflare에
    # 비콘 토큰(쪽 소스에 보이는 공개 값)을 넣으면 켜지고 비면 꺼짐(끄면 사이트 파일이 전과 같음). 쿠키 · 기기 저장소를 쓰지 않음[출처 Cloudflare Web Analytics 문서 ·
    # 관리 화면 세션 기준/레퍼런스/research_notes/쿠키 동의율 기준표/r3]. 켜려면 처리방침에 when "cfwa" 문구가 먼저 있어야 함(지금 초안 — 켜는 날 동원 확인)
    tok = ((site.get("analytics") or {}).get("cloudflare") or "").strip()
    if tok and not re.fullmatch(r"[0-9a-f]{32}", tok):
        raise SystemExit(f"Cloudflare Web Analytics 토큰은 영문 소문자 · 숫자 32자(대시보드 '자바스크립트 코드'의 token 값) — 지금 '{tok}'")
    if tok and not any(i.get("when") == "cfwa" for s in (load("privacy.json")["sections"] if (CONTENT / "privacy.json").exists() else []) for i in s["items"]):
        raise SystemExit("Cloudflare Web Analytics(analytics.cloudflare)를 켜려면 개인정보 처리방침(content/privacy.json)에 when \"cfwa\" 문구가 먼저 있어야 함")
    return tok


def cf_consent(site):
    # 12/17 동원 안 L2-A(개인정보 보호법 제28조의8 제1항 제1호 — 국외 이전 별도 동의): Cloudflare 비콘은 쪽 HTML에 박지 않고, 동의 창 파트너 줄 'C · Cloudflare Web Analytics'에서
    # 인증한 방문만 consent.js가 비콘 스크립트를 붙임(Clarity와 같은 길 · 창 #cz의 data-cf에 토큰). 동의 창은 GA4와 함께 뜨므로 GA4가 켜져 있어야 함
    tok = cf_beacon(site)
    if tok and not ga4(site):
        raise SystemExit("Cloudflare Web Analytics는 GA4 동의 창을 함께 씀 — analytics.ga4가 비어 있으면 동의 창이 없어 방문을 셀 수 없음")
    return tok


def ga4(site):
    # 방문 통계 GA4(11/1 동원 "ga4로 하자 그래야 내가 공부가 되지"): site.json analytics.ga4에 측정 ID(G-로 시작)를 넣으면 켜지고 비면 꺼짐(끄면 사이트 파일이 전과 같음).
    # GA4는 쿠키(_ga · _ga_<id> 2년)를 써서 동의한 방문만 셈 — 동의 창(고야드 꼴 세 단계 · consent.js)이 함께 켜짐. 켜려면 처리방침에 GA4 문구(when "ga4")가 먼저 있어야 함
    gid = ((site.get("analytics") or {}).get("ga4") or "").strip()
    if gid and not re.fullmatch(r"G-[A-Z0-9]{4,16}", gid):
        raise SystemExit(f"GA4 측정 ID는 'G-'로 시작하는 영문 대문자 · 숫자(예: G-AB12CD34EF) — 지금 '{gid}'")
    if gid and not any(i.get("when") == "ga4" for s in (load("privacy.json")["sections"] if (CONTENT / "privacy.json").exists() else []) for i in s["items"]):
        raise SystemExit("GA4(analytics.ga4)를 켜려면 개인정보 처리방침(content/privacy.json)에 GA4 문구(when \"ga4\")가 먼저 있어야 함")
    return gid


def clarity(site):
    # Microsoft Clarity 히트맵 · 녹화(11/3 동원 버튼 "붙이기 — A 파트너 줄 (권장)" — 기준/웹사이트 Clarity 히트맵 칸 정의_v1.md): site.json analytics.clarity에 프로젝트 ID를 넣으면 켜지고 비면 꺼짐(끄면 사이트 파일이 전과 같음).
    # GA4와 같은 길 — 동의 창 파트너 줄 'M · Microsoft Clarity'에서 인증한 방문만 스크립트를 받음 · GA4가 켜져 있어야 함(동의 창이 GA4와 함께 뜸) · 켜려면 처리방침에 Clarity 문구(when "clarity")가 먼저
    cid = ((site.get("analytics") or {}).get("clarity") or "").strip()
    if cid and not re.fullmatch(r"[a-z0-9]{6,16}", cid):
        raise SystemExit(f"Clarity 프로젝트 ID는 영문 소문자 · 숫자 6–16자(Settings → Setup) — 지금 '{cid}'")
    if cid and not ga4(site):
        raise SystemExit("Clarity는 GA4 동의 창을 함께 씀 — analytics.ga4가 비어 있으면 켤 수 없음")
    if cid and not any(i.get("when") == "clarity" for s in (load("privacy.json")["sections"] if (CONTENT / "privacy.json").exists() else []) for i in s["items"]):
        raise SystemExit("Clarity(analytics.clarity)를 켜려면 개인정보 처리방침(content/privacy.json)에 Clarity 문구(when \"clarity\")가 먼저 있어야 함")
    return cid

FS_SKIP = re.compile(r"\.cz|\.top\b|\.door|\.fsz|#palette|\.mnu|#home|\.buy\b|\.whr")  # 글자 크기에서 빼는 곳 — 동의 창(줄 높이를 px로 맞춤) · 맨 위 띠(휴대폰 한 줄에 단추 넷) · 문 장면 · 글자 단추 자신 · 팔레트 · 휴대폰 메뉴 목록 · 시집 첫 화면(책과 글이 한 줄에 — 320px 영어판 더 크게에서 책이 밀려 잘렸음, 스테이징 11/3) · 첫 화면 단추 .buy · 서점 이름 .whr(#home 밖 선택자로 꾸밈)


def split_sel(sel):
    # 쉼표로 선택자를 나누되 괄호 안 쉼표는 그대로 — :is(html:lang(en),html:lang(ru))처럼 괄호가 겹쳐도(11/6 러시아어판: 정규식 쪼개기가 겹친 괄호를 잘못 갈라 style.css가 271줄에서 끊겼음)
    parts, d, cur = [], 0, ""
    for ch in sel:
        d += (ch == "(") - (ch == ")")
        if ch == "," and d == 0:
            parts.append(cur); cur = ""
        else:
            cur += ch
    return parts + [cur]


REDIR_OK = re.compile(r"/(?:[A-Za-z0-9._~%-]+/?)*")


def redirect_pages(items, base, docs):
    # 넘겨주는 작은 쪽(11/7 관리 화면 '404 · 넘겨주기' — 동원 'A 탭 둘'): content/redirects.json의 줄마다(off가 없는 것) 옛 주소 자리에 jekyll-redirect-from 꼴 다섯 겹 —
    # canonical · noindex · meta refresh · location.replace(+#꼬리) · 본문 한 줄. GitHub Pages는 서버 넘겨주기(301)를 못 해서 쪽으로 넘김 · 사이트맵 · 찾기 색인엔 넣지 않음
    # 관리 화면은 앞 4,000자 안의 'http-equiv="refresh"'로 넘겨주는 쪽을 알아봄 — 이 낱말을 머리 맨 앞에 둠 · 빌드가 docs를 통째로 새로 쓰므로 끈 줄은 저절로 사라짐
    made, skipped = [], []
    for it in items:
        if it.get("off"):
            continue
        fr, to = (it.get("from") or "").strip(), (it.get("to") or "").strip()
        bad = (not REDIR_OK.fullmatch(fr) or ".." in fr or "//" in fr or fr == "/"
               or not to.startswith("/") or to.startswith("//") or any(c in to for c in '"<>\\ '))
        rel = fr.strip("/")
        out = docs / (rel + "/index.html" if fr.endswith("/") else rel if rel.endswith(".html") else rel + ".html")  # /x/ → x/index.html · /x → x.html · /x.html → 그대로
        if bad or out.exists():  # 꼴이 틀렸거나 우리 쪽과 겹치면 찍지 않음(관리 화면도 막지만 한 번 더)
            skipped.append(fr)
            continue
        out.parent.mkdir(parents=True, exist_ok=True)
        href = e(to)
        out.write_text(
            f'<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0; url={href}">'
            f'<title>옮겨졌습니다</title><link rel="canonical" href="{e(base)}{href}"><meta name="robots" content="noindex">'
            f'<meta name="viewport" content="width=device-width, initial-scale=1">'
            f'<script>location.replace({json.dumps(to)}{"" if "#" in to else " + location.hash"})</script></head>'  # 가는 곳에 #꼬리가 있으면 그대로 · 없으면 들어온 #꼬리를 이어 줌
            f'<body><p>옮겨졌습니다 → <a href="{href}">{href}</a></p><p lang="en">This page has moved → <a href="{href}">{href}</a></p></body></html>\n',
            encoding="utf-8")
        made.append(fr)
    return made, skipped


def fs_css(css):
    # 판권면 '글자'(11/3 동원 '다정한 UX 7가지' ④ → 목업 글자크기시안_v1 'A 판권면 셋째 줄 (권장)'): html data-fs="l" · "xl"이면 읽는 글자를 112.5 · 125%로
    # (단계는 Apple Dynamic Type 본문 17 → 19 · 21pt의 비율과 같은 결). 사이트 글자가 px라 빌드가 20px 이하 글자 크기만 calc(Npx * var(--fs))로 바꿈 —
    # 큰 제목 · 첫 화면 큰 글자(21px 넘음)는 그대로(휴대폰에서 넘치지 않게) · 원본 style.css는 그대로(단 검사도 원본)
    def size(m):
        n = float(m.group(2))
        return m.group(0) if n > 20 else f"{m.group(1)}calc({m.group(2)}px * var(--fs))"

    def rule(m):
        sel, body = m.group(1), m.group(2)
        parts = split_sel(sel)  # 묶은 선택자는 하나씩 — 뺄 곳만 원래 크기로 남기고 나머지는 키움
        keep = [x for x in parts if FS_SKIP.search(x)]
        if len(keep) == len(parts):
            return m.group(0)
        old, sel = body, ",".join(x for x in parts if x not in keep)
        body = re.sub(r"(font-size:\s*)(\d+(?:\.\d+)?)px", size, body)
        body = re.sub(r"(font:\s*(?:(?:normal|italic|oblique|\d{3}|bold|lighter|bolder)\s+)*)(\d+(?:\.\d+)?)px", size, body)
        return (f'{",".join(keep)}{{{old}}}' if keep and body != old else "") + f"{sel}{{{body}}}" if body != old else m.group(0)
    blank = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    return re.sub(r"([^{}]+)\{([^{}]*)\}", rule, blank)


def motion_css(css):
    # 판권면 '움직임 줄이기'(11/1 밤 명품 제안 ⑥ A): html에 data-motion="reduce"가 있으면 기기 설정 '동작 줄이기'와 똑같이 —
    # (prefers-reduced-motion:no-preference)가 든 @media 안 규칙은 data-motion="reduce"가 없을 때만, (…:reduce) 안 규칙은 data-motion="reduce"일 때도(블록 뒤에 한 벌 더).
    # 조건은 :where()로 감싸 우선순위가 그대로 · html에 붙는 표시(.js · .intro · .opened …)와 그 안 요소 모두 맞게 두 꼴(바로 붙임 · 자손)로. 원본 style.css는 그대로(단 검사도 원본)
    no, yes = ':where(:root:not([data-motion="reduce"]))', ':where(:root[data-motion="reduce"])'
    blank = re.sub(r"/\*.*?\*/", lambda m: " " * len(m.group(0)), css, flags=re.S)  # 주석은 같은 길이 빈칸(자리 그대로 — 주석 속 { } 를 세지 않게)

    def close(s, i):  # s[i] == "{" → 짝 "}" 자리
        depth = 0
        for j in range(i, len(s)):
            depth += {"{": 1, "}": -1}.get(s[j], 0)
            if depth == 0:
                return j
        raise SystemExit("style.css: 짝 없는 { — 움직임 규칙 묶기를 못 함")

    def gate(sel, g):
        parts, depth, cur = [], 0, ""
        for ch in sel:  # 괄호 밖 쉼표에서만 가름(:is(a, b) 안 쉼표는 그대로)
            depth += {"(": 1, ")": -1}.get(ch, 0)
            if ch == "," and depth == 0:
                parts.append(cur); cur = ""
            else:
                cur += ch
        out = []
        for x in (p.strip() for p in parts + [cur] if p.strip()):
            m = re.match(r"(?:html|:root)(?![\w-])", x)
            out += [x[:m.end()] + g + x[m.end():]] if m else [f"{g} {x}"] + ([g + x] if x[0] in ".#[:" else [])  # 글자로 시작(a · body)은 html일 수 없어 자손만
        return ",".join(out)

    def rules(body, g):
        out, i = [], 0
        while (k := body.find("{", i)) >= 0:
            e = close(body, k)
            head = body[i:k].strip()
            out.append(head + body[k:e + 1] if head.startswith("@") else gate(head, g) + body[k:e + 1])
            i = e + 1
        return "".join(out)

    out, i, n = [], 0, 0
    for m in re.finditer(r"@media[^{]*prefers-reduced-motion\s*:\s*(no-preference|reduce)[^{]*\{", blank):
        if m.start() < i:
            continue
        k = m.end() - 1
        e = close(blank, k)
        inner = blank[k + 1:e]
        out.append(css[i:k + 1] + rules(inner, no) + "}" if m.group(1) == "no-preference" else css[i:e + 1] + rules(inner, yes))
        i, n = e + 1, n + 1
    out.append(css[i:])
    if n < 9:
        raise SystemExit(f"style.css: 움직임 @media가 {n}개뿐 — 묶기 규칙이 어긋났는지 볼 것(11/1 밤 9개)")
    return "".join(out)


def gform(site):
    # 방명록 받는 곳 — 구글 폼(11/1 동원 버튼 "B 구글 폼 (권장)" — 시안 기준/브랜드 시안/방명록받는곳시안_v1_휴대폰_A·B.png): 우리 폼 모양 그대로 두고 구글 폼 응답 주소(formResponse)로 보냄,
    # 응답은 구글 폼 · 연결된 구글 시트에 한 줄씩(타임스탬프 | 이름 | 글). site.json contact.guestbook_gform {action · text} 둘이 있으면 켜짐(11/2부터 이름은 받지 않음 — 동원 '이름 날짜도 없이 그냥 내용만' · name 칸은 있어도 쓰지 않음) — 칸 번호는 구글 폼 '미리 채워진 링크'에서
    g = (site.get("contact") or {}).get("guestbook_gform") or {}
    if not all(str(g.get(k) or "").strip() for k in ("action", "text")):
        return None
    if not re.fullmatch(r"https://docs\.google\.com/forms/d/e/[\w-]+/formResponse", g["action"]) or not re.fullmatch(r"entry\.\d+", g["text"]):
        raise SystemExit("구글 폼 칸(contact.guestbook_gform)은 action 'https://docs.google.com/forms/d/e/…/formResponse' · text 'entry.숫자' 꼴이어야 함(name은 11/2부터 쓰지 않음)")
    return g


GUESTBOOK_ORIGINS = {"https://guestbook.namdongwon.com", "https://guestbook-staging.namdongwon.com"}
TURNSTILE_ORIGIN = "https://challenges.cloudflare.com"


def guestbook_worker(site):
    config = (site.get("contact") or {}).get("guestbook_worker") or {}
    origin = str(config.get("url") or "").strip().rstrip("/")
    if not origin:
        return None
    sitekey = str(config.get("turnstile_sitekey") or "").strip()
    if origin not in GUESTBOOK_ORIGINS or not re.fullmatch(r"[\w-]{1,128}", sitekey, re.ASCII):
        raise SystemExit("contact.guestbook_worker에는 방명록 Worker 주소와 공개 Turnstile 사이트 키가 필요합니다.")
    return origin, sitekey


def consent_html(L, gid, site_label, cid="", fid=""):  # cid: Clarity 프로젝트 ID(11/3) · fid: Cloudflare Web Analytics 비콘 토큰(12/17 파트너 줄 'C') — 있을 때마다 파트너가 하나씩 늘어남
    # 동의 창(11/1 동원 "고야드 식으로 하긴 하는데 좀 정확히 따라해봐" · 버튼 "안 1 — 고야드 문구 바탕") — 고야드(Didomi)처럼 세 단계: 첫 창 · 동의 관리 · 파트너 선택.
    # 글은 ui.json cz_…(고야드 · Didomi · IAB 원문 바탕 — 기준/레퍼런스/동의 창_고야드 · 프라다 원문_2026-11-01.md) · 움직임은 consent.js · 처음엔 숨김(consent.js가 엶)
    g = lambda k: e(L[k])  # noqa: E731

    def radio(label, no, ok):
        return (f'<span class="cz-rd" role="radiogroup" aria-label="{e(label)}">'
                f'<button type="button" role="radio" aria-checked="false" data-v="0">{no}</button>'
                f'<button type="button" role="radio" aria-checked="false" data-v="1">{ok}</button></span>')

    def opener(label, extra=""):  # '+' 펼침 — 바로 뒤의 .cz-d를 엶(consent.js)
        return f'<button type="button" class="cz-e{extra}" aria-expanded="false"><span class="cz-pl" aria-hidden="true">+</span>{label}</button>'

    def purpose(key):
        # 펼치면(고야드와 같음) 설명 · 예시 상자(예시 사이는 가는 줄) 아래에 '동의' 글자 + 단추 짝 — 단추는 consent.js가 .cz-rr로 옮김
        ex = "".join(f"<p>{e(x)}</p>" for x in L[f"cz_{key}_x"].split("|"))
        return (f'<div class="cz-r" data-k="{key}">{opener(g("cz_" + key))}{radio(L["cz_" + key], g("cz_no"), g("cz_ok"))}'
                f'<div class="cz-d" hidden><p class="cz-dd">{g("cz_" + key + "_d")}</p><div class="cz-ex"><b>{g("cz_ex_h")}</b>{ex}</div>'
                f'<div class="cz-rr"><span class="cz-rl">{g("cz_rr")}</span></div></div></div>')

    def head(n, title, back=""):
        return f'<div class="cz-h">{back}<h2 id="cz-t{n}">{title}</h2><button type="button" class="cz-c" aria-label="{g("cz_close")}">×</button></div>'
    site = e(site_label)
    partner = f'<button type="button" class="cz-pt">{g("cz_partner" + {1: "", 2: "2", 3: "3"}[1 + bool(cid) + bool(fid)])}</button>'  # 고야드처럼 파트너 선택 창을 바로 엶 · 파트너 수(Google + Clarity + Cloudflare 중 켜진 것)
    privacy = f'<a href="~R~privacy/">{g("cz_privacy")}</a>'
    policy = f'<a href="https://policies.google.com/privacy" target="_blank" rel="noopener">{g("cz_v_policy_l")}</a>'
    vendor = "Google Analytics Products"
    l1 = (f'<div class="cz-box cz-1" role="dialog" aria-modal="true" aria-label="{g("cz_label")}" hidden>'  # 셋 다 처음엔 숨김 — 숨긴 상자의 aria-modal을 main.js가 '다른 창 열림'으로 읽어 ⌘K 찾기가 막혔음(11/1 arrow 시험)
          f'<button type="button" class="cz-x">{g("cz_skip")}</button>'
          f'<p class="cz-m">{g("cz_text").replace("{partner}", partner)}</p>'
          f'<p class="cz-s">{g("cz_list_h")}<span>{g("cz_list")}</span></p>'
          f'<div class="cz-b"><button type="button" class="cz-more" aria-label="{g("cz_more_aria")}">{g("cz_more")}</button>'
          f'<button type="button" class="cz-yes" aria-label="{g("cz_yes_aria")}">{g("cz_yes")}</button></div></div>')
    l2 = (f'<div class="cz-box cz-2" role="dialog" aria-modal="true" aria-labelledby="cz-t2" hidden>{head(2, g("cz_p_title").replace("{site}", site))}'
          f'<p class="cz-t">{g("cz_p_text").replace("{privacy}", privacy)}</p><p class="cz-al">{g("cz_allow")}</p>{purpose("p1")}{purpose("p2")}'
          f'<p class="cz-f"><button type="button" class="cz-vb">{g("cz_partners")}</button></p>'
          f'<div class="cz-sr"><button type="button" class="cz-sv" aria-label="{g("cz_save_aria")}" disabled>{g("cz_save")}</button><em>{g("cz_note")}</em></div></div>')
    back = f'<button type="button" class="cz-bk" aria-label="{g("cz_back")}">←</button>'
    policy_c = f'<a href="https://privacy.microsoft.com/privacystatement" target="_blank" rel="noopener">{g("cz_v_policy_l")}</a>'

    policy_f = f'<a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener">{g("cz_v_policy_l")}</a>'

    def vrow(letter, key, name, pol, note=""):  # 파트너 한 줄(알파벳 머리 · 이름 + 차단/인증 · 펼치면 동의에 따른 처리 · (국외 이전 알림) · 처리정책) — G Google(11/1) · M Microsoft Clarity(11/3) · C Cloudflare(12/17)
        return (f'<p class="cz-lt">{letter}</p><div class="cz-r cz-vr" data-k="{key}">{opener(name)}{radio(name, g("cz_v_no"), g("cz_v_ok"))}'
                f'<div class="cz-d" hidden><div class="cz-vc">{opener(g("cz_v_consent"))}<span class="cz-rr"></span><ul class="cz-d" hidden><li>{g("cz_p2")}</li><li>{g("cz_p1")}</li></ul></div>'
                f'{f"<p>{note}</p>" if note else ""}<p>{pol}</p></div></div>')
    l3 = (f'<div class="cz-box cz-3" role="dialog" aria-modal="true" aria-labelledby="cz-t3" hidden>{head(3, g("cz_v_title").replace("{site}", site), back)}'
          f'<p class="cz-t">{g("cz_v_text")}</p><a class="cz-sk" href="#cz-sv3">{g("cz_v_skip")}</a>'
          f'<div class="cz-va"><b>{g("cz_v_all")}</b>{radio(L["cz_v_all"], g("cz_v_no"), g("cz_v_ok"))}</div><div class="cz-vl">'
          + vrow("G", "g", vendor, g("cz_v_policy").replace("{policy}", policy))
          + (vrow("M", "c", "Microsoft Clarity", g("cz_v_policy_c").replace("{policy}", policy_c)) if cid else "")
          + (vrow("C", "f", "Cloudflare Web Analytics", g("cz_v_policy_f").replace("{policy}", policy_f), g("cz_v_notice_f")) if fid else "") + '</div>'
          f'{opener(g("cz_user"), " cz-u")}<div class="cz-d cz-ui" hidden data-none="{g("cz_user_none")}" data-at="{g("cz_user_at")}"></div>'
          f'<div class="cz-sr"><button type="button" class="cz-sv" id="cz-sv3" aria-label="{g("cz_save_aria")}">{g("cz_save")}</button></div></div>')
    ca = (f' data-clarity="{e(cid)}"' if cid else "") + (f' data-cf="{e(fid)}"' if fid else "")
    # 11/18 동의 창 문단에 rd-extra — 읽기 모드 단추를 띄울지 셀 때(Readability isProbablyReaderable) 닫힌(hidden) 창 안 문단까지 세어
    # 글이 거의 없는 음악 · 인스타그램 쪽에도 단추가 뜨고, 열면 바닥글만 나왔음(실측). 클래스만 더함 — 모양 · 동작 · 화면 읽기는 그대로
    inner = re.sub(r'<p( class="([^"]*)")?>', lambda m: f'<p class="{(m.group(2) + " ") if m.group(2) else ""}rd-extra">', l1 + l2 + l3)
    # 동의 문구 판 번호(11/19 어드민 세션 전달 · 동원 카드 — 문구를 바꾼 뒤 '어느 판을 본 선택인지' 가름): ui.json의 cz_ 문구 여섯 판 + 파트너 목록(G · M · F — 12/17 Cloudflare 더함)의 지문 8자 —
    # 문구를 고치면 저절로 바뀜(손으로 올릴 번호 없음). consent.js가 고를 때 localStorage 'consent-ga'의 v에 같이 둠(이 기기 안에만 · 보내지 않음)
    czv = hashlib.sha256((json.dumps({k: v for k, v in load("ui.json").items() if k.startswith("cz_")}, ensure_ascii=False, sort_keys=True) + ("|G" if gid else "") + ("|M" if cid else "") + ("|F" if fid else "")).encode("utf-8")).hexdigest()[:8]
    return f'<div class="cz" id="cz" data-ga="{e(gid)}"{ca} data-czv="{czv}" data-turbo-permanent hidden>{inner}</div>\n'


def book_card(site):
    # 출간일 공유 카드(10/27 동원 "공유 카드는 B로 하자"): 나온 날(book.published)부터 book.card_until 전날까지는 링크 미리보기를 책 카드로
    # (그림 og-book.jpg · og-book-en.jpg + og:title을 책 제목으로) — 그 밖엔 이름 카드. 정적 사이트라 그날 뒤 처음 빌드할 때 바뀜
    # 11/21부터 책 카드는 시집 쪽(/book/)에만 — 첫 화면(/)은 늘 첫 화면 카드(og-home — 11/21 저녁부터 진짜 첫 화면 캡처 og_shot.py, 동원 "공유시 책 페이지가 아닌 내 랜딩페이지가 나오게" → 시안 공유카드랜딩시안_v1 'B (권장)')
    bk = site["book"]
    return date.fromisoformat(bk["published"]) <= build_day() < date.fromisoformat(bk.get("card_until", "9999-12-31"))


# 작품 이름 부호(10/24 ⑩ A): 영화·작품 〈 〉 · 책 『 』 · 시 「 」 · 전시 《 》 — 문장 부호 규정(2015)과 관행
MARKS = {"영화": "〈〉", "작품": "〈〉", "책": "『』", "시": "「」", "전시": "《》"}
# 일본어판(11/1 — 칸 정의서 3 · 8절): 책 · 영화 『 』 · 시 · 작품 · 전시 「 」(일본어 관행) — 기울임은 쓰지 않음
MARKS_JA = {"영화": "『』", "작품": "「」", "책": "『』", "시": "「」", "전시": "「」"}


def marked(kind, title, lang="ko"):
    if kind not in MARKS:
        raise ValueError(f"갈래 '{kind}'에 맞는 부호가 없음 — {' · '.join(MARKS)} 중 하나로")
    if lang == "en":  # 영어판(10/24): 영화 · 책 · 전시 · 작품은 기울임, 시는 따옴표(영어 관행)
        return f"“{e(title)}”" if kind == "시" else f"<i>{e(title)}</i>"
    if lang == "ru":  # 러시아어판(11/6): 작품 제목은 모두 «»(러시아 관행 — 기울임 없음)
        return f"«{e(title)}»"
    if lang == "fr":  # 프랑스어판(11/10): 책 · 영화 · 전시 · 작품은 기울임, 시는 « »(안쪽 좁은 붙임 공백)
        return f"«{NNB}{e(title)}{NNB}»" if kind == "시" else f"<i>{e(title)}</i>"
    if lang == "es":  # 스페인어판(11/10): 책 · 영화 · 전시 · 작품은 기울임, 시는 «»(RAE)
        return f"«{e(title)}»" if kind == "시" else f"<i>{e(title)}</i>"
    m = MARKS_JA[kind] if lang == "ja" else MARKS[kind]
    return m[0] + e(title) + m[1]


def jday(d):
    # 일본어판 날짜(11/1 칸 정의서 8절) — 2026年11月1日(숫자는 반각, 사이 빈칸 없음)
    return f"{d.year}年{d.month}月{d.day}日"


def rday(d, year=True):
    # 러시아어판 날짜(11/6) — 1 ноября 2026 г.(붙임 공백으로 한 덩어리)
    return f"{d.day}{NB}{MONTHS_RU[d.month - 1]}" + (f"{NB}{d.year}{NB}г." if year else "")


def frday(d, year=True):
    # 프랑스어판 날짜(11/10) — 1er novembre 2026 · 2 novembre 2026(초하루만 1er · 달은 소문자 · 붙임 공백으로 한 덩어리)
    return NB.join([("1er" if d.day == 1 else str(d.day)), MONTHS_FR[d.month - 1]] + ([str(d.year)] if year else []))


def fr_type(t):
    # 프랑스어 조판(11/10): « » 안쪽 · ; : ! ? 앞의 빈칸과 천 단위 빈칸(1 000)을 좁은 붙임 공백으로 — 원고는 보통 빈칸으로 씀
    t = re.sub(r"«[ \u00a0\u202f]*", "«" + NNB, t)
    t = re.sub(r"[ \u00a0\u202f]*»", NNB + "»", t)
    t = re.sub(r"(\d)[ \u00a0](\d{3})(?!\d)", r"\1" + NNB + r"\2", t)
    return re.sub(r"[ \u00a0]+([;:!?])", NNB + r"\1", t)


def fr_tree(o, on=False):
    # 원고 JSON의 'fr' 칸 안 글 모두에 fr_type(11/10 frtest — 찾기 색인 · 스크립트 글 · 페이지 설명은 쪽 글 바깥이라 fr_bind가 못 닿았음)
    if isinstance(o, dict):
        return {k: fr_tree(v, on or k == "fr") for k, v in o.items()}
    if isinstance(o, list):
        return [fr_tree(x, on) for x in o]
    return fr_type(o) if on and isinstance(o, str) else o


def fr_bind(html):
    # 프랑스어판 쪽 글(11/10): 빌드가 만든 글(날짜 · 부호 · 시 줄)에도 같은 조판 — 태그 · 스크립트 · 스타일 밖 글에만(원고 칸은 load()에서 이미)
    return "".join(x if i % 2 else fr_type(x) for i, x in enumerate(RU_SKIP.split(html)))


def esday(d, year=True):
    # 스페인어판 날짜(11/10) — 1 de noviembre de 2026(붙임 공백으로 한 덩어리 · 달은 소문자)
    return NB.join([str(d.day), "de", MONTHS_ES[d.month - 1]] + (["de", str(d.year)] if year else []))


def art_parts(a, lang="ko"):
    # 전시 작품 캡션(10/24 ⑩ · ⑫): 앞 '작가, 〈작품〉, 해' · 뒤 '《전시》, 미술관' — 빈 칸은 건너뜀
    head = ", ".join(x for x in (e(a.get("artist", "")), marked("작품", a["title"], lang) if a.get("title") else "", e(a.get("year", ""))) if x)
    tail = ", ".join(x for x in (marked("전시", a["show"], lang) if a.get("show") else "", e(a.get("venue", ""))) if x)
    return head, tail


def art_line(a, lang="ko"):
    # 한 줄로 쓸 때: '작가, 〈작품〉, 해 — 《전시》, 미술관'
    head, tail = art_parts(a, lang)
    return head + (" — " + tail if tail else "")


GB_MAX = 150  # 방명록 글 한도(12/16 동원 '150자로 하자 책 한 쪽에 들어가는' — 책 한 쪽 실측 약 137~154자 · 11/6엔 200 → 1,000)


def ig_dm(url):  # 11/18 인스타그램 프로필 주소 → 메시지 창 짧은 주소(ig.me/m/아이디 — 메타 공식) · 꼴이 다르면 그대로
    return re.sub(r"^https?://(?:www\.)?instagram\.com/([^/?#]+).*$", r"https://ig.me/m/\1", url)


def num_txt(n, lang):  # 11/18 숫자 천 단위를 말마다(동원 버튼 "숫자 표기를 말마다 (권장)") — 한 · 영 · 일 1,117 · 러 1 117(붙임 공백) · 프 1 117(좁은 붙임 공백) · 스 네 자리는 붙여 1117, 다섯 자리부터 12 345(RAE)
    n = int(n)
    if lang == "es" and n < 10000: return str(n)
    return f"{n:,}".replace(",", NB) if lang in ("ru", "es") else f"{n:,}".replace(",", NNB) if lang == "fr" else f"{n:,}"


def gb_max_txt(lang):
    return num_txt(GB_MAX, lang)  # 러시아어는 천 단위를 붙임 공백으로 · 스페인어는 네 자리를 붙여 씀(RAE — 1000)


ORIG_LABEL = {"ko": "원제", "en": "Original title", "ja": "原題", "ru": "Оригинальное название", "es": "Título original", "fr": "Titre original"}  # 영상 사실 줄의 원제 앞 낱말(11/6)


def sentence(w, lang="ko", kinds=None):
    # 대표 편 정보 한 문장(10/24 ⑩ A — Le Cinéma Club식): '영화 〈제목〉 만든 이. 2001. 일본.' / 'Film *Title* Maker. 2001. Japan.'
    # 제목 · 만든 이만 먹, 갈래 낱말과 나머지는 옅게(Kunsthalle Basel식 진하기 위계). 사람 이름은 한 덩어리로.
    # data-title은 부호 없는 제목 — 재생 단추 · 플레이어 이름(main.js). 영어판 제목은 <cite>가 기울임(style.css)
    who = e(w["creator"]).replace(" ", NB)
    # 원제(11/6 동원 'B 사실 줄 끝' — 시안 영상원제시안_v1 · Letterboxd · MUBI · Filmarks): videos.json의 orig · orig_lang(판마다 같음) —
    # 그 판의 제목과 다를 때만 사실 줄 끝에 '원제 リリイ・シュシュのすべて.' · 원제 글은 그 말의 lang으로
    orig, olang = (w.get("orig") or "").strip(), (w.get("orig_lang") or "").strip()
    lab = ORIG_LABEL.get(lang, "원제")
    lab = lab if lang == "ru" else lab.replace(" ", NB)  # 'Original title'은 한 덩어리 · 러시아어 두 낱말은 좁은 칸(768 옆 단)에서 낱말 사이로 갈리게
    ospan = (f'<span class="og">{lab}{"" if lang == "ja" else " "}<span class="on"><span lang="{e(olang)}">{e(orig)}</span>{"。" if lang == "ja" else "."}</span></span>'
             if orig and orig != w["title"] else "")  # 원제 + 마침표는 한 덩어리(.on) — 들어가면 통째로, 줄보다 길면 그 안에서 갈림
    facts = w.get("facts", [])
    tail = (" " + NB.join(f"{keep(x)}." for x in facts) if facts else "") + (f" {ospan}" if ospan else "")  # 연도 · 나라는 한 덩어리(11/6 — 원제가 붙은 뒤 '2001. / 일본.'으로 갈렸음 · 시안 B처럼 '만든 이.' 뒤에서 갈리게)
    kind = e((kinds or {}).get(w["kind"], w["kind"]))
    name = e(w["title"]) if lang in ("en", "es", "fr") else marked(w["kind"], w["title"], lang)  # 일본어판은 『 』 「 」(11/1)
    if lang == "ja":  # 일본어판(11/1): 부호 앞뒤 빈칸 없이 · 마침은 '。' — '映画『제목』만든 이。2001。日本。'(일본어 관행 — 『 』 안팎에 빈칸을 두지 않음)
        return (f'<p class="vt" data-title="{e(w["title"])}">{kind}<b><cite>{name}</cite>{who}</b>。'
                + "".join(f"{keep(x)}。" for x in w.get("facts", [])) + ospan + "</p>")
    return (f'<p class="vt" data-title="{e(w["title"])}">{kind} <b><cite>{name}</cite> {who}</b>.{tail}</p>')




def ui_lang(ui, lang):
    # ui.json → 그 판의 화면 낱말. 일본어가 아직 없는 칸은 한국어 그대로(11/1 — 번역을 넣기 전 빌드 · 빈 칸 알림은 ja_gaps)
    return {k: (v[lang] if lang in v else v["ko"]) if isinstance(v, dict) and "ko" in v else v for k, v in ui.items() if not k.startswith("_")}


def merge(a, b):
    # 영어 칸(en)을 한국어 위에 덮음 — 사전은 칸마다, 같은 길이의 사전 목록(링크 · 기록)은 순서대로, 나머지는 통째로
    if isinstance(a, dict) and isinstance(b, dict):
        return {**a, **{k: merge(a[k], v) if k in a else v for k, v in b.items()}}
    if isinstance(a, list) and isinstance(b, list) and len(a) == len(b) and all(isinstance(x, dict) for x in a + b):
        return [merge(x, y) for x, y in zip(a, b)]
    return b


def localize(obj, lang):
    # 옮긴 판(10/24 영어 · 11/1 일본어): 원고마다 붙은 그 말 칸('en' · 'ja')을 덮어씀 — 한국어판은 원고 그대로(옮긴 칸은 모두 뺌).
    # 그 말 칸에 없는 값은 한국어 그대로(영어 · 일본어 같은 규칙 — 빈 칸 알림은 ja_gaps)
    if isinstance(obj, dict):
        out = {k: localize(v, lang) for k, v in obj.items() if k not in TR}
        return merge(out, localize(obj[lang], lang)) if lang in TR and isinstance(obj.get(lang), dict) else out
    if isinstance(obj, list):
        return [localize(x, lang) for x in obj]
    return obj


# 관리 화면이 고치는 작은 표(데이터 설계서 v2 ① — 10/25 원고 옮기기): 지금 · 시집 소식 · 이달의 한 줄 · 연표. 시험처럼 site에 미리 넣어 준 표가 있으면 그것을
TABLES = {"now": "now.json", "news": "news.json", "monthly": "monthly.json", "years": "years.json"}
# 영어가 비면(설계서 5절 — 빈 글 ""과 칸 없음은 같은 뜻): 문장 칸(글 · 각주 · 영상 사실 · 스틸 출처)은 영어판에서 숨김(빈 글) · 이름 칸은 한국어 그대로 · 말이 없는 칸은 그대로
NAME_KEYS = {"label", "title", "creator", "artist", "show", "venue", "where", "name"}
PLAIN_KEYS = {"updated", "date", "month", "year", "kind", "thumb", "stills", "youtube_id", "post", "page", "n", "link", "url", "id", "orig", "orig_lang"}  # stills(11/1 — 그림 자리 목록, 말과 상관없음 · 빠져 있어 영어 · 일본어판에 스틸이 안 나왔음)


def tables(site):
    t = {k: site[k] if k in site else load(f) for k, f in TABLES.items()}
    # 연표 차례(11/19 어드민 칸 보강 — 칸 정의 기준/관리 화면 콘텐츠 · 미디어 칸 보강 칸 정의_v1.md 3 · 7절 1): 해 → 같은 해 안에서는 달(month · YYYY-MM)이
    # 없는 줄 먼저(원고 차례 그대로) → 달 있는 줄은 달 차례 · 관리 화면 저장 때와 같은 셈 · 달은 차례에만(사이트에 안 보임)
    yi = list((t["years"] or {}).get("items", []))
    yi = [r for _, r in sorted(enumerate(yi), key=lambda z: (str(z[1].get("year", "")), 1 if z[1].get("month") else 0, z[1].get("month") or "", z[0]))]
    t["years"] = {**t["years"], "items": yi}
    return t


# 11/19 어드민 칸 보강(칸 정의 v1 2 · 4 · 5 · 7절) — 권리 · 중심점 · 길이를 빌드가 읽는 도움
LICENSE_URL = {"cc0": "https://creativecommons.org/publicdomain/zero/1.0/", "pd": "https://creativecommons.org/publicdomain/mark/1.0/",
               "cc-by": "https://creativecommons.org/licenses/by/4.0/", "cc-by-sa": "https://creativecommons.org/licenses/by-sa/4.0/"}
LICENSE_COND = {"cc-by", "cc-by-sa", "press", "permission", "other"}  # 조건 갈래(출처 주소 · 확인한 날이 있어야 함) — self · cc0 · pd는 자유 갈래
DST_URL = "http://cv.iptc.org/newscodes/digitalsourcetype/"
FOCUS_RE = re.compile(r"(?:left|center|right|top|bottom|\d{1,3}(?:\.\d+)?%)(?: (?:left|center|right|top|bottom|\d{1,3}(?:\.\d+)?%))?")


def focus_style(v):  # 자를 때 중심점(focus · thumb_focus · cover_focus) → object-position — 관리 화면이 이미 검사한 값(낱말 · %)만 다시 확인해 넣음
    v = " ".join(str(v or "").split())
    return f' style="object-position:{v}"' if v and FOCUS_RE.fullmatch(v) else ""


def iso_secs(v):  # ISO 8601 길이(PT3M25S) → 초 · 못 읽으면 None
    m = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?", str(v or ""))
    if not m or not any(m.groups()):
        return None
    return int(m.group(1) or 0) * 3600 + int(m.group(2) or 0) * 60 + round(float(m.group(3) or 0))


def license_url(r):  # 7절 표 — 자유 갈래는 CC 주소 · 보도 자료 · 허락받음 · 기타는 출처 주소(없으면 넣지 않음) · 본인(self)은 넣지 않음
    code = (r or {}).get("license") or ""
    return LICENSE_URL.get(code) or ((r.get("source_url") or "") if code in ("press", "permission", "other") else "")


def image_ld(url, r, name=""):  # JSON-LD ImageObject — 출처(credit) · 쓰는 조건(license)이 하나라도 있을 때만(없으면 None)
    r = r or {}
    lic, cr = license_url(r), (r.get("credit") or "").strip()
    if not (lic or cr):
        return None
    o = {"@type": "ImageObject", "contentUrl": url}
    if name:
        o["name"] = name
    if cr:
        o["creditText"] = cr
    if lic:
        o["license"] = lic
    if r.get("license") in LICENSE_COND and r.get("source_url"):
        o["acquireLicensePage"] = r["source_url"]
    return o


def row_lang(row, lang):
    # 관리 화면이 고치는 표의 줄 → 그 말의 값(줄 안 en · ja 칸, 설계서 원칙 4). 한국어판은 옮긴 칸(en · ja)만 뺌 · 일본어가 비면 영어가 빌 때와 같은 규칙(11/1)
    if isinstance(row, list):
        return [row_lang(x, lang) for x in row]
    if not isinstance(row, dict):
        return row
    ko = {k: row_lang(v, lang) for k, v in row.items() if k not in TR}
    if lang not in TR:
        return ko
    en, out = row.get(lang) or {}, {}
    for k, v in ko.items():
        ev = en.get(k)
        if isinstance(row[k], dict):
            out[k] = row_lang({**row[k], lang: ev if isinstance(ev, dict) else {}}, lang)
        elif k in PLAIN_KEYS:
            out[k] = v
        elif ev in (None, "", []):
            out[k] = v if k in NAME_KEYS else ([] if isinstance(v, list) else "")
        else:
            out[k] = ev
    return out


# 12/15 동원 "A로 하자"(시안 기준/브랜드 시안/연표독학시안_v1) — 연표의 '독학'은 왼쪽 제목(혼자 배운 것)에 한 번만, 줄에는 분야 이름만.
# 원고와 옮긴 칸은 그대로 두고(' 독학'으로 끝나야 왼쪽 칸) 보일 때만 뺌 · 꼴이 다른 옮김 글은 그대로 보임
STUDY_CUT = {"ko": r" 독학$", "en": r"^Self-study (?:in|of) (?:the )?", "ja": r"を独学$", "ru": r"^Самостоятельное изучение ",
             "es": r"^Estudia | de forma autodidacta$", "fr": r"^Étudie (?:le |la |les |l[’'])?| en autodidacte$"}


def study_name(text, lang):
    s = re.sub(STUDY_CUT[lang], "", text.strip())
    if s == text.strip():
        return text
    return s if lang == "ru" else s[:1].upper() + s[1:]  # 러시아어는 제목 'Самостоятельное изучение'에 이어지는 생격이라 소문자 그대로


def link_url(site, lid):
    # 주소는 site.json links 한 곳에만(설계서 ③) — 다른 곳은 이름표(id)로 가리킴
    return next((l["url"] for l in site["links"] if l.get("id") == lid), "")


def is_art(p):
    # 작품 정보 칸에 글이 하나라도 있으면 작품 사진(자르지 않음 · 흰 벽 — 설계서 4-6)
    return bool(p.get("art")) and any(str(x).strip() for x in p["art"].values())


def tt(t, ko, tail="", q=None):
    # 작품 제목은 바로 붙은 문장부호 · 조사까지 한 덩어리(.tt — 칸에 들어가면 통째로 다음 줄, 칸보다 길면 그 안에서만 갈림 · 10/25 마지막 점검 ②③).
    # 시집 제목은 그 안을 표지 줄 나눔(큰 제목 | 작은 제목) 두 토막으로 다시 감쌈 — 칸보다 길 때(휴대폰 약력 등)도 '문을 열고 나오면 / 살아 있는 …' 자리에서만 나뉨
    if t in SPLIT:
        a, z = SPLIT[t]
        if ko or q:
            o, c = q or ("『", "』")  # q — 러시아어판 «»(11/6)
            sp = "" if t in NOSP else " "  # 일본어 제목은 두 토막 사이 빈칸 없이(토막 사이에서만 갈림)
            return f'<span class="tt"><span class="tt">{o}{a}</span>{sp}<span class="tt">{z}{c}{tail}</span></span>'
        return f'<span class="tt"><i><span class="tt">{a}</span> <span class="tt">{z}</span></i>{tail}</span>'  # 기울임은 한 제목에 하나
    if q:
        return f'<span class="tt">{q[0]}{t}{q[1]}{tail}</span>'
    return f'<span class="tt">『{t}』{tail}</span>' if ko else f'<span class="tt"><i>{t}</i>{tail}</span>'


def rich(s):
    # 영어 글의 *별표*는 기울임(작품 제목) — 이스케이프한 뒤에. 영어 제목 · 한국어 『제목』 모두 tt()로
    s = re.sub(r"\*([^*]+)\*([.,;:!?’”)]*)", lambda m: tt(m.group(1), False, m.group(2)), e(s))
    return names(re.sub(r"『([^』]*)』([가-힣]*)", lambda m: tt(m.group(1), True, m.group(2)), s))


def note_html(s, lang):
    # 연표 각주(10/25 40곳 2차 ④): 날짜 · 가운뎃점은 keep()대로, 작품 제목 안 띄어쓰기는 붙여 두 줄로 갈리지 않게 — 영어는 *별표* 기울임, 한국어는 〈 〉 《 》,
    # 일본어(11/1)는 『 』 「 」(기울임 없음)
    s = keep(s)
    if lang == "en":
        return re.sub(r"\*([^*]+)\*", lambda m: "<i>" + m.group(1).replace(" ", NB) + "</i>", s)
    if lang == "ja":  # 일본어는 글자 사이에서 갈려 붙임 공백만으로는 못 막음 — 제목을 한 덩어리(.tt)로
        return re.sub(r"[『「][^』」]*[』」]", lambda m: '<span class="tt">' + m.group(0).replace(" ", NB) + "</span>", s)
    if lang == "ru":  # 러시아어(11/6): «제목» 안 빈칸은 붙여 한 덩어리
        return re.sub(r"«[^»]*»", lambda m: m.group(0).replace(" ", NB), s)
    return re.sub(r"[〈《][^〉》]*[〉》]", lambda m: m.group(0).replace(" ", NB), s)


SEASON_WARNED = []


def season_of(d):
    # 24절기(10/25 40곳 2차 ⑤ A — ミナ ペルホネン식): d가 든 절기(시작 날이 d 이전인 마지막 것) → (한국어, 영어, 일본어). content/seasons.json 표 밖이면 None
    s = load("seasons.json")
    rows = sorted((date.fromisoformat(x), n) for k, v in s.items() if k.isdigit() for x, n in v)
    if not rows or d < rows[0][0] or d >= rows[-1][0] + timedelta(days=14):
        if not SEASON_WARNED:
            SEASON_WARNED.append(1)
            print(f"알림: 절기 표(content/seasons.json)에 {d}가 든 절기가 없어 '지금' 꼬리표 옆 절기를 뺌 — 다음 해 줄을 더할 것")
        return None
    n = [n for x, n in rows if x <= d][-1]
    return n, s["names_en"][n], (s.get("names_ja") or {}).get(n, n)  # 일본어판(11/1) 이름은 二十四節気 한자(names_ja) — 없으면 한국어


def new_tab_mark(h, nt):
    # 새 창 숨은 안내(11/19 UX 7차 ③ 동원 버튼 "새 창 안내 A '새 창'" — WCAG 기법 G201 · 에르메스 'New tab' · 르메르 'Opens in a new window' 실측):
    # target="_blank" 링크마다 화면 읽기에 ' (새 창)'을 더함 — aria-label이 있으면 이름표 끝에, 없으면 보이는 글로 이름표를 만들어(그림만이면 숨은 글 .sr) · 눈에 보이는 ↗는 그대로 두되
    # 화면 읽기는 건너뜀(aria-hidden — 크롬 접근성 트리에서 '교보문고에서 사기 ↗'처럼 기호가 이름에 들어가던 것) · 이미 붙은 링크는 그대로(두 번 돌아도 같음)
    # nt = {"html의 lang": " (새 창)" …} — content/ui.json js.<말>.new_tab(main.js 찾기 결과의 바깥 링크도 같은 말)
    lang = (re.search(r'<html[^>]*\blang="([\w-]+)"', h) or [None, "ko"])[1]
    word = nt.get(lang) or nt.get(lang.split("-")[0]) or nt["ko"]
    def one(m):
        attrs, body = m.group(1), m.group(2)
        if word in attrs or word in body:
            return m.group(0)
        if 'aria-label="' in attrs:
            attrs = re.sub(r'aria-label="([^"]*)"', lambda a: f'aria-label="{a.group(1)}{html_mod.escape(word, quote=True)}"', attrs, count=1)
            return f"<a{attrs}>{body}</a>"
        # 이름표가 없으면 보이는 글 + 새 창으로 이름표를 만듦(11/19 QA — 숨은 글 .sr로 붙이면 innerText · 시험이 읽는 링크 글에 ' (새 창)'이 섞였음) · ↗는 화면 읽기에서 뺌
        body = re.sub(r'(?<!aria-hidden="true">)↗', '<span aria-hidden="true">↗</span>', body)
        seen = " ".join(html_mod.unescape(re.sub(r"<[^>]+>", " ", re.sub(r'<(\w+)\b[^>]*\baria-hidden="true"[^>]*>.*?</\1>', "", body, flags=re.S))).split())
        if seen:
            return f'<a{attrs} aria-label="{html_mod.escape(seen + word, quote=True)}">{body}</a>'
        return f'<a{attrs}>{body}<span class="sr">{html_mod.escape(word, quote=False)}</span></a>'  # 글 없는 링크(그림만)는 숨은 글로
    head, sep, rest = h.partition("<body")
    return head + sep + re.sub(r'<a\b([^>]*\btarget="_blank"[^>]*)>(.*?)</a>', one, rest, flags=re.S)


def stanzas_of(text):
    # 연은 빈 줄로, 행은 한 줄씩
    out, cur = [], []
    for line in text.strip().splitlines():
        if line.strip():
            cur.append(line.strip())
        elif cur:
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return out

# 12/19 동원 '모바일 버전 시집 페이지 열 때 문 열리는 거 없애 이전 코드잖아' — 휴대폰(≤767) 첫 방문에는 문 장면을 건너뛰고 본 것으로만 적어 둠(?door로 부르면 그대로 봄 · 넓은 창은 그대로)
# 첫 그림이 그려지기 전에 html에 표시를 붙인다: js(움직임을 켬) · intro(문 장면 — 첫 방문 한 번만, '동작 줄이기'나 #주소로 들어오면 생략, ?door면 다시 봄)
PTR_ICONS = {"dot": '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>',  # 설정 '마우스' 두 그림(12/17)
             "system": '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5 18 13l-5.6.8 3.2 6-2.7 1.4-3.1-6L6 19z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>'}
HEAD_JS = """<script>(function(){var H=document.documentElement;H.classList.add("js");try{var th=localStorage.getItem("theme");if(th==="dark"||th==="system")H.setAttribute("data-theme",th)}catch(x){}try{if(localStorage.getItem("motion")==="reduce")H.setAttribute("data-motion","reduce")}catch(x){}try{var fs=localStorage.getItem("fs");if(fs==="l"||fs==="xl")H.setAttribute("data-fs",fs)}catch(x){}try{var m=H.getAttribute("data-motion")==="reduce"||matchMedia("(prefers-reduced-motion: reduce)").matches,
again=/[?&]door\\b/.test(location.search);if(matchMedia("(max-width:767px)").matches&&!localStorage.getItem("door"))localStorage.setItem("door","1");if(!m&&!location.hash&&(again||!localStorage.getItem("door"))){H.classList.add("intro");localStorage.setItem("door","1")}else if(localStorage.getItem("door"))H.classList.add("seen")}catch(x){}__CIN__})();</script>"""
# 문이 없는 쪽(소개 · 인스타그램 · 유튜브 · 연락)의 머리 스크립트 — js · 고른 화면 · 다시 온 표시만. 문을 본 표시(door)는 시집 쪽에서만 남김(소개로 먼저 와도 시집 쪽 첫 방문에 문이 열리게)
HEAD_JS_PLAIN = """<script>(function(){var H=document.documentElement;H.classList.add("js");try{var th=localStorage.getItem("theme");if(th==="dark"||th==="system")H.setAttribute("data-theme",th)}catch(x){}try{if(localStorage.getItem("motion")==="reduce")H.setAttribute("data-motion","reduce")}catch(x){}try{var fs=localStorage.getItem("fs");if(fs==="l"||fs==="xl")H.setAttribute("data-fs",fs)}catch(x){}try{if(localStorage.getItem("door"))H.classList.add("seen")}catch(x){}__CIN__})();</script>"""
# 쪽 사이 원형 전환(11/1 동원 버튼 '권하는 묶음으로 (권장)' — ⑩ '페이지 인트로'): 메뉴를 누른 쪽이 남긴 자리(sessionStorage cto: x · y · 때)가 5초 안이면
# 첫 그림 전에 cin을 붙여 그 자리에서 원이 닫힌 채 시작(여는 건 main.js) · '동작 줄이기' · 시집 첫 방문 문 장면(intro)이면 원 없이
CIN_JS = ('try{var c=JSON.parse(sessionStorage.getItem("cto")||"null");sessionStorage.removeItem("cto");'
          'if(c&&Date.now()-c[2]<5e3&&H.getAttribute("data-motion")!=="reduce"&&!matchMedia("(prefers-reduced-motion: reduce)").matches&&!H.classList.contains("intro"))'
          '{H.classList.add("cin");H.style.setProperty("--cx",c[0]+"px");H.style.setProperty("--cy",c[1]+"px")}}catch(x){}')
# 11/19 저녁 쪽 열림 C(동원 버튼 "C 토스식 차례로 또렷 (권장)" — 시안 쪽열림시안_v1 · 토스 실측 research_notes/쪽 열림 토스): 쪽 사이로 넘어와 그려지기 직전(pagereveal · View Transition일 때만)
# 첫 화면에 보이는 글 · 그림을 위에서부터 0.06초 차례로 흐림 8px → 또렷 0.6초(곡선 .333,.667,.667,1) — 많아야 10개(끝까지 약 1.2초) · 문 장면 · 움직임 줄이기면 안 함 · main.js(defer)는 늦어 머리에
STAG_JS = ('addEventListener("pagereveal",function(e){try{if(!e.viewTransition||H.classList.contains("intro")||H.getAttribute("data-motion")==="reduce"||matchMedia("(prefers-reduced-motion: reduce)").matches)return;'
           'var vh=innerHeight,seen=[],L=[];document.querySelectorAll("main h1,main h2,main h3,main p,main li,main img,main canvas,main figure,main dt,main dd").forEach(function(el){'
           'if(el.closest(".xs-st"))return;for(var q=el.parentElement;q;q=q.parentElement)if(seen.indexOf(q)>=0)return;var r=el.getBoundingClientRect();if(r.width<2||r.height<2||r.top>vh||r.bottom<0)return;seen.push(el);L.push([r.top,r.left,el])});'
           'L.sort(function(a,b){return a[0]-b[0]||a[1]-b[1]});L.slice(0,10).forEach(function(x,i){x[2].animate([{opacity:0,filter:"blur(8px)"},{opacity:1,filter:"blur(0)"}],{duration:600,delay:i*60,easing:"cubic-bezier(.333,.667,.667,1)",fill:"backwards"})})}catch(x){}});')
# 11/20 동원 "개인정보 처리 방침 누르면 마우스 나오고 움직이면 동그라미 되긴하는데 마우스가 번뜩이면서 가끔 보여" — 커서 점(cur-on · 기본 화살표 숨김)을 cursor.js(defer)가 켜면
# 첫 그림은 화살표로 그려지고 크롬은 움직일 때까지 그 화살표를 둠 → 머리에서 먼저 켬(마우스 기기 · 움직임 켬일 때만 — cursor.js sync와 같은 조건)
CUR_EARLY = ('try{var H=document.documentElement;if(localStorage.getItem("cursor")==="system")H.setAttribute("data-cursor","system");'
             'if(matchMedia("(hover: hover) and (pointer: fine)").matches&&H.getAttribute("data-motion")!=="reduce"&&H.getAttribute("data-cursor")!=="system"'
             '&&!matchMedia("(prefers-reduced-motion: reduce)").matches)H.classList.add("cur-on")}catch(x){}')
HEAD_JS, HEAD_JS_PLAIN = HEAD_JS.replace("__CIN__", STAG_JS + CUR_EARLY), HEAD_JS_PLAIN.replace("__CIN__", STAG_JS + CUR_EARLY)  # 11/19 원형 전환 뺌(동원 버튼 "A 원 빼기") — CIN_JS는 쓰지 않음(남은 sessionStorage cto는 읽지 않음)
# 11/18 옛 주소 이어 주기(동원 버튼 "옛 주소 이어 주기 (권장)"): 10/31 쪽 나누기 전 한 쪽 주소(/#poem · /#toc · /#l7 · /#photo · /#contact …)가 첫 화면 맨 위로 떨어졌음(실측 9곳)
# → 판 첫 화면에서 옮겨 간 칸 이름이면 그 쪽으로 바로 바꿔 감(location.replace — 뒤로 가기에 옛 주소가 남지 않게 · 그리기 전 머리에서). 첫 화면에 있는 칸(#me · #y3 …)은 그대로
OLD_HASH_JS = ('(function(){var h=location.hash.slice(1),m=location.pathname.match(/^(\\/(?:en|ja|ru|es|fr)\\/|\\/)(?:index\\.html)?$/);if(!h||!m)return;'
               'var R=[[/^(poem|toc|palette|mline|bookcard|[ltn]\\d+)$/,"book/"],[/^(photo|posts|p\\d+|v-[\\w-]+-\\d+)$/,"photo/"],[/^video$/,"video/"],[/^(music|mu\\d+)$/,"music/"],'
               '[/^(contact|fq\\d+)$/,"contact/"],[/^guestbook$/,"guestbook/"],[/^rococo$/,"rococo/"]];'
               'for(var i=0;i<R.length;i++)if(R[i][0].test(h)){location.replace(m[1]+R[i][1]+location.search+"#"+h);return}})();')
HEAD_JS, HEAD_JS_PLAIN = (x.replace("<script>(function(){var H=", "<script>" + OLD_HASH_JS + "(function(){var H=", 1) for x in (HEAD_JS, HEAD_JS_PLAIN))
# 페이지 이어 받기(11/21 B — Hotwire Turbo · 동원 버튼 "Hotwire Turbo (권장)"): 1단계는 소개 · 시집(여섯 판)만 — 그 사이를 오가면 body만 갈아 끼움(새 페이지를 받으면 크롬이
# 첫 마우스 움직임 전까지 커서를 다시 안 정해 화살표가 남던 것 — 11/20 가려냄). 머리 시작 줄은 갈아 끼울 때 다시 돌지 않게(data-turbo-eval="false" — 문 · 테마 · 프리로더는 처음 한 번),
# 머리 표시 셋: 같은 문서 넘김 효과(헤더 · 메뉴 점 · 밑줄 View Transition 이름은 style.css 그대로) · 찍어 둔 화면 쓰지 않음(뒤로 가기도 새로 그림) · 스크립트 지문(다르면 새로 받음 — 배포 뒤 옛 main.js가 새 HTML을 맡지 않게)
TURBO_PG = ("", "book", "photo", "video", "music", "rococo", "guestbook", "contact")  # 11/21 2단계(동원 "화살표 안 나와") — 메뉴 페이지 모두 · 처리방침 · 404는 꼴이 달라(main.js 없음) 새로 받음
HEAD_JS, HEAD_JS_PLAIN = (x.replace("<script>", '<script data-turbo-eval="false">', 1) for x in (HEAD_JS, HEAD_JS_PLAIN))
TURBO_HEAD = '<meta name="view-transition" content="same-origin">\n<meta name="turbo-cache-control" content="no-cache">\n<meta name="ndw-build" content="~TB~" data-turbo-track="reload">\n'
# 프리로더(11/18 밤 동원 "개인 포트폴리오 사이트인데 있는 게 낫지 않을까 좀 있어 보이잖아" → '늦을 때만' → 시안 기준/브랜드 시안/프리로더시안_v1 → 버튼 "A 이름 + 가는 줄 (권장)"):
# 관리 화면 로딩(admin.css .boot)과 같은 꼴 — 0.4초가 지나도 쪽이 아직 다 안 왔을 때(DOMContentLoaded 전 — readyState는 뒤로 미룬 스크립트를 기다리기 전에 interactive가 되어 못 씀)만 NAMDONGWON · CREATIVE STUDIO + 흐르는 먹 줄 · 다 그려지면(DOMContentLoaded) 0.45초에 걷힘 · 4초 상한
# 첫 방문 문 장면(html.intro) 때는 띄우지 않음 · 고른 화면(어둡게)과 움직임 줄이기를 따름 · style.css가 아직 안 왔을 수 있어 색 · 꼴은 붙여 씀(CSP style-src 'unsafe-inline') · 읽기 도구엔 숨김
PL_JS = ('(function(){var H=document.documentElement;if(H.classList.contains("intro"))return;var el,ok=0,t=setTimeout(function(){if(ok)return;'
         'var th=H.getAttribute("data-theme"),d=th==="dark"||(th==="system"&&matchMedia("(prefers-color-scheme: dark)").matches),bg=d?"#141414":"#fff",ink=d?"#ecebe6":"#111",mu=d?"#8c8b87":"#717171",ln=d?"#2a2a2a":"#e6e6e6",'
         'rm=H.getAttribute("data-motion")==="reduce"||matchMedia("(prefers-reduced-motion: reduce)").matches;el=document.createElement("div");el.id="pl";el.setAttribute("aria-hidden","true");'
         'el.style.cssText="position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:"+bg+";transition:opacity .45s ease";'
         'el.innerHTML="<style>@keyframes plln{from{transform:translateX(-100%)}to{transform:translateX(250%)}}</style><div style=\\"font:400 22px/1 Didot,\'Bodoni 72\',\'Bodoni MT\',serif;letter-spacing:.1em;color:"+ink+";text-align:center\\">NAMDONGWON'
         '<small style=\\"display:block;margin-top:9px;font:600 9px/1 -apple-system,\'Apple SD Gothic Neo\',sans-serif;letter-spacing:.38em;color:"+mu+"\\">CREATIVE STUDIO</small></div>'
         '<div style=\\"position:relative;width:120px;height:2px;background:"+ln+";overflow:hidden\\"><i style=\\"position:absolute;left:0;top:0;bottom:0;width:40%;background:"+ink+(rm?";transform:translateX(75%)":";animation:plln 1.2s linear infinite")+"\\"></i></div>";'
         'H.appendChild(el)},400);function done(){ok=1;clearTimeout(t);if(!el)return;var e=el;el=null;e.style.pointerEvents="none";e.style.opacity="0";setTimeout(function(){e.remove()},500)}'
         'document.addEventListener("ndw-book-ready",done,{once:true});document.addEventListener("DOMContentLoaded",done);setTimeout(done,4000)})();')
HEAD_JS, HEAD_JS_PLAIN = (x[:x.rindex("</script>")] + PL_JS + "</script>" for x in (HEAD_JS, HEAD_JS_PLAIN))
# 시집 본문과 스타일이 도착하면 메인 스크립트가 늦어도 첫 화면을 사용할 수 있어요.
BOOK_READY_JS = '<script data-turbo-eval="false">document.dispatchEvent(new Event("ndw-book-ready"));</script>'
# 쪽 넘김 미리 받기(11/4 동원 '넣기 (권장)' — Speculation Rules · 구글 검색 · Shopify가 씀): 같은 사이트 쪽 링크에 마우스를 올리거나 누르기 시작하면 그 쪽 HTML을 미리 받아 둠(moderate).
# 미리 '그리기'(prerender)가 아니라 '받기'(prefetch) — 그리기는 원형 전환(cto) · 문 장면 · 들어오는 장면이 손님이 보기 전에 끝나 버림. 받기는 스크립트를 돌리지 않아 통계 · 동의에도 닿지 않음.
# 지원: 크롬 · 엣지 · 안드로이드 크롬 · 사파리는 받기를 만드는 중(2026-05 WebKit 트렁크) — 모르는 브라우저는 이 줄을 그냥 넘김. 파일(점 있는 주소) · 새 탭 · 내려받기는 뺌
SPEC_RULES = ('<script type="speculationrules">' + json.dumps({"prefetch": [{"where": {"and": [{"href_matches": "/*"}, {"not": {"href_matches": "/*.*"}},
              {"not": {"selector_matches": "[target=_blank], [download]"}}]}, "eagerness": "moderate"}]}) + "</script>")

# 쪽 나누기(10/31 동원 "랜딩페이지는 내 소개를 넣고, 다른 시집, 인스타그램, 유튜브 이런 것들은 따로 페이지를 분리 … 연락페이지도 따로 빼는 게 좋다고 생각해"
# · 버튼 '같은 도메인 아래 주소 (권장)' · "지금 구조 만들어"): 쪽 열쇠(주소 폴더) → 그 쪽에 담는 칸 id, 첫째가 그 쪽 맨 위 칸. "" = 첫 화면(소개)
PAGES = {"": ("me",), "book": ("home", "poem", "palette"), "photo": ("photo",), "video": ("video",), "music": ("music",), "rococo": ("rococo",), "guestbook": ("guestbook",), "contact": ("contact",)}  # 11/2 방명록 쪽(동원 "방명록 사이트를 먼저 추가") — 연락 칸 안에서 떼어 /guestbook/
NAV_PG = ("", "book", "photo", "video", "music", "rococo", "guestbook")  # 맨 위 메뉴 · 휴대폰 메뉴 차례(11/17 음악 — 유튜브 다음)
PAGE_PRE = {"t": "book", "l": "book", "n": "book", "pn": "book", "pnr": "book", "toc": "book", "bookcard": "book", "mline": "book", "y": "", "p": "photo", "fq": "contact", "mu": "music", "back": "book", "write": "guestbook", "rc-feat": "rococo", "v-intro": "video", "v-film": "video", "v-stills": "video", "v-credits": "video", "v-next": "video"}  # 12/8 유튜브 E 장(소개 · 영상 · 스틸 · 크레딧 · 다음 편)  # 칸 안 자리 id → 쪽(차례 t · 시 행 l · 소식 n · 연표 y · 사진 p · 이달의 한 줄 무대 mline 11/4)


# 보안 덧막이(11/16 관리 화면 세션 보안 점검 '기준/보안 점검_2026-11-16.md' · 동원 "응, 고쳐"): GitHub Pages는 머리줄을 못 보내 <meta> CSP로.
# 허용은 지금 쓰는 곳만 — 스스로(self) · GA4(googletagmanager · google-analytics · www.google.com/g/collect — 실측 11/16 gtag가 이리로도 보냄) · Clarity · Cloudflare 웹 분석 · YouTube(nocookie 포함) · 구글 폼.
# 쪽 안 스크립트(머리 시작 줄 · speculationrules)와 onerror · onload 같은 속성은 그 쪽의 글로 sha256을 재어 허락('unsafe-inline' 없이) · 데이터 JSON(application/json · ld+json)은 실행되지 않아 뺌
# frame-ancestors · report-uri는 meta로 안 됨 — 뺌. 스타일은 JS가 style을 바꾸고 style 속성 셋이 있어 'unsafe-inline' 그대로
# 이벤트 속성 대신 쓰는 작은 스크립트(12/6 제안 11 — CSP에서 'unsafe-hashes' 빼기): 같은 글이라 쪽마다 해시 하나
# · main.js를 못 받으면 .js · .intro를 빼서 글이 숨은 채로 남지 않게(전엔 <script onerror>) — main.js 태그 바로 뒤에 두어 오류 알림보다 먼저 붙음
MAIN_ERR_JS = '<script data-turbo-eval="false">(function(s){s&&s.addEventListener("error",function(){document.documentElement.classList.remove("js","intro")})})(document.querySelector(\'script[src$="assets/main.js"]\'))</script>'
PAGE_SHARE_JS = '<script data-turbo-eval="false">' + (SRC / "page-share.js").read_text(encoding="utf-8") + '</script>'
# · 첫 화면 사람 사진이 오면(이미 와 있어도) .tk에 pgo — main.js가 더 늦게 같은 일을 이어 받음(전엔 <img onload · onerror>)
TK_PGO_JS = '<script data-turbo-eval="false">(function(i){var t=i&&i.closest(".tk");if(!t)return;function g(){t.classList.add("pgo")}if(i.complete)g();else{i.addEventListener("load",g);i.addEventListener("error",g)}})(document.currentScript.previousElementSibling)</script>'
# 12/18 처리방침 점검 제안 2(동원 '2번만 진행' — 기준/처리방침 정리 제안 목록): 안 쓰는 곳은 허용하지 않음 — Clarity(*.clarity.ms · c.bing.com)는 analytics.clarity를 켠 때만,
# 구글 폼(docs.google.com — connect · form-action)은 방명록 Worker가 없어 구글 폼으로 받는 쪽일 때만. main()이 켜짐을 CSP_CFG에 적음
CSP_CFG = {"clarity": False, "gform": False, "cfwa": False}  # 12/19 cfwa(Cloudflare Web Analytics)도 켜진 때만 — 12/19 동원이 방문 수 측정을 GA4 하나로 줄여 site.json analytics.cloudflare를 비움
CSP_HOSTS = {
    "script": "https://www.googletagmanager.com https://www.youtube.com",
    "connect": "https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://www.google.com",
    "img": "https://*.google-analytics.com https://*.googletagmanager.com https://www.google.com",
    "frame": "https://www.youtube-nocookie.com https://www.youtube.com",
}
CSP_CF = {"script": " https://static.cloudflareinsights.com", "connect": " https://cloudflareinsights.com"}
CSP_CLARITY = {"script": " https://*.clarity.ms", "connect": " https://*.clarity.ms", "img": " https://*.clarity.ms https://c.bing.com"}


def csp_hashes(h):
    def sha(s):
        return "'sha256-" + base64.b64encode(hashlib.sha256(s.encode("utf-8")).digest()).decode() + "'"
    scripts = {sha(body) for attrs, body in re.findall(r"<script\b([^>]*)>(.*?)</script>", h, re.S)
               if "src=" not in attrs and not re.search(r'type="application/(?:ld\+)?json"', attrs)}
    hands = {sha(html.unescape(v)) for v in re.findall(r'\son[a-z]+="([^"]*)"', h)}
    return scripts, hands


CSP_JOIN = [set(), set()]  # 페이지 이어 받기(11/21) — 갈아 끼우는 페이지끼리는 CSP 한 벌(합친 해시): 머리의 CSP <meta>가 페이지마다 다르면 Turbo가 새 것을 더 넣어 두 정책이 겹쳐 걸림(둘 다 통과해야 함)


def csp_meta(h, join=False, worker=None):
    scripts, hands = csp_hashes(h)
    if join:
        scripts, hands = scripts | CSP_JOIN[0], hands | CSP_JOIN[1]
    if hands:  # 인라인 이벤트 속성(onclick · onload …)은 쓰지 않기로 함(12/6 제안 11) — 생기면 알리고, 막히지 않게 unsafe-hashes로 허락
        print(f"알림: 인라인 이벤트 속성 {len(hands)}종 — 작은 <script>나 main.js의 addEventListener로 옮길 것(CSP unsafe-hashes가 다시 들어감)")
    s = " ".join(sorted(scripts)) + ((" 'unsafe-hashes' " + " ".join(sorted(hands))) if hands else "")
    challenge = f" {TURNSTILE_ORIGIN}" if worker else ""
    api = f" {worker[0]}" if worker else ""
    cl = CSP_CLARITY if CSP_CFG["clarity"] else {"script": "", "connect": "", "img": ""}
    cf = CSP_CF if CSP_CFG["cfwa"] else {"script": "", "connect": ""}
    gf = " https://docs.google.com" if (CSP_CFG["gform"] and not worker) else ""
    pol = (f"default-src 'self'; script-src 'self' {s} {CSP_HOSTS['script']}{cl['script']}{cf['script']}{challenge}; style-src 'self' 'unsafe-inline'; "
           f"img-src 'self' data: blob: {CSP_HOSTS['img']}{cl['img']}; font-src 'self' data:; connect-src 'self' {CSP_HOSTS['connect']}{cl['connect']}{cf['connect']}{gf}{api}{challenge}; "
           f"frame-src {CSP_HOSTS['frame']}{challenge}; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'{gf}")
    return f'<meta http-equiv="Content-Security-Policy" content="{pol}">'


def with_csp(h, join=False, worker=None):  # <meta charset> 바로 뒤에(쪽 안 첫 스크립트보다 앞)
    # 11/21 CSP는 늘 제 줄에 — 스테이징 빌드가 방문 셈(cloudflareinsights)이 든 줄을 통째로 지우는데 CSP에도 그 주소가 있어, 같은 줄의 <html lang> · charset까지 사라졌음(처리방침 lang 빈칸 실측)
    return h.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + csp_meta(h, join, worker) + "\n", 1)


def page_of(aid):
    for k, ids in PAGES.items():
        if aid in ids:
            return k
    m = re.fullmatch(r"([a-z]+)\d+", aid)
    return PAGE_PRE.get(m.group(1) if m else aid, "")


CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"
VFIRST = {9: 8, 10: 8, 11: 8, 14: 13, 15: 13, 16: 13, 19: 18}  # 겹모음은 두 번에 침: ㅘㅙㅚ←ㅗ · ㅝㅞㅟ←ㅜ · ㅢ←ㅡ


def typing_steps(text):
    # 이름을 두벌식으로 칠 때 화면에 보이는 차례(남동원 → ㄴ 나 남 남ㄷ 남도 남동 남동ㅇ 남동우 남동워 남동원).
    # 페이지에 적어 두면 이 글자들이 줄인 글꼴에 함께 들어감(첫 화면 이름 자모 타자 — main.js)
    out, done = [], ""
    for ch in unicodedata.normalize("NFC", text):
        code = ord(ch) - 0xAC00
        if 0 <= code < 11172:
            c, v, t = code // 588, (code % 588) // 28, code % 28

            def syl(vv, tt=0):
                return chr(0xAC00 + (c * 21 + vv) * 28 + tt)
            out.append(done + CHO[c])
            if v in VFIRST:
                out.append(done + syl(VFIRST[v]))
            out.append(done + syl(v))
            if t:
                out.append(done + syl(v, t))
        elif ch.strip():
            out.append(done + ch)
        done += ch
    return out


def find(root, name, must_in=""):
    # 맥 한글 이름은 NFD로 저장될 때가 있어 NFC로 맞춰 찾는다
    if not root.exists():
        return None
    for dp, dn, fn in os.walk(root):
        for f in fn:
            if unicodedata.normalize("NFC", f) == name and must_in in unicodedata.normalize("NFC", dp):
                return Path(dp) / f
    return None


MU_PLAY = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M4.5 2.8v10.4L13 8z" fill="currentColor"/></svg>'
MU_PAUSE = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M4 3h2.6v10H4zM9.4 3H12v10H9.4z" fill="currentColor"/></svg>'


LRC_T = re.compile(r"\[(\d+):(\d{1,2}(?:\.\d+)?)\]")


def parse_lrc(s):  # 11/23 가사 따라가기(음악 v3 'A 레코드판 + D 가사 따라가기') — 곡의 줄 시간표(LRC 글: '[01:23.45]가사 한 줄' · 빈 줄 '[01:30.00]'은 연 사이) → [(초, 줄)] · 없으면 []
    out = []
    for line in str(s or "").splitlines():
        ts = LRC_T.findall(line)
        if not ts:
            continue  # [ar:…] 같은 머리 줄 · 시간 없는 줄은 건너뜀
        txt = LRC_T.sub("", line).strip()
        out += [(int(m) * 60 + float(sec), txt) for m, sec in ts]
    return sorted(out, key=lambda x: x[0])


def music_items(mu):  # 음악 곡(11/17) — public만 · 새 곡이 위 · 소리 파일이 있는 곡만 · 길이(dur)가 비면 맥 afinfo로 잼(없으면 빈칸 — 재생하면 main.js가 채움)
    out = []
    for x in sorted((x for x in mu.get("items", []) if x.get("status", "public") == "public"), key=lambda x: x.get("date", ""), reverse=True):
        f = CONTENT / "music" / x.get("file", "")
        if not x.get("file") or not f.is_file():
            print(f"  [음악] 소리 파일 없음 — 뺌: {x.get('id')} ({x.get('file')})")
            continue
        if not x.get("dur") and shutil.which("afinfo"):
            m = re.search(r"estimated duration: ([\d.]+)", subprocess.run(["afinfo", str(f)], capture_output=True, text=True).stdout)
            x = {**x, "dur": round(float(m.group(1))) if m else 0}
        out.append(x)
    return out


# 11/18 다른 이름으로도 찾기 — 한글을 국어의 로마자 표기법(2000) 꼴로 소리 바꿈 없이 글자마다 옮김(탁본 → takbon · 아름다울 남 → areumdaul nam) · 찾을 낱말 전용(보이지 않음)
RR_CHO = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"]
RR_JUNG = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"]
RR_JONG = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"]


def romanize(s):
    out = []
    for c in s:
        k = ord(c) - 0xAC00
        out.append(RR_CHO[k // 588] + RR_JUNG[(k % 588) // 28] + RR_JONG[k % 28] if 0 <= k < 11172 else c)
    return "".join(out)


def load(name):
    return fr_tree(json.loads((CONTENT / name).read_text(encoding="utf-8")))  # 'fr' 칸은 프랑스 조판으로(11/10)


def fp(b):  # 파일 지문 — 내용 sha256 앞 10자(11/2 캐시 버스팅: 내용이 바뀌면 주소 끝 ?v=가 바뀜)
    return hashlib.sha256(b).hexdigest()[:10]


def save_jpg(src, dst, maxw, quality=80):
    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")  # 사진 속 정보(위치 등)는 저장하지 않음
    if im.width > maxw:
        im = im.resize((maxw, round(im.height * maxw / im.width)), Image.LANCZOS)
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(dst, "JPEG", quality=quality, optimize=True, progressive=True)
    return im.size


def psrc(p):
    # 사진 원본 자리 — content/photos(12/13 인스타그램 연동 끊음 · 사진 속 정보를 지운 폭 1080 JPEG만 둠 — 공개 저장소)
    return CONTENT / "photos" / p["file"]


_PHOTO = {}  # 원본 자리 → (확장자, 바이트) — 한 번 굽고 세 판이 같이 씀


_XSC = {}  # 한 번의 빌드 안 — 원본 자리 → 색(쪽마다 메뉴에서 다시 재지 않게)


def strip_color(src):
    # 12/8 인스타그램 J 색 순서 띠(동원 "J 색 순서 띠 너무 좋다 이거로 하자" — 시안 기준/브랜드 시안/인스타인터랙션시안_v1/J_색순서띠):
    # 사진 평균 색(띠 바탕) · 채도 가중 색상(원형 평균) · 채도 · 밝기 — 시안 colors.json과 같은 셈(48 × 64로 줄여 잼) · 원본 지문으로 .cache/xs에 두고 같으면 꺼내 씀(photo_pick과 같은 꼴)
    if str(src) in _XSC:
        return _XSC[str(src)]
    data = Path(src).read_bytes()
    key = hashlib.sha1(data + b"|xs-color-v1").hexdigest()[:20]
    hit = HERE / ".cache/xs" / f"{key}.json"
    if hit.exists():
        _XSC[str(src)] = json.loads(hit.read_text(encoding="utf-8"))
        return _XSC[str(src)]
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB").resize((48, 64))
    px = list(im.getdata())
    r, g, b = (sum(c[j] for c in px) / len(px) for j in range(3))
    sx = sy = ws = 0.0
    for c in px:
        h, l, s = colorsys.rgb_to_hls(c[0] / 255, c[1] / 255, c[2] / 255)
        w = s * (1 - abs(2 * l - 1))
        sx += math.cos(h * 2 * math.pi) * w
        sy += math.sin(h * 2 * math.pi) * w
        ws += w
    out = {"hex": "#%02x%02x%02x" % (round(r), round(g), round(b)), "hue": round((math.degrees(math.atan2(sy, sx)) + 360) % 360, 1),
           "sat": round(math.hypot(sx, sy) / max(ws, 1e-6), 3), "lum": round(colorsys.rgb_to_hls(r / 255, g / 255, b / 255)[1], 3)}
    hit.parent.mkdir(parents=True, exist_ok=True)
    hit.write_text(json.dumps(out), encoding="utf-8")
    _XSC[str(src)] = out
    return out


def strip_key(c):  # 차례 — 채도가 낮은(무채색에 가까운) 사진은 끝에 밝은 것부터, 나머지는 색상 30° 묶음(빨강 → 보라) · 같은 묶음 안에서 밝기(시안 그대로)
    if c["sat"] < 0.18:
        return (1, -c["lum"])
    return (0, ((c["hue"] + 20) % 360) // 30, c["lum"])


def item_color(p, k, src):
    # 띠의 색 — 12/13 새 사진 100장은 동원이 시안(사진색띠시안_v1 I안)에서 본 막대 색 bar와 차례를 정한 평균 색 avg를 photos.json에 저장해 둔 값 그대로 · 값이 없는 사진만 지금 평균 색
    stored = p if k == 0 else {}
    c = stored.get("avg") or strip_color(src)
    return {**c, "hex": stored["bar"]} if re.fullmatch(r"#[0-9a-fA-F]{6}", str(stored.get("bar") or "")) else c  # 색 꼴만 받음(style 칸에 그대로 들어감)


def photo_pick(src):
    # 사진 꼴(11/2 동원 버튼 'WebP 80 (권장)' — 비교 기준/브랜드 시안/사진압축시안_v1.png): 같은 1080px에서
    # WebP 80과 JPEG 80 가운데 작은 쪽(결이 아주 촘촘한 몇 장은 WebP가 더 커서 JPEG). 늘 다시 구움 — 받은 파일을 그대로 싣는 길은 없음(사진 속 정보)
    k = str(src)
    if k not in _PHOTO:
        # 디스크 저장(11/2 QA — 빌드마다 사진을 새로 구워 관리 화면 미리 보기가 3초 → 13초로 늘었음): 원본 내용의 지문으로 .cache/photo_pick에 두고 같으면 꺼내 씀
        raw = Path(src).read_bytes()
        key = hashlib.sha1(raw + b"|webp80-v1").hexdigest()[:20]
        pc = HERE / ".cache/photo_pick"
        hit = next((f for f in (pc / f"{key}.webp", pc / f"{key}.jpg") if f.exists()), None)
        if hit:
            _PHOTO[k] = (hit.suffix[1:], hit.read_bytes())
            return _PHOTO[k]
        im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")  # 사진 속 정보(위치 등)는 저장하지 않음
        if im.width > 1080:
            im = im.resize((1080, round(im.height * 1080 / im.width)), Image.LANCZOS)
        b = io.BytesIO()
        im.save(b, "JPEG", quality=80, optimize=True, progressive=True)
        jb = b.getvalue()
        b = io.BytesIO()
        im.save(b, "WEBP", quality=80, method=6)
        wb = b.getvalue()
        _PHOTO[k] = ("webp", wb) if len(wb) < len(jb) else ("jpg", jb)
        pc.mkdir(parents=True, exist_ok=True)
        (pc / f"{key}.{_PHOTO[k][0]}").write_bytes(_PHOTO[k][1])
    return _PHOTO[k]


def out_size(src, maxw):
    # save_jpg가 저장할 크기(그림을 다 풀지 않고 머리만 읽음, 사진 속 회전 정보 반영) — <img>의 width · height를 실제 비율로
    with Image.open(src) as im:
        w, h = im.size
        if im.getexif().get(274) in (5, 6, 7, 8):
            w, h = h, w
    return (maxw, round(h * maxw / w)) if w > maxw else (w, h)


def font(path, size):
    return ImageFont.truetype(str(path), size)


def used_text(pages):
    # 줄인 글꼴에 남길 글자: 만든 쪽(HTML)의 모든 글자 + main.js의 문자열(안내 문구) + 늘 남길 것. main.js의 주석 글자는 빼서 가볍게
    js = (SRC / "main.js").read_text(encoding="utf-8")
    strings = "".join(m.group(0) for m in re.finditer(r'"(?:[^"\\\n]|\\.)*"|`[^`]*`', js))
    return unicodedata.normalize("NFC", "".join(pages) + strings + ALWAYS)


def first_text(page):
    # 첫 화면 작은 판(FIRST)에 담을 글자 — 만든 한국어판 쪽에서: 문 글자(.door .t) · 부제(#home .hs) · #home 전체(이름 치는 중간 글자 data-type 포함).
    # 빈칸 · 부호(ALWAYS[95:])는 다른 판처럼 늘 담음(가는 본명조 큰 제목 판과 같은 규칙)
    home = re.search(r'<section id="home".*?</section>', page, re.S).group(0)
    plain = lambda s: html.unescape(re.sub(r"<[^>]+>", "", s))  # noqa: E731
    door = plain(re.search(r'<div class="door".*?<i class="gap"></i></div>', page, re.S).group(0))
    hs = plain("".join(re.findall(r'<(?:p|span) class="hs[^"]*"[^>]*>(.*?)</(?:p|span)>', home, re.S)))  # 11/1 h1 안의 큰 · 작은 제목은 span(시집 쪽 h1)
    ht = plain("".join(re.findall(r'<(?:p|span) class="ht[^"]*"[^>]*>(.*?)</(?:p|span)>', home, re.S)))
    sans = plain(home) + "".join(re.findall(r'data-type="([^"]*)"', home))
    out = {k: unicodedata.normalize("NFC", v + " " + ALWAYS[95:]) for k, v in (("door", door), ("hs", hs), ("home", sans))}
    out["serif"] = unicodedata.normalize("NFC", door + ht + hs + " ")  # 영어판 Newsreader 작은 판 — 문 글자 · 큰 제목 · 부제만(부호 · ASCII 통째는 빼서 가볍게, 없는 글자는 통째 판으로)
    return out


def rename_font(font):
    # OFL의 예약된 이름(Pretendard · 지난 나눔명조 · 11/1 일본어판 Source Han Serif의 'Source')을 줄인 판에서 쓰지 않게 이름표를 바꿈.
    # 저작권 줄(name 0 — 'with Reserved Font Name …' 고지)에는 바꿀 낱말이 없어 OFL 고지가 그대로 남음
    jp = any("SourceHanSerif" in r.toUnicode() for r in font["name"].names if r.nameID == 6)  # Source Han Serif JP — 일본어 이름(源ノ明朝)과 CFF 안 이름(FDArray)까지
    for r in font["name"].names:
        s = r.toUnicode()
        if r.nameID in (3, 6):
            s = s.replace("NanumMyeongjo", "NDWMyeongjo").replace("Pretendard", "NDWSans")
        else:
            s = (s.replace("NanumMyeongjoBold", "NDW Myeongjo Bold").replace("NanumMyeongjo", "NDW Myeongjo")
                 .replace("나눔명조", "NDW Myeongjo").replace("Pretendard", "NDW Sans"))
        if r.nameID not in (0, 13, 14):  # GFS Didot(표장 · 11/18 밤) — 예약 이름 고지가 든 저작권 줄은 그대로 두고 이름표만
            s = s.replace("GFS Didot", "NDW Didot").replace("GFSDidot", "NDWDidot")
        if jp:
            s = s.replace("SourceHanSerif", "NDWSerif").replace("Source Han Serif", "NDW Serif").replace("源ノ明朝", "NDW Serif")
        r.string = s
    if "CFF " in font:  # Pretendard(OTF)는 글꼴 안 CFF 표에도 이름이 있음
        cff = font["CFF "].cff
        jp = jp or any("PretendardJP" in n for n in cff.fontNames)  # 일본어판 Pretendard JP(CID 글꼴)도 FDArray 이름까지
        cff.fontNames = [n.replace("Pretendard", "NDWSans") for n in cff.fontNames]
        td = cff.topDictIndex[0]
        for k in ("FullName", "FamilyName"):
            if hasattr(td, k):
                setattr(td, k, getattr(td, k).replace("Pretendard", "NDW Sans"))
        if jp:  # 일본어판 글꼴(CID 글꼴)은 FDArray의 이름까지
            cff.fontNames = [n.replace("SourceHanSerif", "NDWSerif") for n in cff.fontNames]
            for k in ("FullName", "FamilyName"):
                if hasattr(td, k):
                    setattr(td, k, getattr(td, k).replace("Source Han Serif", "NDW Serif"))
            for fd in getattr(td, "FDArray", None) or []:
                if hasattr(fd, "FontName"):
                    fd.FontName = fd.FontName.replace("SourceHanSerif", "NDWSerif").replace("Pretendard", "NDWSans")


def subset_font(src, dst, text, rename):
    # 디스크 저장(11/4 점심 QA — 글꼴 25벌을 빌드마다 새로 줄여 17초 · 관리 화면 미리 보기의 넓은 글꼴 밖(일본어판 · 화살표 · 일본어 이름)은 미리 보기마다 다시 줄임):
    # 원본 글꼴(경로 · 크기 · 고친 때) + 글자 모음 + 이름 바꾸기 + 표시 문구가 같으면 .cache/subset의 지난 결과를 그대로(photo_pick · 벽 사진과 같은 꼴)
    st = Path(src).stat()
    key = hashlib.sha1("|".join([str(src), str(st.st_size), str(st.st_mtime_ns), "".join(sorted(set(text))), str(bool(rename)), NOTE, "subset-v1"]).encode()).hexdigest()[:20]
    hit = HERE / ".cache/subset" / f"{key}.woff2"
    if hit.exists():
        Path(dst).write_bytes(hit.read_bytes())
        return
    _subset_font(src, dst, text, rename)
    hit.parent.mkdir(parents=True, exist_ok=True)
    hit.write_bytes(Path(dst).read_bytes())


def _subset_font(src, dst, text, rename):
    opts = ftsubset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]      # 자간·대체 글자 같은 글꼴 기능은 모두 남김
    opts.name_IDs = ["*"]             # 저작권·라이선스 이름표(0·13·14)까지 남김
    opts.notdef_outline = True
    opts.desubroutinize = True        # woff2 압축이 더 잘 되게(Pretendard의 CFF)
    opts.drop_tables += ["FFTM", "feat", "morx"]  # 글꼴 편집기·맥 전용 표는 웹에 필요 없음
    f = ftsubset.load_font(str(src), opts)
    sub = ftsubset.Subsetter(opts)
    sub.populate(text=text)
    sub.subset(f)
    # 붙임 공백(U+00A0, keep()이 날짜 · 가운뎃점을 묶을 때 씀)을 보통 공백과 같은 글리프로 — 본명조는 붙임 공백이 보통 공백보다 넓어 묶은 자리만 벌어졌음(10/26)
    for t in f["cmap"].tables:
        if 0x20 in t.cmap and 0xA0 in t.cmap:
            t.cmap[0xA0] = t.cmap[0x20]
    if rename:
        rename_font(f)
    # 바꾼 판이라는 표시(GPL 2(a) — 은바탕), 다른 글꼴에도 같은 표시 — 원래 설명 뒤에 덧붙임
    old = f["name"].getName(10, 3, 1, 0x409)
    f["name"].setName((old.toUnicode() + " / " if old else "") + NOTE, 10, 3, 1, 0x409)
    ftsubset.save_font(f, str(dst), opts)


def vfont(path, size, axes):
    # 가변 글꼴(Newsreader)을 굵기 · 글자 크기 축을 정해 씀
    f = ImageFont.truetype(str(path), size)
    f.set_variation_by_axes(list(axes))
    return f


def og_chip(d, x, y, h, text, f):
    # 책 카드의 상태 낱말 — 사이트 책 카드(.bstate)와 같은 결: 테두리 알약 + 점 + 낱말. 알약 오른쪽 끝 x를 돌려줌
    tw = d.textlength(text, font=f)
    w = round(h * 0.55 + h * 0.32 + tw + h * 0.55)
    d.rounded_rectangle((x, y, x + w, y + h), radius=h // 2, outline="#111111", width=max(2, h // 26))
    r, cx, cy = h * 0.12, x + h * 0.55, y + h / 2
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill="#111111")
    d.text((cx + h * 0.32, cy), text, font=f, fill="#111111", anchor="lm")
    return x + w


def og_book(d, site, src, lang, words, room):
    # 출간일 책 카드(10/27 B — 시안 기준/브랜드 시안/공유카드시안_v1): 사이트 첫 화면과 같은 차례 — '이름 첫 시집' → 큰 제목(가는 본명조 ·
    # 영어판 Newsreader · 일본어판 Source Han Serif JP Light) → 굵은 부제 → '● 판매 중 · 교보문고 퍼플' → 주소. 칸(room)보다 긴 줄은 글자를 줄임
    bk, en, ja = site["book"], lang in ("en", "es", "fr"), lang == "ja"  # 스페인어판(11/10)도 Newsreader
    jf = ja or lang == "ru"  # 러시아어판(11/6) 명조는 Source Han Serif JP(키릴 글자 있음)
    sans = ({600: src["PretendardJP-SemiBold.otf"], 300: src["PretendardJP-Light.otf"]} if ja  # 일본어판(11/1)은 Pretendard JP
            else {600: src["Pretendard-SemiBold.otf"], 300: src["Pretendard-Light.otf"]})

    def fit(make, lines, size, low):
        while max(make(size).getlength(t) for t in lines) > room and size > low:
            size -= 2
        return make(size), size

    kick = words["kick"].format(name=site["name"])
    kf, _ = fit(lambda s: font(sans[600], s), [kick], 34, 22)
    d.text((100, 92), kick, font=kf, fill="#111111")
    big, small = bk["display"]["big"], ("" if ja else " ").join(bk["display"]["small"])  # 일본어는 토막 사이 빈칸 없이
    serif = (lambda w: src[f"SourceHanSerifJP-{w}.otf"]) if jf else (lambda w: src[f"BonMyeongjoKR-{w}.ttf"])
    tf, ts = fit((lambda s: vfont(src["NR"], s, (380, 72))) if en else (lambda s: font(serif("Light"), s)), big, 100, 60)
    lh, y = round(ts * 1.12), 150
    for t in big:
        d.text((94, y), t, font=tf, fill="#111111")
        y += lh
    sf, ss = fit((lambda s: vfont(src["NR"], s, (650, 36))) if en else (lambda s: font(serif("Bold"), s)), [small], 40, 28)
    y += 24
    d.text((100, y), small, font=sf, fill="#111111")
    y += ss + 32
    end = og_chip(d, 100, y, 64, words["on"], font(sans[600], 32))
    d.text((end + 18, y + 32), bk["store"], font=font(sans[300], 32), fill="#111111", anchor="lm")
    d.text((100, 566), site["base_url"].replace("https://", "") + (f"/{lang}" if lang in TR else ""), font=font(sans[300], 22), fill="#717171")


def make_og(site, cover, src, lang="ko", words=None):
    # 카톡·인스타에 링크를 붙였을 때 뜨는 미리보기 그림(1200×630) — 줄이기 전 원본 글꼴로 그림. 영어판은 og-en.jpg(Newsreader) · 일본어판은 og-ja.jpg(11/1 — Source Han Serif JP · Pretendard JP)
    # words(책 카드 낱말 — kick · on)가 있으면 출간일 책 카드 og-book.jpg · og-book-en.jpg · og-book-ja.jpg(10/27 B). 이름 카드는 늘 그대로 만듦(예전에 읽어 간 주소가 비지 않게)
    W, H = 1200, 630
    im = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(im)
    c = ImageOps.exif_transpose(Image.open(cover)).convert("RGB")
    ch = 500
    c = c.resize((round(c.width * ch / c.height), ch), Image.LANCZOS)
    x, y = W - c.width - 110, (H - ch) // 2
    if words:
        og_book(d, site, src, lang, words, x - 100 - 48)
        out = f"og-book-{lang}.jpg" if lang in TR else "og-book.jpg"
    elif lang == "ja":  # 일본어판 이름 카드(11/1) — 한국어 카드와 같은 짜임(굵은 명조 이름 · 보통 명조 한 줄 · 주소), 이름이 길어 칸에 맞게 줄이고 한 줄은 글자 사이에서 넘김
        room = x - 100 - 48
        size = 118
        while font(src["SourceHanSerifJP-Bold.otf"], size).getlength(site["name"]) > room and size > 60:
            size -= 2
        d.text((96, 196), site["name"], font=font(src["SourceHanSerifJP-Bold.otf"], size), fill="#111111")
        tf, yy = font(src["SourceHanSerifJP-Regular.otf"], 34), 196 + round(size * 1.2) + 44
        for line in _wrap_ja(d, site["tagline"], tf, room):
            d.text((100, yy), line, font=tf, fill="#555555")
            yy += 52
        d.text((100, 540), site["base_url"].replace("https://", "") + "/ja", font=font(src["PretendardJP-Light.otf"], 24), fill="#717171")
        out = "og-ja.jpg"
    elif lang == "ru":  # 러시아어판 이름 카드(11/6) — 영어 카드와 같은 짜임, 글꼴은 키릴 글자가 있는 Source Han Serif JP · Pretendard
        room = x - 100 - 48
        size = 108
        while font(src["SourceHanSerifJP-Bold.otf"], size).getlength(site["name"]) > room and size > 60:
            size -= 2
        d.text((96, 196), site["name"], font=font(src["SourceHanSerifJP-Bold.otf"], size), fill="#111111")
        tf, yy = font(src["SourceHanSerifJP-Regular.otf"], 34), 196 + round(size * 1.2) + 44
        for line in _wrap(d, site["tagline"], tf, room):
            d.text((100, yy), line, font=tf, fill="#555555")
            yy += 50
        d.text((100, 540), site["base_url"].replace("https://", "") + "/ru", font=font(src["Pretendard-Light.otf"], 24), fill="#717171")
        out = "og-ru.jpg"
    elif lang == "ko":
        d.text((96, 232), site["name"], font=font(src["BonMyeongjoKR-Bold.ttf"], 118), fill="#111111")
        d.text((100, 392), site["tagline"], font=font(src["BonMyeongjoKR-Regular.ttf"], 34), fill="#555555")  # 회색은 사이트 토큰과 같이(10/24 ⑨ --muted)
        d.text((100, 540), site["base_url"].replace("https://", ""), font=font(src["Pretendard-Light.otf"], 24), fill="#717171")  # --faint
        out = "og.jpg"
    else:
        room = x - 100 - 48
        size = 108
        while vfont(src["NR"], size, (650, 72)).getlength(site["name"]) > room and size > 60:
            size -= 2
        d.text((96, 196), site["name"], font=vfont(src["NR"], size, (650, 72)), fill="#111111")
        tf, yy = vfont(src["NR"], 34, (400, 34)), 196 + size + 44
        for line in _wrap(d, site["tagline"], tf, room):
            d.text((100, yy), line, font=tf, fill="#555555")
            yy += 48
        d.text((100, 540), site["base_url"].replace("https://", "") + f"/{lang}", font=font(src["Pretendard-Light.otf"], 24), fill="#717171")
        out = f"og-{lang}.jpg"  # 영어 · 스페인어(11/10) — 같은 Newsreader 카드
    d.rectangle((x - 1, y - 1, x + c.width, y + ch), outline="#e2e2e2")
    im.paste(c, (x, y))
    im.save(ASSETS / out, "JPEG", quality=86, optimize=True)


OG_PAGES = ("photo", "video", "guestbook")  # 쪽마다 공유 카드(11/4 동원 'A 지금 틀 그대로 (권장)' — 목업 공유카드시안_v2): 이 쪽들은 이름 카드 대신 제 그림 · 제 한 줄


def og_page_text(site, photos, lang, k):
    # 쪽마다 공유 카드의 (쪽 이름, 한 줄) — 사이트 원고 글 그대로(새 문구 없음): 인스타그램 계정 이름 · 채널 이름 — 소개 · 방명록 안내
    S, L = localize(site, lang), ui_lang(load("ui.json"), lang)
    if k == "photo":
        iu = link_url(site, (photos.get("account") or {}).get("link", "instagram"))
        return L["nav"][2], iu.rstrip("/").rsplit("/", 1)[-1]
    if k == "video":
        return L["nav"][3], f'{S["channel"]["name"]} — {S["channel"]["desc"]}'
    return L["nav"][5], L["gb_when"]


def make_og_pages(site, photos, src, keep):
    # 1200×630 · 이름 카드(make_og)와 같은 틀: 왼쪽 쪽 이름(굵은 명조) · 한 줄(보통 명조 · 회색) · 주소(쪽 주소까지), 오른쪽 그 쪽 그림(흑백 — 사진 넷 / 첫 편 스틸 / 엽서)
    W, H = 1200, 630
    covers = [psrc(p) for p in photos["items"][:4]]
    still = psrc(photos["items"][5]) if len(photos["items"]) > 5 else covers[0]  # 유튜브 카드 그림은 동원이 직접 찍은 인스타 사진(다른 영화의 보도 자료 스틸은 출처 줄을 붙일 자리가 없어 쓰지 않음)
    host = site["base_url"].replace("https://", "").rstrip("/")
    for lang in LANGS:
        L = ui_lang(load("ui.json"), lang)
        if lang in ("en", "es", "fr"):  # 스페인어 · 프랑스어판(11/10)도 Newsreader
            need = ("NR", "Pretendard-Light.otf"); tf_ = lambda z, b: vfont(src["NR"], z, (650 if b else 400, min(z, 72))); af = font(src["Pretendard-Light.otf"], 24) if "Pretendard-Light.otf" in src else None
        elif lang == "ru":  # 러시아어판(11/6)
            need = ("SourceHanSerifJP-Bold.otf", "SourceHanSerifJP-Regular.otf", "Pretendard-Light.otf"); tf_ = lambda z, b: font(src["SourceHanSerifJP-Bold.otf" if b else "SourceHanSerifJP-Regular.otf"], z); af = None
        elif lang == "ja":
            need = ("SourceHanSerifJP-Bold.otf", "SourceHanSerifJP-Regular.otf", "PretendardJP-Light.otf"); tf_ = lambda z, b: font(src["SourceHanSerifJP-Bold.otf" if b else "SourceHanSerifJP-Regular.otf"], z); af = None
        else:
            need = ("BonMyeongjoKR-Bold.ttf", "BonMyeongjoKR-Regular.ttf", "Pretendard-Light.otf"); tf_ = lambda z, b: font(src["BonMyeongjoKR-Bold.ttf" if b else "BonMyeongjoKR-Regular.ttf"], z); af = None
        for k in OG_PAGES:
            out = f"og-{k}-{lang}.jpg" if lang in TR else f"og-{k}.jpg"
            if not all(n in src for n in need):
                if out in keep:
                    (ASSETS / out).write_bytes(keep[out])
                continue
            addr_f = font(src["PretendardJP-Light.otf" if lang == "ja" else "Pretendard-Light.otf"], 24)
            title, line = og_page_text(site, photos, lang, k)
            im = Image.new("RGB", (W, H), "white")
            d = ImageDraw.Draw(im)
            if k == "photo":
                art = Image.new("RGB", (420, 500), "white")
                for n, cp in enumerate(covers):
                    ph = ImageOps.fit(ImageOps.exif_transpose(Image.open(cp)).convert("L").convert("RGB"), (206, 246), Image.LANCZOS)
                    art.paste(ph, ((n % 2) * 214, (n // 2) * 254))
            elif k == "video":
                art = ImageOps.fit(ImageOps.exif_transpose(Image.open(still)).convert("L").convert("RGB"), (480, 270), Image.LANCZOS)
            else:
                art = Image.new("RGB", (420, 500), "#f6f6f4")
                ad = ImageDraw.Draw(art)
                ad.rectangle((0, 0, 419, 499), outline="#d9d9d9", width=2)
                ad.text((32, 30), L["gb_to"], font=addr_f, fill="#717171")
                ad.text((32, 70), L["gb_h"], font=tf_(40, True), fill="#111111")
                for n in range(5):
                    ad.line((32, 140 + n * 64, 388, 140 + n * 64), fill="#d0d0d0", width=2)
            ax, ay = W - art.width - 110, (H - art.height) // 2
            room = ax - 100 - 48
            size = 110
            while tf_(size, True).getlength(title) > room and size > 56:
                size -= 2
            d.text((96, 196 if lang != "ko" else 232), title, font=tf_(size, True), fill="#111111")
            lf, yy = tf_(34, False), (196 if lang != "ko" else 232) + round(size * 1.25) + 30
            for ln in (_wrap_ja(d, line, lf, room) if lang == "ja" else _wrap(d, line, lf, room))[:3]:
                d.text((100, yy), ln, font=lf, fill="#555555")
                yy += 50
            d.text((100, 540), f'{host}{"/" + lang if lang in TR else ""}/{k}/', font=addr_f, fill="#717171")
            d.rectangle((ax - 1, ay - 1, ax + art.width, ay + art.height), outline="#e2e2e2")
            im.paste(art, (ax, ay))
            im.save(ASSETS / out, "JPEG", quality=86, optimize=True)


NO_HEAD = "、。，．・：；？！ー」』）〉》ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々…"  # 줄 머리에 오지 않는 글자(일본어 금칙 — JIS X 4051의 행두 금칙 가운데 흔한 것)


def _wrap_ja(d, text, f, maxw):
    # 일본어 한 줄(11/1 일본어판 공유 카드)은 빈칸이 없어 글자 사이에서 넘김 — 줄 머리 금칙 글자는 앞 줄 끝에 붙이고,
    # 줄 뒤쪽 절반 안에 '、' · '。'가 있으면 거기서 넘김('詩を書く会 / 社員'처럼 낱말 가운데서 갈리지 않게)
    lines, cur = [], ""
    for ch in text:
        if cur and ch not in NO_HEAD and d.textlength(cur + ch, font=f) > maxw:
            p = max(cur.rfind("、"), cur.rfind("。"))
            if p >= len(cur) // 2 and p < len(cur) - 1:
                lines.append(cur[:p + 1])
                cur = cur[p + 1:] + ch
            else:
                lines.append(cur)
                cur = ch
        else:
            cur += ch
    lines.append(cur)
    return lines


def _wrap(d, text, f, maxw):
    # 행이 넓이를 넘으면 낱말 사이에서 넘김(넘어간 부분은 그리는 쪽에서 한 글자 들여씀 — 사이트와 같음)
    lines, cur = [], ""
    for wd in text.split(" "):
        t = (cur + " " + wd).strip()
        if d.textlength(t, font=f) <= maxw or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = wd
    lines.append(cur)
    return lines


def make_takbon(site, poem, src):
    # '간직하기'로 저장되는 그림(9:16, 인스타 스토리) — 흰 바탕 위 곧은 가장자리의 검은 판에 또렷한 흰 글자로 「탁본」 전문,
    # 아래에 시집 이름과 사이트 주소(시안 v11 A + 10/24 결 정돈). 줄이기 전 원본 글꼴로 그림
    W, H, (x0, y0, x1, y1) = 1080, 1920, (64, 70, 1016, 1650)
    sw, sh = x1 - x0, y1 - y0
    im = Image.new("RGB", (W, H), (255, 255, 255))
    d = ImageDraw.Draw(im)
    d.rectangle((x0, y0, x1 - 1, y1 - 1), fill=(12, 12, 12))
    ink = (240, 240, 240)
    d.text((x0 + 84, y0 + 96), f"「{site['poem']['title']}」", font=font(src["BonMyeongjoKR-Bold.ttf"], 54), fill=ink)
    stanzas = [s.split("\n") for s in poem.strip().split("\n\n")]
    size = 34
    while True:  # 시 전체가 판 안에 들어가는 크기
        f, lh = font(src["BonMyeongjoKR-Regular.ttf"], size), round(size * 1.72)
        rows = sum(len(_wrap(d, ln, f, sw - 168 - size)) for st in stanzas for ln in st) + len(stanzas) - 1
        if 206 + rows * lh <= sh - 80 or size <= 24:
            break
        size -= 1
    y = y0 + 206
    for si, st in enumerate(stanzas):
        y += lh if si else 0
        for ln in st:
            for k, part in enumerate(_wrap(d, ln, f, sw - 168 - size)):
                d.text((x0 + 84 + (size if k else 0), y), part, font=f, fill=ink)
                y += lh
    d.text((70, 1712), f"{site['name']} 시집 『{site['book']['title']}』", font=font(src["Pretendard-Light.otf"], 27), fill=(98, 98, 98))
    d.text((70, 1762), site["base_url"].replace("https://", ""), font=font(src["Pretendard-SemiBold.otf"], 28), fill=(17, 17, 17))
    im.save(ASSETS / "img" / "takbon.jpg", "JPEG", quality=90, optimize=True)


ICON_V = 3  # 아이콘 주소 끝 ?v= — 아이콘 모양을 바꾸면 하나 올림(브라우저가 옛 탭 아이콘을 오래 기억해서, 10/26 동그라미 · 10/28 바탕 뺌)


def make_icons():
    # 바탕 없는 먹 동그라미(10/28 동원 "바탕없는 먹 동그라미는 어때?" → "C 바탕 없는 동그라미" — 전엔 흰 네모 위 먹 동그라미, 10/26 동원 "검정색 동그라미로 하자").
    # 지름 40/64 그대로 흰 네모만 뺌 — 회색 탭 막대(안 고른 탭)에서 상자 없이 점 하나. 어두운 탭 막대에서는 사이트 어둡게의 먹(#ecebe6)으로 —
    # SVG 안 prefers-color-scheme은 크롬 · 엣지 · 파이어폭스가 따르고 사파리는 무시(먹 그대로 · WebKit 버그 309949). 시안 `기준/브랜드 시안/탭아이콘시안_v2_지금·A·C.png`
    (DOCS / "favicon.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><style>circle{fill:#111}'
        '@media (prefers-color-scheme:dark){circle{fill:#ecebe6}}</style>'
        '<circle cx="32" cy="32" r="20"/></svg>\n', encoding="utf-8")
    for size, name, paper in ((32, "favicon-32.png", False), (180, "apple-touch-icon.png", True), (192, "icon-192.png", True), (512, "icon-512.png", True)):  # 192 · 512: 웹 앱 매니페스트(11/3) — 먹 동그라미가 가운데 62.5%라 안드로이드 둥근 · 네모 가림(maskable 안전 지대 80%) 안에 듦
        # 32px는 투명 바탕(SVG를 못 쓰는 곳) · 홈 화면 그림은 흰 바탕 그대로(투명하면 iOS가 검게 채움)
        big = size * 8  # 8배로 그려 줄임 — 작은 크기에서도 가장자리가 매끈하게
        im = Image.new("RGBA", (big, big), (255, 255, 255, 255 if paper else 0))
        m = big * 12 / 64
        ImageDraw.Draw(im).ellipse((m, m, big - m, big - m), fill=(17, 17, 17, 255))
        im = im.resize((size, size), Image.LANCZOS)
        (im.convert("RGB") if paper else im).save(DOCS / name)
    # 바탕 투명 아이콘 둘 더(11/3 동원 "네이버 검색하면 … 왜 아이콘 검은색 원만 들어간 게 아니라 흰색 네모도 들어가있어?" → '투명 아이콘 더하기 (권장)'):
    # 검색 로봇이 먼저 찾는 /favicon.ico(16 · 32 · 48)가 없어(404) 흰 바탕 홈 화면 그림을 가져간 것으로 봄[추정] — 같은 먹 동그라미 · 바탕 투명. 홈 화면 그림(흰 바탕)은 그대로
    big = 512 * 4
    im = Image.new("RGBA", (big, big), (255, 255, 255, 0))
    m = big * 12 / 64
    ImageDraw.Draw(im).ellipse((m, m, big - m, big - m), fill=(17, 17, 17, 255))
    im.resize((192, 192), Image.LANCZOS).save(DOCS / "favicon-192.png")
    im.resize((48, 48), Image.LANCZOS).save(DOCS / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])


def page_soon(site, k):
    # 12/17 동원 '페이지도 준비중이라는 페이지로' — site.json soon.video · music · rococo(true면 그 페이지와 메뉴 판이 안내만)
    return bool((site.get("soon") or {}).get(k))


def render(site, poem, videos, photos, lang="ko"):
    # 같은 틀로 한국어판(docs/) · 영어판(docs/en/) · 일본어판(docs/ja/ — 11/1)을 찍음 — 화면 낱말은 content/ui.json, 내용의 옮긴 말은 원고마다 'en' · 'ja' 칸
    ui = load("ui.json")
    L = ui_lang(ui, lang)

    def t(key, **kw):
        return e(L[key]).format(**kw)
    S, PH = localize(site, lang), localize(photos, lang)
    tb = tables(site)
    # 사이트 안 찾기(10/26 검색 A)의 찾을 거리 — 칸을 그리면서 갈래마다 [갈래 이름, 글, 자리, 갈 곳]을 모아 쪽 안 JSON(#sidx)으로. 갈래 차례가 결과의 차례
    ix = {k: [] for k in ("sec", "book", "toc", "poem", "me", "news", "photo", "video", "music", "contact")}  # 찾은 것이 같은 자리에서 맞으면 이 차례(칸 이름이 먼저)
    tg = dict(zip(("toc", "poem", "book", "me", "news", "photo", "video", "contact", "sec", "music"), L["search_tags"].split("|")))  # ui.json search_tags 차례대로
    plain = lambda s: re.sub(r"\*", "", s)  # noqa: E731 — 영어 원고의 *기울임* 표시는 찾기 글에서 뺌
    # 영상(videos.json — 다음 편 · 올린 편): 5절 규칙, 올린 편은 날짜로 최근 것부터(설계서 ④)
    V = {"upcoming": row_lang(videos.get("upcoming") or {}, lang),
         "items": sorted((row_lang(x, lang) for x in videos.get("items", [])), key=lambda x: x.get("date", ""), reverse=True)}
    en = lang == "en"
    es = lang == "es"  # 스페인어판(11/10) — 짜임 · 기울임은 영어판(lat), 날짜 · 시 제목 «»만 스페인어
    fr = lang == "fr"  # 프랑스어판(11/10) — 스페인어판과 같은 갈래, 날짜 · 부호만 프랑스어
    lat = en or es or fr
    # 옮긴 판(영어 · 일본어 — 11/1): 짜임은 영어판을 따름(원문 곁 한국어 · 「탁본」 대역 · 차례 접기 · 한국어 글은 lang="ko"). en은 영어 표기(기울임 · 서수 · 영어 날짜)에만
    tr_ = lang in TR
    ja, ru = lang == "ja", lang == "ru"  # 일본어 · 러시아어판(러시아어 11/6 — 짜임은 영어판을 따르고 날짜 · 제목 부호만 러시아 관행)
    RQ = ("«", "»")
    P = "~P~"  # assets 자리 — 쪽 깊이에 따라 page()가 채움(한국어 소개 "" · 그 밖 쪽 "../" · 옮긴 판은 한 칸 더 위)
    base = S["base_url"].rstrip("/")
    here = f"{base}/{lang}/" if tr_ else f"{base}/"
    book = S["book"]
    SPLIT.clear()  # tt()가 쓰는 시집 제목 두 토막 — 한 · 영 · 일 모두(옮긴 판 라벨에도 한국어 원제가 나옴)
    NOSP.clear()
    for bk in (site["book"], *(site.get(x, {}).get("book", {}) for x in ("en", "ru", "es", "fr"))):  # 스페인어 · 프랑스어판(11/10)
        d = bk.get("display", {})
        if d.get("big") and d.get("small"):
            a, z = " ".join(d["big"]), " ".join(d["small"])
            SPLIT[e(f"{a} {z}")] = (e(a), e(z))
    jd = site.get("ja", {}).get("book", {}).get("display", {})  # 일본어(11/1): 토막을 빈칸 없이 이어 제목과 같은 글 — '扉をあけて出ると、' | '生きているものたちで満ちている'
    if jd.get("big") and jd.get("small"):
        a, z = "".join(jd["big"]), "".join(jd["small"])
        SPLIT[e(a + z)] = (e(a), e(z))
        NOSP.add(e(a + z))
    ch = site.get("channel", {})
    NAMES[:] = [e(n) for n in (ch.get("name"), *(ch.get(x, {}).get("name") for x in TR)) if n]
    NOWRAP[:] = [e(S["name"])] if lang == "ja" and " " not in S["name"] and S["name"] != site["name"] else []
    title = S.get("tab_title") or f'{S["name"]} — {S["tagline"]}'  # 영어 탭 제목만 짧게(10/27 밤 '이대로 넣어' — en.tab_title, 소개 칸 한 줄은 tagline 그대로)
    # 링크 미리보기(og): 출간일 책 카드 기간에는 책 그림 · 책 제목(10/27 B — book_card), 그 밖엔 이름 카드 · 이름 제목. 탭 제목(<title>)은 늘 이름
    card = book_card(site)
    gc = goatcounter(site)  # 방문 셈(10/27) — GoatCounter가 알려 준 꼴 그대로(쪽 맨 끝, async)[출처 goatcounter.com/help/start]
    # 교보 링크 누름(10/27 동원 수락 — 관리 화면 숫자판 M2 '책장에 꽂기', 정의서 v2 W2): 네 자리 × 한 · 영에 이름을 붙여 셈 — 방문 셈을 켰을 때만.
    # 이름 '책장에 꽂기-첫화면 · -소장처 · -책카드 · -찾기', 영어판은 끝에 -en(관리 화면이 이 이름으로 읽음). 값을 붙이면 count.js가 누름을 셈[출처 goatcounter.com/help/events]
    ga = ga4(site)  # 방문 통계 GA4(11/1) — 동의한 방문만 셈 · 동의 창은 consent_html · consent.js
    # 교보 링크 누름 — GA4는 같은 이름을 data-ga-click으로(consent.js가 동의한 방문에서만 kyobo_click 이벤트 · 값 spot)
    # 일본어판(11/1 칸 정의서 1절)은 끝에 -ja — 12가지에서 18가지
    gcc = lambda where: ((f' data-goatcounter-click="{e("책장에 꽂기-" + where + (f"-{lang}" if tr_ else ""))}"' if gc else "")  # noqa: E731
                         + (f' data-ga-click="{e("책장에 꽂기-" + where + (f"-{lang}" if tr_ else ""))}"' if ga else ""))
    dtxt = lambda s: (lambda d: f"{MONTHS[d.month - 1]}{NB}{d.day}, {d.year}" if en else esday(d) if es else frday(d) if fr else rday(d) if ru else jday(d))(date.fromisoformat(s)) if tr_ else s.replace("-", ".")  # noqa: E731  소식 · 방명록 날짜 — 한국어 2026.11.01 · 영어 November 1, 2026(같은 쪽 다른 영어 날짜와 같은 꼴, 10/27 점검) · 일본어 2026年11月1日
    gc_tag = f'<script data-goatcounter="https://{gc}.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>\n' if gc else ""
    og_img = (f"og-book-{lang}.jpg" if tr_ else "og-book.jpg") if card else (f"og-{lang}.jpg" if tr_ else "og.jpg")
    og_title = L["og_book_title"].format(title=book["title"], name=S["name"]) if card else title
    # 첫 화면 og 설명(전엔 책 카드 기간 og_book_desc)은 11/21부터 첫 화면 문장 tk_about — 아래 쪽 만들기에서
    # 검색 미리 보기(11/5 동원 백 오피스 'A Yoast 꼴 (권장)'): content/seo.json 쪽마다 제목 · 설명 — 채운 칸만 <title> · meta description · og에, 빈 칸은 지금 값 그대로
    # 한국어는 item.title · desc, 옮긴 판은 item[lang]. 책 카드 기간(card)의 첫 화면 · 시집 og는 책 카드가 먼저
    seo = {x["path"]: (x if not tr_ else x.get(lang, {})) for x in (load("seo.json").get("items", []) if (CONTENT / "seo.json").exists() else []) if x.get("path")}
    links = [l for l in S["links"] if l["url"]]
    # 구조화 데이터(10/27 점검 남은 것 가5): 사람 + 사이트 이름(검색 결과 윗줄) + 책. 값 · ISBN은 넣지 않음(10/24 동원 "값과 ISBN은 지금은 넣지 말자")
    me, kb = f"{base}/#me", site["book"]
    ld = {"@context": "https://schema.org", "@graph": [
        {"@type": "Person", "@id": me, "name": S["name"], "alternateName": site["name"] if tr_ else site["en"]["name"],
         "url": here, "description": S["tagline"], "sameAs": [l["url"] for l in links]},
        {"@type": "WebSite", "name": S["name"], "url": base + "/", "inLanguage": lang, "publisher": {"@id": me}},
        {"@type": "Book", "name": kb["title"], "alternateName": [book["title"], site["en"]["book"]["title"]] if lang == "ja" and book["title"] != kb["title"] else site["en"]["book"]["title"], "author": {"@id": me}, "inLanguage": "ko",
         "datePublished": kb["published"], "numberOfPages": int(re.search(r"(\d+)쪽", kb["spec"]).group(1)),
         "publisher": {"@type": "Organization", "name": kb["spec"].split(" · ")[-1]}, "url": kb["buy_url"], "image": f"{base}/assets/img/cover.jpg"}]}
    poem_t = e(S["poem"]["title"])
    # 로코코(11/15 동원 'D 큰 한 줄 · 좌우 번갈아' — 원고 content/rococo.json · 기획 기준/로코코 소개 페이지 기획_v1.md): 판 말이 비면 영어 → 한국어
    RC = load("rococo.json") if (CONTENT / "rococo.json").exists() else {}
    # 음악(11/17 동원 "GNB에 음악 페이지도 하나 넣자 나 수노를 통해서 음악도 만들어볼 거야" → 목업 기준/브랜드 시안/음악페이지시안_v1 'A 목록 + 재생 줄' · 칸 정의 같은 폴더)
    MU = load("music.json") if (CONTENT / "music.json").exists() else {}
    mu_t = lambda k: e((MU.get(k) or {}).get(lang) or (MU.get(k) or {}).get("en") or (MU.get(k) or {}).get("ko", ""))  # noqa: E731
    mu_items = music_items(MU)
    # 곡 제목으로도 찾기 — 자리 id는 오래된 곡부터 mu1 · mu2 …(새 곡이 위에 쌓여도 주소가 그대로)
    ix["music"] += [(tg["music"], (x.get(lang) or {}).get("title") or x["title"], html.unescape(t("mu_from", poem=x["from_poem"])) if x.get("from_poem") else html.unescape(mu_t("kicker")),
                     f"#mu{len(mu_items) - i}") for i, x in enumerate(mu_items)]
    mu_cover = next((f"{P}assets/img/music/{c_}" for c_ in [a_.get("cover") for a_ in sorted(MU.get("albums", []), key=lambda a_: a_.get("date", ""), reverse=True)] + [x.get("cover") for x in mu_items] if c_), None)
    rc_t = lambda k: e((RC.get(k) or {}).get(lang) or (RC.get(k) or {}).get("en") or (RC.get(k) or {}).get("ko", ""))  # noqa: E731
    # 시를 복사하면 따라붙는 출처 한 줄(11/6 동원 'A 출처 따라붙음' — 시안 시복사출처시안_v1 · 연락 FAQ의 '출처를 함께'를 복사 순간에): 그 판의 부호 꼴로 · main.js가 세 줄 이상일 때만 붙임
    _pt, _bt = S["poem"]["title"], book["title"]
    cite = ("— " + (f'{S["name"]}, “{_pt},” {_bt}' if en else f'{S["name"]}, «{_pt}», {_bt}' if es else f'{S["name"]}, «{NNB}{_pt}{NNB}», {_bt}' if fr else f'{S["name"]}, «{_pt}», «{_bt}»' if ru
                    else f'{S["name"]}「{_pt}」『{_bt}』' if lang == "ja" else f'{S["name"]}, 「{_pt}」, 『{_bt}』'))
    read_n = max(1, round(len(re.sub(r"\s", "", poem)) / 300))  # 읽는 시간(11/4 동원 'A 시 머리') — 한국어 시 글자 수 ÷ 분당 300자(시는 천천히 · 어림)
    title_br = "<br>".join(e(x) for x in book["title_lines"])
    book_title = f"<i>{title_br}</i>" if lat else f"«{title_br}»" if ru else f"『{title_br}』"  # 영어판 책 제목은 기울임, 아래에 한국어 원제(표지 · 교보는 한국어)
    # 첫 화면(10/25 A 시집을 전시하다 — 무채색): 동원이 보낸 웹 전시 그림의 원리만(물건 하나 · 아주 큰 제목 · 박물관 라벨), 색은 흰 바탕 · 먹 그대로.
    # 이름 · '첫 시집 · 웹 전시' → 아주 큰 제목 → 떠 있는 3D 책(옆으로 밀어 돌림) → 라벨: 작품 · 지은이(한 문장) · 사양 · 소장처 '당신의 책장 — 책장에 꽂기 ↗'.
    # 화살표 규칙: 밖으로 나가는 링크는 ↗, 사이트 안에서 내려가는 링크는 ↓
    disp = book["display"]
    ht, hs = ("<br>".join(e(x) for x in disp[k]) for k in ("big", "small"))
    work = (f'Poetry collection, {tt(e(book["title"]), False)} <small lang="ko">{tt(e(site["book"]["title"]), True)}</small>' if en
            else f'Recueil {tt(e(book["title"]), False)} <small lang="ko">{tt(e(site["book"]["title"]), True)}</small>' if fr  # 프랑스어판(11/10)
            else f'Poemario {tt(e(book["title"]), False)} <small lang="ko">{tt(e(site["book"]["title"]), True)}</small>' if es  # 스페인어판(11/10) — 책 제목 기울임
            else f'Сборник стихов {tt(e(book["title"]), False, q=RQ)} <small lang="ko">{tt(e(site["book"]["title"]), True)}</small>' if ru  # 러시아어판(11/6)
            else f'詩集{tt(e(book["title"]), True)} <small lang="ko">{tt(e(site["book"]["title"]), True)}</small>' if tr_  # 일본어판(11/1): '詩集『…』' + 한국어 원제(영어판과 같은 자리)
            else f'시집 {tt(e(book["title"]), True)}')
    # 글자 팔레트(10/28 동원 'B 첫 화면 바로 아래' — 10/26 동원 제안 '색의 팔레트가 아닌 글자의 팔레트'): 시집 본문에 쓴 글자를 많이 쓴 글자부터 한 번씩(content/palette.json).
    # 먹색은 쓴 횟수의 로그를 열 단으로(g0 한 번 → g9 가장 많이) — 같은 단은 한 span이라 칸 612개를 요소로 만들지 않음. 사진은 10/28 동원 "일단 팔레트 아래에 내 사진은 빼자"로 뺌(글자 견본만)
    pl = load("palette.json")
    pg = pl["glyphs"]
    ptotal = num_txt(pl["total"], lang)
    medium = keep(L["ex_medium_v"].format(n=len(pg), total=ptotal))  # 12/9 동원 "이것도 없애줘" — 팔레트 칸을 빼서 '팔레트 보기 ↓' 길도 뺌 · 재료(10/28 — 미술관 라벨의 재료 칸, 팔레트로 가는 길) — 첫 화면 라벨 · 책 카드 라벨이 같이 씀
    exl = (f'<dl><div><dt>{t("ex_object")}</dt><dd>{work}</dd></div>'
           f'<div><dt>{t("ex_author")}</dt><dd>{e(S["name"])}</dd></div>'  # 지은이는 이름만(10/25 동원)
           f'<div><dt>{t("ex_spec")}</dt><dd>{keep(book["spec"])}</dd></div>\x00MONTH\x00'  # 이달의 한 줄(10/28 동원 'A 라벨에 한 줄') — 차례를 그린 뒤 채움
           f'<div><dt>{t("ex_medium")}</dt><dd>{medium}</dd></div>'
           f'<div><dt>{t("ex_collection")}</dt><dd>{t("ex_shelf")}</dd></div></dl>')  # 소장처는 '당신의 책장' 글만(10/29 고침 2 — 사는 길이 첫 화면 두 길로 올라가 한 화면에 두 번 나오지 않게). 첫 화면 라벨은 컴퓨터 · 태블릿에서만 보임

    # 연표(years.json) — 줄의 note 칸이 각주(10/25 40곳 2차 ④ A, Andrew Trousdale식 경의의 각주): 줄 끝 위첨자 번호 + 연표 바로 아래 각주 목록
    # 줄 글은 rich()로(11/2 동원 '여기에 첫 시집 내 책 제목 들어가면 좋지' · '첫은 빼자' — 『시집 제목』은 표지 줄 나눔 자리에서만 갈리고, 영어판 *제목*은 기울임)
    notes, lis = [], []
    # 연표 · 소식 줄 링크(11/19 어드민 칸 보강 years.url · news.url — 칸 정의 v1 3 · 7절 2): '#id'는 칸 자리(쪽 주소는 아래 go()가 바꿈) · 'buy'는 교보 · https는 새 창
    def row_link(v, inner):
        v = str(v or "").strip()
        if not v:
            return inner
        if v == "buy":
            return f'<a href="{e(book["buy_url"])}" target="_blank" rel="noopener">{inner}</a>'
        if v.startswith("#"):
            return f'<a href="{e(v)}">{inner}</a>'
        if re.match(r"https?://", v):
            ext = not v.startswith("https://namdongwon.com")
            return f'<a href="{e(v)}"' + (' target="_blank" rel="noopener"' if ext else "") + f">{inner}</a>"
        return inner
    for r in row_lang(tb["years"]["items"], lang):
        if not r["text"]:
            continue
        if r["note"]:
            notes.append(r["note"])
        lis.append(f'<li id="y{len(lis) + 1}"><b>{e(r["year"])}</b><span>{row_link(r.get("url"), rich(r["text"]))}' + (f'<sup class="fr">{len(notes)}</sup>' if r["note"] else '') + '</span></li>')
        ix["me"].append((tg["me"], f'{r["year"]} {plain(r["text"])}', L["search_timeline"], f"#y{len(lis)}"))
    years = "".join(lis)
    fnb = ('<ol class="fn">' + "".join(f'<li><b>{i}</b><span>{note_html(x, lang)}</span></li>' for i, x in enumerate(notes, 1)) + '</ol>') if notes else '<ol class="fn" hidden></ol>'  # 각주가 없을 때도 빈 자리(숨김)는 둠 — 관리 화면 미리 보기가 '.years, .fn' 자리를 찾음(11/3 동원 '이거 없애자'로 각주 글을 비움)
    # 소개 칸의 지금(10/25 ⑥ A — William Jansson 'Now'식): 연표 아래 읽는 책 · 편집 중인 편 · 쓰는 시 + 고친 날(손으로 적는 날). 빈 줄은 안 보임
    nw = {**tb["now"], "items": row_lang(tb["now"]["items"], lang)}  # 말 규칙은 줄마다(고친 날 · 세 줄을 담은 겉은 그대로)
    now_rows = "".join(f'<div><dt>{e(x["label"])}</dt><dd>{rich(x["text"]) if lat else note_html(x["text"], lang)}</dd></div>' for x in nw.get("items", []) if x.get("text"))  # 한국어도 〈 〉 안 띄어쓰기를 붙임(10/27 가2 — 320에서 '〈릴리 슈슈의 모든 / 것〉')
    nd = date.fromisoformat(nw["updated"]) if nw.get("updated") else None
    nday = (f"{MONTHS[nd.month - 1]}{NB}{nd.day}, {nd.year}" if en else esday(nd) if es else frday(nd) if fr else rday(nd) if ru else jday(nd) if tr_ else f"{nd.year}년{NB}{nd.month}월{NB}{nd.day}일") if nd else ""
    # '지금' 꼬리표 옆 절기 한 낱말(10/25 40곳 2차 ⑤ A) — 고친 날이 든 절기, 줄이 갈리지 않게 붙임
    sn = season_of(nd) if nd else None
    nlab = t("now_label") + (f'<i>{t("now_season", name=e(sn[1] if en else sn[2] if tr_ else sn[0])).replace(" ", NB)}</i>' if sn and not ru and not es and not fr else "")  # 러시아어 · 스페인어판(11/10)은 절기 이름 없이(11/6 — 절기 표에 러시아어 칸이 없음)
    nowb = (f'<div class="now"><p class="nk"><span class="nl">{nlab}</span><span>{t("now_updated", date=nday)}</span></p><dl>{now_rows}</dl></div>' if now_rows else "")

    ko_attr = ' lang="ko"' if tr_ else ""  # 옮긴 판 안의 한국어(시 원문 · 탁본 한 장 · 채널 이름)는 한국어로 읽히게
    # 「탁본」: 연은 문단, 행은 한 줄씩 — 화면이 좁아 행이 넘어가면 넘어간 부분만 한 글자 들여씀(style.css).
    # 영어판(10/24 ③)은 행마다 원문(.ln)과 번역(.le)을 한 쌍으로 — 휴대폰은 위아래, 컴퓨터는 두 단(style.css)
    ko_st = stanzas_of(poem)
    ko_html = "".join("<p>" + "".join(f'<span class="ln">{e(x)}</span>' for x in st) + "</p>" for st in ko_st)  # 탁본 한 장에도 씀(id 없이)
    # 시 칸의 행마다 id(l1, l2 …) — 찾기 결과가 그 행으로 감
    # 일본어판(11/1)도 대역(content/poem_ja.txt — site.json ja.poem.file) · 번역 파일이 아직 없으면 한국어판처럼 원문만(출처 줄의 '번역' 줄도 뺌 — 빈 칸 알림은 ja_gaps)
    pfile = S["poem"]["file"] if not tr_ or S["poem"]["file"] != site["poem"]["file"] else f"poem_{lang}.txt"
    pair = en or (tr_ and (CONTENT / pfile).exists())
    tr = stanzas_of((fr_type if fr else str)((CONTENT / pfile).read_text(encoding="utf-8"))) if pair else ko_st  # 프랑스어 시도 조판(11/10)
    if [len(x) for x in tr] != [len(x) for x in ko_st]:
        raise SystemExit(f"번역의 연 · 행 수가 원문과 다름: 원문 {[len(x) for x in ko_st]} · 번역 {[len(x) for x in tr]}")
    # 시집 페이지 공유 미리보기 설명(og:description)은 「탁본」 가운데 물음 세 행(11/19 UX 7차 ① 동원 버튼 "공유 미리보기 A" — 뉴요커 시 페이지가
    # 시 행을 슬래시로 이어 설명에 씀 · 시안 UX일곱째시안_v1/1_공유미리보기). 13 ~ 15째 행 = 살아 있는 척할까 / 죽어 있는 척할까 / 손에 묻은 인주를 털어낸다
    # (연 · 행 수가 원문과 같음을 바로 위에서 확인하므로 판마다 같은 자리) · 제목 부호는 시 제목(h2)과 같은 판별 관행 · 검색 설명 meta는 그대로
    pt = S["poem"]["title"]
    og_poem = ""  # 12/14 동원 "권장" — 시 줄을 공유 설명에 싣지 않음(12/13 "탁본은 이제 읽을 수 없으니까") · 시집 페이지 공유 설명은 검색 설명과 같게
    stz, ln_no = [], 0
    # 번역판 각주(11/19 UX 7차 동원 버튼 '시 낱말 곁주' · 'B 시 끝 각주' — Tufte CSS · 시집 역주 관행): content/poem_notes.json의 줄(line = 몇째 행)마다
    # 그 판 번역 행 끝에 작은 숫자(누르면 시 아래 풀이로) · 풀이는 시 바로 아래 한 줄씩(되돌아가는 ↩). 그 판 풀이가 없으면 아무것도 안 붙음(한국어 · 일본어판)
    pn_rows = [r for r in (load("poem_notes.json").get("items", []) if (CONTENT / "poem_notes.json").exists() else []) if pair and r.get(lang)]
    pn_at = {r["line"]: i + 1 for i, r in enumerate(pn_rows)}
    pnote = lambda n: f'<sup class="fnr"><a href="#pn{n}" id="pnr{n}" aria-label="{t("pnote")} {n}">{n}</a></sup>'  # noqa: E731
    pn_txt = lambda x: re.sub(r"&lt;ko&gt;(.*?)&lt;/ko&gt;", r'<span lang="ko">\1</span>', e(x))  # noqa: E731
    pnotes = ('<ol class="pnotes">' + "".join(f'<li id="pn{i + 1}">{pn_txt(r[lang])} <a href="#pnr{i + 1}" aria-label="{t("pnote_back")}">↩</a></li>' for i, r in enumerate(pn_rows)) + "</ol>") if pn_rows else ""
    # 하7(11/7 동원 'B 말마디 (권장)' — 시안 일본어시줄바꿈_v1): 일본어 번역 행은 말마디(文節)에서만 꺾임 — 끊을 자리에 <wbr> + keep-all(.le.ph).
    # 브라우저의 word-break:auto-phrase는 크롬 155 시험에서 먹지 않아 손으로 표시 · 행 글이 바뀌어 표에 없으면 예전처럼 글자 사이에서 꺾임(넘치지 않음)
    def le(b, n=0):
        ph = JA_PHRASE.get(b) if lang == "ja" else None
        fn = pnote(pn_at[n]) if n in pn_at else ""
        return f'<span class="le ph">{"<wbr>".join(e(x) for x in ph.split("|"))}{fn}</span>' if ph and ph.replace("|", "") == b else f'<span class="le">{e(b)}{fn}</span>'
    for st, tl in zip(ko_st, tr):
        spans = []
        for a, b in zip(st, tl):
            ln_no += 1
            if pair:
                spans.append(f'<span class="pair" id="l{ln_no}"><span class="ln" lang="ko">{e(a)}</span><br>{le(b, ln_no)}</span>')  # 11/18 원문 · 번역 사이 <br>도 읽기 모드용
                pass  # 12/13 동원 "탁본은 이제 읽을 수 없으니까" — 시 줄은 찾기에 넣지 않음  # 어디 칸에 쪽수(10/27 출처 한 줄 — 레퍼런스 제안 ⑥)
            else:
                spans.append(f'<span class="ln" id="l{ln_no}"{ko_attr}>{e(a)}</span>')
        stz.append("<p>" + "<br>".join(spans) + "</p>")  # 11/18 행 사이 <br>(화면에선 .poem>p>br 숨김) — 읽기 모드(사파리 읽기 도우미 · 파이어폭스 리더)는 우리 CSS를 빼서 행이 '있다숨 쉬는'처럼 붙었음(Readability 실측)
    poem_html = "".join(stz)

    # 첫 방문의 문 — 시집 제목 첫 줄이 두 문짝에 걸쳐 적힘(움직임은 main.js)
    door_t = e(book.get("door", book["title_lines"][0]))
    door = (f'<div class="door" aria-hidden="true"><div class="p l"><div class="t">{door_t}</div></div>'
            f'<div class="p r"><div class="t">{door_t}</div></div><i class="gap"></i></div>')
    # 탁본 한 장 — 「탁본」을 길게 누르면 열리는 검은 먹 종이(움직임·간직하기는 main.js). 자바스크립트가 없으면 숨은 채로.
    # 영어판도 시는 한국어 원문 그대로(10/24 ③)
    sheet_title = tt(e(book["title"]), not lat, q=RQ if ru else None)  # 출처의 시집 제목도 표지 줄 나눔 자리에서만 나뉘게(10/25 다듬기 가9 — '있다』'만 넘어가던 것)
    # 끝 화면(10/27 동원 "A 같은 먹 종이" · "① 나머지 쉰아홉 편" — 레퍼런스 제안 ①): 다 찍히면 판권면과 같은 인사 · 종이책으로 가는 다리 한 문장,
    # '간직하기'를 마치면 그 자리가 교보 단추로(main.js) — 나가는 길은 사기 · 닫기 둘. 화면 읽기는 종이의 설명(aria-describedby)으로 두 줄을 읽음
    sheet = ""  # 12/14 탁본 한 장(시 전문이 든 숨은 종이)을 싣지 않음 — 열 길이 없었는데 페이지 코드에 전문이 남아 있었음
    # 기록 — 본 영화·전시를 칸으로(그림은 main.js가 캔버스 하나에 그림, 숫자는 글자로 남김)
    # 숫자는 기록 칸과 같은 네모 점으로 찍고(dot-n), 글자 숫자(.n)는 화면 읽기 프로그램용으로 남김 — 자바스크립트가 없으면 글자 숫자가 보임
    # 올해 본 것(10/29 동원 'B 올해만 먹' — 새 눈 비평 고침 3): 칸 그림은 다 찬 뒤 옅어지고 끝의 year_n칸만 먹으로 남음 + 설명 줄 끝 '· 올해 24편'.
    # 원고의 year가 빌드한 해와 같을 때만 — 해가 바뀌고 새로 적기 전에는 저절로 모두 옅게(틀린 '올해'가 보이지 않게)
    yr = build_day().year
    this = lambda r: r.get("year_n") if r.get("year") == yr and r.get("year_n") else 0  # noqa: E731
    rec = "".join(f'<canvas class="dot-n" data-to="{r["n"]}" aria-hidden="true"></canvas>'
                  f'<p class="rl"><b class="n">{num_txt(r["n"], lang)}</b><span>{keep(L["rec"].format(unit=r["unit"], note=r["note"]) + (L["rec_year"].format(n=this(r), unit=r["unit"]) if this(r) else ""))}</span></p>'
                  f'<canvas class="grid" data-n="{r["n"]}"' + (f' data-y="{this(r)}"' if this(r) else "") + ' aria-hidden="true"></canvas>' for r in S["records"])

    # (소개 첫 화면 문장 · 문장 사이 그림 hb는 11/1 밤 뺌 — TOKA식 첫 화면과 같은 말이라. 동원 "랜딩페이지나, 웹페이지는 했던 말을 또하고 그러면 안되는거야" ·
    #  원고 site.json hero · 그림 칸 style.css .hb · .hpic은 남겨 둠, 되살리려면 2026-11-01 커밋 0983520의 hero_line)

    # 사진 칸
    shots, caps, alts = [], [], []
    for i, p in enumerate(PH["items"]):
        # 전시 작품 사진("art")은 자르지 않음(10/24 ⑫ A 흰 벽 — style.css의 .art) · 캡션은 작품 틀
        # 대체 글은 사진 설명(photos.json의 alt — 10/27 동원 "이대로 넣어", 정의 `기준/사진 설명 칸 정의_v1.md`)이 먼저, 없으면 작가 · 작품 · 해 / 장소 글 / '사진 n'(12/13 — 글 없는 새 사진)
        a = p["art"] if is_art(p) else None
        alt = p.get("alt") or (", ".join(x for x in (a.get("artist"), (a["title"] if lat else f'«{a["title"]}»' if ru else f'「{a["title"]}」' if tr_ else f'〈{a["title"]}〉') if a.get("title") else "", a.get("year")) if x)
                               if a else (p["where"] or L["photo_alt"].format(n=i + 1)))
        art = ' class="art"' if a else ""
        w, h = out_size(psrc(p), 1080)
        # 띠의 둘째 장부터는 data-src — main.js가 보는 장 + 다음 한 장만 받음(10/27 점검: 가까이 오면 큰 사진 3–5장을 한꺼번에 받아 첫 장이 늦었음)
        sa, lz = ("src", ' loading="lazy"') if i == 0 else ("data-src", "")
        alts.append(alt)
        ko_alt = ' lang="ko"' if tr_ and re.search("[가-힣]", alt) else ""  # 영어판 · 일본어판에서 한국어 대체 글은 한국어로 읽히게(10/27 점검 a11y 9)
        img = f'<img {sa}="{P}assets/img/photos/{e(Path(p["file"]).stem)}.{photo_pick(psrc(p))[0]}" alt="{e(alt)}"{ko_alt}{lz} width="{w}" height="{h}">'
        if p.get("kids"):  # 여러 장짜리 게시물(10/25 ⑤ A): 누르면 그 게시물 안 사진을 넘겨 보는 창 · 오른쪽 위 'N장'
            k = 1 + len(p["kids"])
            name = t("pop_post", i=i + 1, n=len(PH["items"])) if ko_alt else e(alt)  # 단추 이름은 한 언어로 — 영어판은 'Post 2 of 8 — …', 한국어 글은 보이는 캡션(lang=ko)이 맡음
            img = (f'<button type="button" class="pop" data-i="{i}" aria-haspopup="dialog" aria-label="{name} — {t("pop", n=k)}">{img}'
                   f'<span class="many" aria-hidden="true">{t("many", n=k)}</span></button>')
        shots.append(f'<figure{art}>{img}</figure>')
        words = " · ".join(x for x in (p["where"], p["when"]) if x)
        # 작품 캡션 두 결 두 줄(10/25 ⑦ A — Mennour식): '작가, 〈작품〉, 해'는 먹 한 줄로 세우고, 전시 · 미술관은 작은 줄로(작가 이름이 가장 옅은 글자가 되지 않게)
        head, tail = art_parts(a, lang) if a else ("", "")
        aw = f'<span class="aw">{head}</span>' if head else ""
        # 캡션 두 층(11/19 UX 7차 동원 버튼 '사진 창 캡션 두 층' — 레이크스 미술관 작품 페이지: 제목 아래 한 줄 + 접힌 '전체 정보' · 시안 UX일곱째시안_v1/N2):
        # 작품 사진에 전시 · 미술관이 있으면 첫 층은 '작가, 〈작품〉, 해' + 날짜 · 게시물 ↗, '자세히'를 펴면 전시 · 장소 · 사진(찍은 이).
        # 날짜 · 게시물은 첫 층에 이미 있어 펼친 칸에 다시 적지 않음(같은 카피 두 번 금지) · 전시 · 미술관이 없으면 지금 한 층 그대로
        deep, det = bool(a and (a.get("show") or a.get("venue"))), ""
        if deep:
            rows = [(t("cap_show"), marked("전시", a["show"], lang) if a.get("show") else ""), (t("cap_venue"), e(a.get("venue", ""))),
                    (t("cap_photo"), keep(re.sub(r"^\s*(사진|Photo|写真|Фото|Foto)\s*[:：]\s*", "", p["credit"])) if p["credit"] else e(S["name"]))]  # 칸 이름이 이미 '사진'이라 출처 글 앞 '사진:'은 뗌(11/19 QA)
            det = (f'<details class="cd"><summary>{t("cap_more")}</summary><dl>' + "".join(f"<dt>{k}</dt><dd>{v}</dd>" for k, v in rows if v) + "</dl></details>")
        small = "" if deep else (NB + "· ").join(x for x in (tail, keep(p["credit"]) if p["credit"] else "") if x)
        wtxt = keep(words)
        # 글이 있는 사진만 캡션 줄(12/13 — 새 사진엔 글이 없어 빈 칸 · 지어낸 글이나 자리표시를 싣지 않음) · data-pid는 사진 한 장 링크의 이름(파일 이름)
        line = f'<p>{wtxt}{aw}' + (f'<small>{small}</small>' if small else "") + "</p>" + det if words or small or aw else ""  # 펼친 칸은 <p> 밖(블록 — <p> 안이면 문단이 끊김)
        caps.append(f'<div class="cap" data-pid="{e(Path(p["file"]).stem)}"{"" if i == 0 else " hidden"}>{line}</div>')
    n = len(PH["items"])
    iu = link_url(site, PH["account"].get("link", "instagram"))
    acc = {**PH["account"], "url": iu, "handle": iu.rstrip("/").rsplit("/", 1)[-1]}  # 계정 이름은 links 인스타 주소 끝(설계서 ③)
    # 게시물 열어 보기(10/25 ⑤ A) — 게시물마다 띠의 사진 + 게시물 안 사진 주소(창은 main.js가 열 때 채움). 한 장짜리 게시물은 빈 목록
    posts = [[f'{P}assets/img/photos/{Path(p["file"]).stem}.{photo_pick(psrc(p))[0]}'] + [f'{P}assets/img/photos/post/{Path(k).stem}.{photo_pick(k)[0]}' for k in p.get("kids", [])]
             for p in PH["items"]]  # 12/8 한 장짜리 게시물도 창으로 열림(전엔 여러 장 게시물만 목록 — 한 장은 빈 목록이라 눌러도 안 열렸음)
    posts_js = json.dumps(posts).replace("</", "<\\/")
    # 11/23 동원 버튼 "B 흰 바탕 + 오른쪽 글 칸" · "B로 하는 건 좋은데 디자인 어느정도 맞춰야해"(인스타그램 게시물 창 캡처 — 시안 기준/브랜드 시안/인스타창시안_v1):
    # 넓은 창(1024~)은 사진 오른쪽에 글 칸 — 머리(프로필 · 아이디) · 인스타그램 원문 그대로(해시태그는 아래 줄로 모음) · 아래 칸(인스타그램에서 보기 · 링크 복사 · 날짜).
    # 원문 전체 · 해시태그는 게시물마다 여기 · 작품 정보(.aw · 자세히)는 main.js가 띠 캡션에서 옮겨 옴 · 휴대폰 · 좁은 창은 지금 아래 글 줄 그대로
    def tags_of(c):
        body = "\n".join(x.rstrip() for x in re.sub(r"(^|\s)#\S+", r"\1", c).splitlines()).strip()
        return re.sub(r"\n{3,}", "\n\n", body), re.findall(r"#\S+", c)
    info_js = json.dumps([dict(zip(("t", "g"), tags_of(p.get("full") or p.get("where") or ""))) for p in PH["items"]], ensure_ascii=False).replace("</", "<\\/")
    pv = (f'<div class="pv" role="dialog" aria-modal="true" aria-label="{t("pv_label")}" hidden><div class="pvh"><p class="pvc" aria-live="polite"></p>'
          f'<button type="button" class="pvx">{t("close")}</button></div><div class="pvb"><div class="pvw"><div class="pvs" tabindex="0" aria-label="{t("pv_label")}"></div>'
          f'<button type="button" class="pva pvp" aria-label="{t("pv_prev")}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.8 4 5.8 8l4 4"/></svg></button><button type="button" class="pva pvn" aria-label="{t("pv_next")}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6.2 4 4 4-4 4"/></svg></button></div>'  # 11/23 동원 인스타그램 캡처 "이 화살표랑 색상" — 글자 ←→ 대신 굵은 꺾쇠 그림  # 넘기기 단추 — 마우스로 보는 컴퓨터에서만(10/26 동원 "컴퓨터에서는 확대해도 안 넘어가는 거 같네")
          f'<aside class="pvi"><div class="pvi-h"><img class="pvi-av" src="{P}assets/img/me.webp" alt="" width="32" height="32">'
          f'<a class="pvi-n" href="{e(acc["url"])}" target="_blank" rel="noopener">{e(acc["handle"])}</a></div><div class="pvi-b"></div><div class="pvi-f"></div></aside></div>'
          f'<div class="pvf"></div></div>\n'
          f'<script id="posts" type="application/json">{posts_js}</script>\n<script id="postinfo" type="application/json">{info_js}</script>\n') if any(posts) else ""
    # 옛 작은 줄 · '모아 보기' 격자는 11/3 흐르는 벽으로 바뀌며 뺌(11/4 정리) — 작은 사진(thumb)은 찾기 · 공유에서 그대로 씀
    # 벽 사진 작은 판(photos/wall 480px · 360px) — 11/3 흐르는 벽(세 줄)은 12/8 J 색 순서 띠로 바뀜(아래)
    wsrc = lambda f, sfx="": f'{P}assets/img/photos/wall/{e(Path(f).stem)}{sfx}.webp'
    # 12/8 인스타그램 J 색 순서 띠(동원 "J 색 순서 띠 너무 좋다 이거로 하자") — 흐르는 벽(세 줄)을 색 막대로: 벽에 실리던 사진 전부를 평균 색 차례로 세로 띠 하나씩.
    # 띠는 지금 벽과 같은 .pop.wt 단추(data-i · data-k) — 누르면 지금 게시물 창이 그 띠 자리에서 커지며 누른 장부터 열림 · 펼침 · 캡션 크로스페이드는 main.js
    xs = []
    for i, p in enumerate(PH["items"]):
        files = [psrc(p), *p.get("kids", [])]
        hd = re.sub("<[^>]+>", "", art_parts(p["art"], lang)[0]) if is_art(p) else ""
        first = (hd or (p.get("where") or "").split("\n")[0]).strip()
        for k, f in enumerate(files):
            c = item_color(p, k, f)
            name = alts[i] if k == 0 else L["js"]["post_photo"].format(k=k + 1, n=len(files))
            lab = f'{name} — {k + 1} / {len(files)}' if k == 0 else name
            scene = k == 0 and p.get("alt") and not (tr_ and HANGUL.search(name))
            scene_attr = f' data-scene-alt="{e(name)}"' if scene else ""
            if scene:
                lab = L["photo_scene_view"].format(n="{photo-order}", scene=name)
            lang_ = ' lang="ko"' if tr_ and re.search("[가-힣]", lab) else ""
            ww, wh = out_size(f, 480)
            xc = html.unescape(f'{p.get("date", "")}\t{first}')  # 띠 아래 캡션 — 날짜 · 캡션 첫 줄만(색 이름 없음)
            ko_xc = ' data-xl="ko"' if tr_ and re.search("[가-힣]", first) else ""
            src = wsrc(f)
            # 좁은 창은 미리보기와 양옆만 받음. 넓은 창은 파동용 작은 판을 받고, 펼칠 때 지금 띠의 큰 판을 받음.
            strip = (f'<button type="button" class="pop wt xs-st{" art" if is_art(p) else ""}' + '{selected}'
                     f'" data-i="{i}" data-k="{k}" aria-label="{e(lab)}"{lang_} style="--c:{c["hex"]}" data-xc="{e(xc)}"{ko_xc}'
                     f' data-mp-src="{src}" data-mp-name="{e(name)}"{scene_attr}>'
                     f'<picture><source media="(min-width: 768px)" srcset="{wsrc(f, "-360")} 360w, {wsrc(f)} 480w" sizes="440px">'  # 12/17 동원 '저화질' — 120×160 물결용 판을 늘려 쓰던 것(NW-52) → 운영과 같은 판
                     f'<img class="xs-wave" alt="" loading="lazy" decoding="async" width="{ww}" height="{wh}"></picture>'
                     f'<img class="xs-detail" alt="" decoding="async" width="{ww}" height="{wh}"></button>')
            xs.append((strip_key(c), i, k, strip, c["hex"], src, name, lang_))
    xs.sort(key=lambda z: (z[0], z[1], z[2]))
    xs_strips = "".join(x[3].replace("{selected}", " mp-cur" if j == 0 else "", 1)
                       .replace("{photo-order}", str(j + 1), 1) for j, x in enumerate(xs))
    mp_stage = mp_controls = mp_scrub = mp_hint = ""
    if xs:
        _, i, k, _, tone, src, name, name_lang = xs[0]
        total = len(xs)
        band = ",".join(f"{x[4]} {100 * j / total:.2f}% {100 * (j + 1) / total:.2f}%" for j, x in enumerate(xs))
        mp_stage = (f'<button class="mp-stage" type="button" data-i="{i}" data-k="{k}" aria-haspopup="dialog"'
                    f' aria-labelledby="mp-name mp-action" style="--mp-c:{tone}"><picture>'
                    f'<source media="(max-width: 767px)" srcset="{src}">'
                    '<img alt="" fetchpriority="high"></picture>'
                    f'<span class="sr" id="mp-name"{name_lang}>{e(name)}</span><span class="sr" id="mp-action">{t("mp_view")}</span></button>')
        mp_controls = (f'<div class="mp-ctl"><button class="mp-prev" type="button" aria-label="{t("mp_prev")}" disabled>←</button>'
                       f'<p class="mp-n" aria-live="polite" aria-atomic="true"><span>1</span><small>/ {total}</small></p>'
                       f'<button class="mp-next" type="button" aria-label="{t("mp_next")}"{" disabled" if total == 1 else ""}>→</button></div>')
        mp_scrub = (f'<div class="mp-scrub" tabindex="0" role="slider" aria-label="{t("mp_pick")}" aria-valuemin="1"'
                    f' aria-valuemax="{total}" aria-valuenow="1" style="--mp-band:linear-gradient(90deg,{band})">'
                    f'<i aria-hidden="true"></i><b aria-hidden="true" style="left:{50 / total:.4f}%"></b></div>')
        mp_hint = ""  # 12/17 동원 '컴퓨터에는 이런 문구 없잖아' — 휴대폰 사진 안내 문구 뺌(띠의 이름표 aria-label은 그대로)

    # 영상 칸 — 최신 한 편 크게 + 지난 편은 차례처럼(편 번호 없음)
    ch, items, kinds = {**S["channel"], "url": link_url(site, S["channel"]["link"])}, V["items"], L["kinds"]
    if items:
        v = items[0]
        # 큰 한 편: 자바스크립트가 있으면 누를 때 이 자리에서 재생 + 작은 재생기(main.js) — 없으면 유튜브로 가는 링크 그대로
        latest = (f'<div class="vbox" data-yt="{e(v["youtube_id"])}"><a href="https://www.youtube.com/watch?v={e(v["youtube_id"])}" target="_blank" rel="noopener">'
                  f'<img class="big" src="https://i.ytimg.com/vi/{e(v["youtube_id"])}/hqdefault.jpg" alt="{t("video_alt", title=e(v["title"]))}" fetchpriority="high"></a></div>')
        info = sentence(v, lang, kinds)
        rest = "".join(f'<li><a href="https://www.youtube.com/watch?v={e(x["youtube_id"])}" target="_blank" rel="noopener">'
                       f'<i>{e(kinds.get(x["kind"], x["kind"]))}</i><b>{marked(x["kind"], x["title"], lang)}</b><em>{e(x["date"].replace("-", "."))}</em></a></li>' for x in items[1:])
        past = f'<ul class="toc">{rest}</ul>' if rest else ""
        go, sub_ = t("go_watch"), ""
        for x in items:  # 찾기: 갈래 낱말 · 작품 · 만든 이 → 유튜브
            ix["video"].append((tg["video"], " ".join(y for y in (kinds.get(x["kind"], x["kind"]), x["title"], x.get("creator", "")) if y),
                                x["date"].replace("-", "."), f'https://www.youtube.com/watch?v={x["youtube_id"]}'))
    else:
        u = V["upcoming"]
        if u.get("title"):  # 찾기: 다음 편(준비 중) → 영상 칸
            ix["video"].append((tg["video"], " ".join(y for y in (kinds.get(u.get("kind", ""), u.get("kind", "")), u["title"], u.get("creator", "")) if y),
                                L["search_soon"], "#video"))
        if u.get("thumb"):
            # 첫 편 준비 중(10/24 B): 고른 썸네일 시안을 흑백으로 + '준비 중' + 스틸 출처. 올리면 이 자리에 유튜브 썸네일(색)과 재생 단추
            first = e(u["title"]) if lat else marked(u["kind"], u["title"], lang)
            # 썸네일에 올리면 보도 자료 스틸이 넘어감(11/1 ⑦ '올리면 재생되는 썸네일' — 영상 · 예고편 대신 스틸만, 마우스 기기만 · main.js) — 스틸은 올릴 때 처음 받음
            ds = f' data-stills="{"|".join(f"{P}assets/img/stills/{i}.jpg" for i in range(1, len(u["stills"]) + 1))}"' if u.get("stills") else ""
            # 대체 글(11/19 어드민 칸 보강 thumb_alt · stills_alt — 말판마다, 비면 한국어 · 칸 정의 v1 7절 6): 썸네일은 thumb_alt가 먼저 · 스틸은 i번째 줄 = stills[i](main.js가 넘길 때 alt도)
            s_alt = [x for x in (u.get("stills_alt") or [])] if isinstance(u.get("stills_alt"), list) else str(u.get("stills_alt") or "").split("\n")
            if any(x.strip() for x in s_alt) and u.get("stills"):
                ds += f' data-stills-alt="{e("|".join(x.strip().replace("|", "/") for x in s_alt[:len(u["stills"])]))}"'
            th_alt = u.get("thumb_alt") or t("first_alt", title=first)
            latest = (f'<div class="nt"{ds}><img src="{P}assets/img/next.jpg" alt="{e(th_alt) if u.get("thumb_alt") else th_alt}" width="1280" height="720" fetchpriority="high"{focus_style((videos.get("upcoming") or {}).get("thumb_focus"))}>'  # 영상 페이지 첫 화면의 가장 큰 그림(LCP) — lazy면 CSS를 다 받은 뒤에야 받기 시작해 느린 휴대폰 망에서 3.5초(11/14 실측) → 바로 · 먼저
                      f'<b><i aria-hidden="true"></i>{t("coming")}</b></div>')
            info = sentence(u, lang, kinds) + (f'<p class="cr">{keep(u["credit"])}</p>' if u.get("credit") else "")
        else:
            latest = f'<div class="big soon" role="img" aria-label="{t("first_soon")}"><span>{t("first_soon")}</span></div>'
            info = sentence(u, lang, kinds)
        past = ""
        go, sub_ = t("go_channel"), "?sub_confirmation=1"  # 11/18 첫 편 전에는 구독 확인 창으로(동원 버튼 "B '유튜브에서 구독하기' (권장)" — 유튜브 고객센터 안내 기능 · 문구가 누른 뒤 일을 그대로 말함)
    # 지난 편이 없을 때(첫 편 전 · 첫 편만 있을 때, 10/29 동원 'B 접고 첫 편을 크게' — 새 눈 비평 그 밖 8): '지난 편' 칸 대신 한 줄 + 컴퓨터는 첫 편을 두 단에 걸쳐 크게(#video.solo)
    #   — 지난 편이 하나라도 생기면 지금 모양(오른쪽 차례)으로. 한 줄의 '지난 편'은 칸 꼬리표와 같은 .sub(영어는 대문자)
    solo = not past
    # 12/8 유튜브 E+C(동원 "유튜브는 편상세 e로 가자 · 근데 다음편이라는 마지막 세션은 c의 필름띠로 대체" — 시안 기준/브랜드 시안/영상쪽시안_v1/E_편상세 · C_필름띠):
    # 첫 편 공개 전(스틸이 있는 다음 편)일 때 — 첫 편 상세 첫 화면(스틸 전폭 · 조작 띠) → 머리 밑에 붙는 장 막대(소개 · 영상 · 스틸 · 크레딧 · 다음 편) →
    # 다음 편 장은 C의 핀 고정 가로 필름 띠(1~20편 · content/lineup.json). 편이 공개되면(items) 지금까지의 꼴(최신 한 편 + 지난 편)이 그대로 맡음
    vx_sec = ""
    if not items and V["upcoming"].get("title") and V["upcoming"].get("stills"):
        u, U0 = V["upcoming"], videos.get("upcoming") or {}
        n_st = len(u["stills"])
        kind_t = e(kinds.get(u.get("kind", ""), u.get("kind", "")))
        handle = (re.search(r"@[\w.-]+", ch["url"]) or [""])[0]
        sub_url = e(ch["url"] + "?sub_confirmation=1")

        def vq(s, k="영화"):  # 작품 제목 — 그 판의 부호(한 · 일 〈〉 — 화면에선 옅은 부호) · 영 · 서 · 프 기울임 · 러 «»
            if lang in ("ko", "ja"):
                m_ = (MARKS_JA if lang == "ja" else MARKS).get(k, "〈〉")
                return f'<span class="b">{m_[0]}</span>{e(s)}<span class="b">{m_[1]}</span>'
            return marked(k if k in MARKS else "영화", s, "ru" if ru else "en" if lat else lang)
        ttl_plain = html.unescape(re.sub(r"<[^>]+>", "", vq(u["title"], u.get("kind", "영화"))))
        facts = " · ".join(e(x) for x in u.get("facts", []))
        s_alt = (u.get("stills_alt") if isinstance(u.get("stills_alt"), list) else str(u.get("stills_alt") or "").split("\n"))
        alt_i = lambda i: e(s_alt[i].strip()) if i < len(s_alt) and s_alt[i].strip() else t("vx_still_alt", title=e(ttl_plain), n=i + 1)  # noqa: E731
        st_src = [f"{P}assets/img/stills/{i}.jpg" for i in range(1, n_st + 1)]
        def still_image(i, first_view=False):
            loading = 'fetchpriority="high"' if first_view else 'loading="lazy" decoding="async"'
            img = f'<img src="{st_src[i]}" alt="{alt_i(i)}" width="1280" height="720" {loading}>'
            if i != 0:
                return img
            # 첫 장면은 위 사진과 스틸 띠가 같은 모바일 파일을 공유해요.
            return (f'<picture><source media="(max-width: 767px)" type="image/webp" srcset="{P}assets/img/stills/1-768.webp">'
                    f'{img}</picture>')

        cr_src = e(re.sub(r"^.*?(?:[:：]|courtesy of|cortesía de|autorisation de|предоставлены)\s*", "", u.get("credit", "")))  # 출처 — 머리말(출처: · Stills courtesy of …)을 뗀 이름만
        chaps = t("vx_chaps").split("|")
        meta_k = t("vx_meta").split("|")
        cred_k = t("vx_cred_k").split("|")
        pn = t("vx_pn").split("|")
        pnl = t("vx_pnl", ch=e(ch["name"])).split("|")
        cred_s = "<br>".join(t("vx_cred_s").split("|"))
        snav = t("vx_snav").split("|")
        ja_ = lambda s: ' lang="ja"' if re.search(r"[぀-ヿ]", s or "") else ""  # noqa: E731 — 가나가 든 원제만 일본어 표시(한자만이면 그대로)
        en_title = (U0.get("en") or {}).get("title", "")
        cred = [(cred_k[0], e(u.get("creator", "")), f'<span lang="ja">{e(U0.get("ja", {}).get("creator", ""))}</span>' if lang != "ja" and u.get("orig_lang") == "ja" and U0.get("ja", {}).get("creator") else ""),
                (cred_k[1], e((u.get("facts") or [""])[0]), ""), (cred_k[2], e((u.get("facts") or ["", ""])[1] if len(u.get("facts") or []) > 1 else ""), ""),
                (cred_k[3], e(u.get("orig", "")), ""), (cred_k[4], (f'<span lang="en">{e(en_title)}</span>' if lang != "en" else e(en_title)) if en_title else "", ""),
                (cred_k[5], e(re.sub(r"^.*?(?:[:：]|courtesy of|cortesía de|autorisation de|предоставлены)\s*", "", u.get("credit", ""))), ""), (cred_k[6], e(S["name"]), e(ch["name"]))]
        cred_dl = "".join(f'<div class="r" style="--d:{.04 * i + .05:.2f}s"><dt>{k}</dt><dd><span{ja_(html.unescape(v))}>{v}</span>{f"<small{ja_(html.unescape(sm))}>{sm}</small>" if sm else ""}</dd></div>'
                          for i, (k, v, sm) in enumerate(cred) if v)
        strip = "".join(f'<figure class="sl" data-i="{i}"><div class="im">{still_image(i)}</div>'
                        f'<figcaption class="cp3"><span><b>{t("vx_still", n=f"{i + 1:02d}")}</b> · {vq(u["title"], u.get("kind", "영화"))}</span><span>{cr_src}</span></figcaption></figure>'
                        for i in range(n_st))
        dots = "".join(f'<button type="button" aria-label="{t("vx_still", n=i + 1)}"></button>' for i in range(n_st))
        roll = lambda n: "".join(f"<i>{k:02d}</i>" for k in range(n))  # noqa: E731
        # C 필름 띠 — 001은 글자 카드(스틸은 위 스틸 장에만 · 같은 그림 두 번 없음) · 002~020은 lineup
        LU = load("lineup.json")["items"] if (CONTENT / "lineup.json").exists() else []
        st_t = {"준비 중": t("coming"), "계획": t("vx_plan")}

        def card(x, i, first=False):
            # 원제 줄 — 원제가 쓰인 말을 lang으로(lineup orig_lang · 001은 videos.json orig_lang) · 기울임은 라틴 원제만, 일본어 · 러시아어판은 기울이지 않음(그 판 관행) · 없으면 '—'(바로 섬)
            no, k = x["no"], x.get("kind", "")
            olang = (u.get("orig_lang") if first else x.get("orig_lang")) or ""
            orig = u.get("orig", "") if first else x.get("orig", "")
            la_ = lambda lg: f' lang="{lg}"' if lg and lg != lang else ""  # noqa: E731
            it_ = " it" if orig and re.search(r"[A-Za-z]", orig) and lang not in ("ja", "ru") else ""
            if first:
                h3, dirs, yr = vq(u["title"], u.get("kind", "영화")), e(u.get("creator", "")), e((u.get("facts") or [""])[0])
                o, ol = (e(orig), la_(olang)) if orig else ("—", "")
            elif lang == "ko":
                h3, dirs, yr = e(x["title"]), e(x.get("director", "")), e(x.get("year", ""))
                o, ol = (e(orig), la_(olang)) if orig else ("—", "")
            elif (translated := (x.get(lang) or {}).get("title")):
                h3, dirs, yr = e(translated), "", e(x.get("year", ""))
                o, ol, it_ = e(x["title"]), ' lang="ko"', ""
            else:  # 옮긴 판 — 원제(라틴 · 가나)를 큰 제목으로, 한국어 제목은 아래 작은 줄 · 감독 이름은 한국어 자료뿐이라 넣지 않음
                use_o = bool(orig) and bool(re.search(r"[A-Za-z぀-ヿ]", orig))
                h3 = f'<span{la_(olang)}>{e(orig)}</span>' if use_o else f'<span lang="ko">{e(x["title"])}</span>'
                if use_o:
                    o, ol, it_ = e(x["title"]), ' lang="ko"', ""
                else:
                    o, ol = (e(orig), la_(olang)) if orig else ("—", "")
                dirs, yr = "", e(x.get("year", ""))
            cjk = " cjk" if re.search(r"[぀-ヿ一-鿿]", html.unescape(re.sub(r"<[^>]+>", "", o))) else ""
            return (f'<button type="button" class="vx-card{" now" if i == 0 else ""}" data-i="{i}" data-no="{no}" data-t="{e(html.unescape(re.sub(r"<[^>]+>", "", h3)))}">'
                    f'<span class="k"><span><b>{no}</b> · {e(kinds.get(k, k))}</span><span class="st">{st_t.get(x.get("status", ""), e(x.get("status", "")))}</span></span>'
                    f'<span class="h3">{h3}</span><span class="o{cjk}{it_}"{ol}>{o}</span><span class="big" aria-hidden="true">{no[1:]}</span>'
                    f'<span class="ft"><span>{t("vx_dir", d=dirs) if dirs else ""}</span><span>{yr or "—"}</span></span></button>')
        cards = "".join(card(x, i, i == 0) for i, x in enumerate(LU)) if LU else ""
        cnt_k = {}
        for x in LU:
            cnt_k[x.get("kind", "")] = cnt_k.get(x.get("kind", ""), 0) + 1
        tally = t("vx_tally", list=" · ".join(f"{e(kinds.get(k, k))} {n}" for k, n in cnt_k.items()))
        reel_h = t("vx_reel_h").split("|")
        end_big = t("vx_end_big").split("|")
        n_lu = len(LU)
        reel = (f'<section class="vx-cp vx-reel" id="v-next" aria-labelledby="v-next-t"><div class="vx-stg">'
                f'<div class="vx-rh"><div><p class="lab"><b>05</b><span>{chaps[4]}</span></p><h3 id="v-next-t">{reel_h[0]} <span>{reel_h[1] if len(reel_h) > 1 else ""}</span></h3><p class="lede">{t("vx_reel_lede")}</p></div>'
                f'<div class="hud"><p class="count"><span class="odo" aria-hidden="true"></span><span class="of">/ {n_lu:03d}</span></p><p class="sub"><span></span></p></div></div>'
                f'<div class="rule"><div class="fill"></div></div>'
                f'<div class="strip" role="group" aria-label="{t("vx_reel_label")}"><div class="track"><div class="perf t"></div><div class="items">{cards}'
                f'<div class="end"><div class="blank" aria-hidden="true">{"".join(f"<div>{n_lu + k:03d}</div>" for k in range(1, 5))}</div>'
                f'<div class="fin"><p class="k">{n_lu + 1:03d} — 100</p><p class="big">{end_big[0]}<br><span>{end_big[1] if len(end_big) > 1 else ""}</span></p><p class="s">{t("vx_end_s")}</p>'
                f'<a class="cta" href="{e(ch["url"])}" target="_blank" rel="noopener">{t("vx_channel")} <span class="ar" aria-hidden="true">↗</span></a><span class="h">{e(ch["name"])} · {e(handle)}</span></div></div>'
                f'</div><div class="perf b"></div></div><div class="playhead" aria-hidden="true"></div></div>'
                f'<div class="foot"><span class="l">{t("vx_reel_hint")}</span><span class="toast" role="status"></span><span class="rr">{tally}</span></div></div></section>')
        vx_sec = f"""  <section id="video" class="vx" aria-labelledby="video-t">
    <h2 class="sr" id="video-t">{e(ch["name"])}</h2>
    <div class="vx-hero"><div class="ph">{still_image(0, first_view=True)}</div><div class="shade"></div>
      <p class="tl fade">{e(ch["name"])} <i>{e(handle)}</i></p><p class="src fade">{keep(u.get("credit", ""))}</p>
      <div class="body"><p class="eyebrow fade"><span class="dot"></span>{t("vx_eyebrow", no="001", kind=kind_t)}</p>
        <h3 class="vx-ti"><span class="mask"><span>{vq(u["title"], u.get("kind", "영화"))}</span></span></h3>
        <p class="who fade">{t("vx_who", creator=e(u.get("creator", "")), facts=facts)}</p>
        <div class="row fade"><button type="button" class="play" data-open aria-haspopup="dialog"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 .8v10.4L11 6z"/></svg>{t("vx_play")}</button><span class="state"><b>{t("vx_state_b")}</b>{t("vx_state")}</span></div></div>
      <div class="ctl fade" aria-hidden="true"><span>0:00</span><span class="trk"></span><span>{t("vx_state_b")}</span></div></div>
    <nav class="vx-chap" aria-label="{t("vx_chap_label")}"><div class="in">
      <p class="me" aria-hidden="true"><span>{t("vx_me1", no="001")}</span><span><b>001</b> {vq(u["title"], u.get("kind", "영화"))}</span></p>
      <ol>{"".join(f'<li><a href="#{h}" data-c="{i}"><span class="n">{i + 1:02d}</span>{c}</a></li>' for i, (h, c) in enumerate(zip(("v-intro", "v-film", "v-stills", "v-credits", "v-next"), chaps)))}</ol><span class="ul" aria-hidden="true"></span>
      <p class="cnt" aria-hidden="true"><span class="roll"><span>{roll(6)}</span></span> / 05</p><span class="pg" aria-hidden="true"></span></div></nav>
    <section class="vx-cp" id="v-intro" aria-labelledby="v-intro-t"><div class="intro">
      <p class="lab r"><b>01</b><span id="v-intro-t">{chaps[0]}</span></p>
      <div class="main"><p class="lead r">{t("vx_lead")}</p><div class="two"><p class="r">{t("vx_p1", ch=e(ch["name"]), name=e(S["name"]))}</p><p class="r">{t("vx_p2", creator=e(u.get("creator", "")), title=vq(u["title"], u.get("kind", "영화")))}</p></div></div>
      <dl class="meta r"><div><dt>{meta_k[0]}</dt><dd><span class="cu" data-to="1">001</span><small>/ 100</small></dd></div><div><dt>{meta_k[1]}</dt><dd>{kind_t}</dd></div>
        <div><dt>{meta_k[2]}</dt><dd>{t("vx_len")}<small>{t("vx_plan")}</small></dd></div><div><dt>{meta_k[3]}</dt><dd>{t("vx_state_b")}</dd></div></dl></div></section>
    <section class="vx-cp" id="v-film" aria-labelledby="v-film-t"><p class="lab r"><b>02</b><span id="v-film-t">{chaps[1]}</span></p>
      <button type="button" class="film r" data-open aria-haspopup="dialog" aria-label="{t("vx_film_aria")}"><span class="k1">{e(ch["name"])}</span><span class="k2">001</span>
        <span class="mid"><span class="circ"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 .8v10.4L11 6z"/></svg></span><small>{t("vx_state_b")}</small></span>
        <span class="bar"><span>0:00</span><span class="t"><i></i><em>{t("vx_noyet")}</em></span><span>—:—</span></span></button>
      <p class="cap2 r"><span>{t("vx_film_cap")}</span><a class="lnk" href="{e(ch["url"])}" target="_blank" rel="noopener">{e(handle)} <span aria-hidden="true">↗</span></a></p></section>
    <section class="vx-cp" id="v-stills" aria-labelledby="v-stills-t"><div class="st-head"><div><p class="lab r"><b>03</b><span>{chaps[2]}</span></p><h3 class="r" id="v-stills-t">{t("vx_stills_h", n=n_st)}</h3></div>
      <div class="st-ctl r"><p class="st-cnt" aria-hidden="true"><span class="roll"><span>{"".join(f"<i>{k:02d}</i>" for k in range(1, n_st + 1))}</span></span><small>/ {n_st:02d}</small></p>
        <button type="button" class="arw sp" aria-label="{snav[0]}">←</button><button type="button" class="arw sn" aria-label="{snav[1]}">→</button></div></div>
      <div class="strip2 r"><div class="trk2">{strip}</div></div><div class="st-pg"><i></i></div><div class="dots" role="group" aria-label="{snav[2]}">{dots}</div></section>
    <section class="vx-cp" id="v-credits" aria-labelledby="v-cred-t"><div class="cred"><h3 class="r" id="v-cred-t">{chaps[3]}<small>{cred_s}</small></h3><dl>{cred_dl}</dl></div>
      <div class="pn"><span>{pn[0]}</span><a href="#v-next" data-go="4">{pn[1]} <i aria-hidden="true">→</i></a></div></section>
    {reel}
    <div class="vx-pnl" role="dialog" aria-modal="true" aria-labelledby="vx-pnl-t" hidden><p class="tl2">001 · {vq(u["title"], u.get("kind", "영화"))}</p><button type="button" class="x" aria-label="{t("vx_close")}"></button>
      <div class="c"><small>{pnl[0]}</small><h3 id="vx-pnl-t">{pnl[1]}</h3><p>{pnl[2]}</p><a href="{sub_url}" target="_blank" rel="noopener">{pnl[3]} <span aria-hidden="true">↗</span></a></div>
      <div class="bt" aria-hidden="true"><span>0:00</span><i></i><span>—:—</span></div></div>
  </section>
"""
    pastnone = f'<p class="pastnone"><b class="sub">{t("past")}</b> — {t("empty")}</p>' if solo else ""

    c = S["contact"]
    # 문의 폼은 쓰지 않음(10/27 동원 "문의 폼은 B로 하자 — 문의 폼 없이 인스타그램 · 메일 두 길") — 연락 칸은 인스타그램 단추 · 메일 · 방명록.
    # 아래 폼은 동의가 한 칸뿐인 옛 꼴이라, 다시 켜려면 동의 두 칸(시안 A `기준/브랜드 시안/문의폼시안_v1_A·B.png`) · 처리방침 1 · 2절부터 맞출 것
    if c["formspree_id"]:
        raise SystemExit("문의 폼(contact.formspree_id)은 10/27 B로 쓰지 않기로 함 — 다시 켜려면 동의 두 칸(시안 A)과 처리방침 1 · 2절을 먼저 맞출 것")
    endpoint = ""
    # 자주 묻는 질문(11/5 동원 "FAQ를 넣는다고 한다면" → 원고 기준/웹사이트 FAQ 원고_v1.md · 목업 FAQ시안_v1 'A 접힘 (권장)' — 프라다 · 고야드 고객 서비스 꼴):
    # 연락 칸 오른쪽 메일 · 링크 아래 · 브라우저 접힘 칸(details — 자바스크립트 없이도 열림) · 첫 질문만 펼침 · 찾기(⌘K)로 오면 그 질문이 펼쳐진 채(main.js 깊은 링크)
    fq = c.get("faq") or []
    # 12/8 B — 넷째(강연 · 협업 … 문의)는 답 아래 '메일 칸 열기 ↑'(data-mail) · 질문 수는 머리 오른쪽(data-n — 글자에는 넣지 않음)
    faq = (f'<div class="faq"><h3 class="fqh" data-n="{len(fq)}">{t("faq_title")}</h3>'
           + "".join(f'<details class="fq" id="fq{i}"{" open" if i == 1 else ""}{" data-mail" if i == 4 else ""}><summary>{note_html(x["q"], lang)}</summary><p>{note_html(x["a"], lang)}</p></details>' for i, x in enumerate(fq, 1))
           + '</div>') if fq else ""
    sns = "".join(f'<a href="{e(l["url"])}" target="_blank" rel="noopener">{e(l["name"])} ↗</a>' for l in links)  # 밖으로 나가는 링크는 ↗(10/25 다듬기 가5)
    # 문의 폼(Formspree)을 붙이기 전에는 폼을 접고 인스타그램으로 — 다 쓰고 보낸 뒤에야 '연결 전'을 알게 되지 않게(10/25 다듬기 가4)
    ask = (f'''<form class="ask" data-clarity-mask="true" data-endpoint="{e(endpoint)}" method="post">
        <label>{t("form_name")}<input type="text" name="name" autocomplete="name"></label>
        <label>{t("form_email")}<input type="email" name="email" autocomplete="email" required></label>
        <label>{t("form_message")}<textarea name="message" required></textarea></label>
        <input class="hp" type="text" name="_gotcha" tabindex="-1" autocomplete="off" aria-hidden="true">
        <label class="agree"><input type="checkbox" name="agree" required>{t("agree", privacy=e(c["privacy"]))}</label>
        <button class="send" type="submit">{t("send")}</button>
        <p class="msg" role="status"></p></form>''' if endpoint else
           f'<p class="ask-off"><a class="buy" href="{e(ig_dm(link_url(site, "instagram")))}" target="_blank" rel="noopener">{t("ask_off")} ↗</a></p>')  # 11/18 메시지 창으로 바로(동원 버튼 "인스타 메시지 바로 열기 (권장)" — 메타 공식 짧은 주소 ig.me/m/아이디 · 전엔 프로필로 가 메시지 단추를 한 번 더 눌러야 했음)
    # 메일(10/26 동원 "나의 지메일 도 남기면 좋을 거 같아") — 문의 아래 한 줄 '메일 + 주소'(베껴 쓰기 쉽게 주소를 그대로 보임 · 누르면 메일 앱).
    # 주소를 긁어 가는 프로그램 대비로 공개 저장소의 원고 · 쪽 원본 어디에도 주소를 한 덩어리로 두지 않음: site.json은 아이디 · 도메인을 나눠 두고,
    # 쪽에는 뒤집은 두 조각(data-u · data-d)과 '@'를 따로 감싼 글만 → main.js가 화면에서 주소와 mailto를 이어 붙임. 찾을 거리 · 구조화 데이터에도 주소는 넣지 않음
    em = c.get("email") or {}
    mail = (f'<p class="mail"><span>{t("mail")}</span><a class="buy ml" href="#contact" data-u="{e(em["user"][::-1])}" data-d="{e(em["domain"][::-1])}">'
            f'{e(em["user"])}<span>@</span>{e(em["domain"])}</a></p>') if em.get("user") and em.get("domain") else ""
    # 12/14 동원 'C로 가자'(시안 기준/브랜드 시안/연락쪽시안_v2/C_큰제목한줄 — 레퍼런스 Caroline Polachek · 한강): 큰 'Contact' 아래 낱말 셋(인스타그램 ↗ · 메일 · 방명록 →)만.
    # 올리거나 초점이 오면 그 낱말에 밑줄 + 아래 값 한 줄(아이디 · 주소 · 한 줄)이 떠오름 · 손가락 화면 · 스크립트 없이는 값이 늘 보임. 전의 B 길 고르기(12/8)는 걷음.
    # 메일 주소는 전처럼 뒤집은 조각(data-u · data-d)만 — '메일' · '눌러서 복사'를 누르면 복사, 주소를 누르면 메일 앱(main.js)
    ig_u = link_url(site, "instagram")
    ig_h = "@" + ig_u.rstrip("/").rsplit("/", 1)[-1] if ig_u else ""
    ct_mail = (f'<li class="ct-i" data-k="mail"><button type="button" class="ct-w ct-copy"><span class="ct-n">{t("mail")}</span></button>'
               f'<span class="ct-v"><a class="ml ct-addr" href="#contact" data-u="{e(em["user"][::-1])}" data-d="{e(em["domain"][::-1])}">{e(em["user"])}<span>@</span>{e(em["domain"])}</a>'
               f'<button type="button" class="ct-hint ct-copy">{t("ct_copy_hint")}</button></span><span class="sr ct-said" role="status"></span></li>') if em.get("user") and em.get("domain") else ''
    ct_words = (f'<ul class="ct-ln" aria-label="{t("ct_paths")}">'
                f'<li class="ct-i" data-k="ig"><a class="ct-w" href="{e(ig_dm(ig_u))}" target="_blank" rel="noopener"><span class="ct-n">{t("ct_ig_n")}</span> <i aria-hidden="true">↗</i></a><span class="ct-v">{e(ig_h)}</span></li>'
                + ct_mail
                + f'<li class="ct-i" data-k="gb"><a class="ct-w" href="~R~guestbook/"><span class="ct-n">{t("gb_title")}</span> <i aria-hidden="true">→</i></a><span class="ct-v">{t("next_d_guestbook")}</span></li>'
                + '</ul>')
    # 방명록(10/26 동원 "방명록은 A 같은 글자 목록으로 하자" — 설계 `기준/웹사이트 방명록 설계_v2.md`) — 11/2부터 제 쪽(/guestbook/ · #guestbook 칸 — 관리 화면 미리 보기 자리, 전엔 연락 칸 안).
    # 받은 글은 Formspree → 동원 메일 → 관리 화면 '방명록' 표(content/guestbook.json)에 고른 글만 → 다시 올림. 방문자 글 · 이름은 글자로만(e()) · 줄바꿈만 살림 · 찾기에는 넣지 않음.
    # 방문자 글은 원문 그대로라 row_lang을 쓰지 않음(영어판에서 비지 않게) — 답만 en.reply가 있으면 영어. 받는 곳(구글 폼 · Formspree 아이디)이 없으면 폼 대신
    # '곧 열립니다' 한 줄(11/2). 폼을 이으려면 개인정보 처리방침(content/privacy.json)이 먼저 있어야 함(동의 문구가 그 쪽을 가리킴)
    worker = guestbook_worker(site)
    gb_labels = load("guestbook-book.json")[lang] if worker else None
    gb_id, gf = c.get("guestbook_formspree_id", ""), gform(site)  # 받는 곳 — 구글 폼이 있으면 구글 폼(11/1), 없으면 Formspree 아이디
    if (worker or gb_id or gf) and not (CONTENT / "privacy.json").exists():
        raise SystemExit("방명록 폼(contact.guestbook_formspree_id)을 이으려면 개인정보 처리방침(content/privacy.json)이 먼저 있어야 함 — 동의 문구가 그 쪽을 가리킴")
    gbook = sorted((x for x in (load("guestbook.json").get("items", []) if (CONTENT / "guestbook.json").exists() else []) if x.get("text") and x.get("date")),
                   key=lambda x: x["date"], reverse=True)

    def gb_li(x, n):
        # 12/8 E 한 장씩 — 실린 글 한 편 = 한 줄(li). main.js가 이 줄을 종이 한 장으로 옮겨 그림(스크립트가 없으면 이 목록 그대로 보임) · 번호는 실린 차례(오래된 글이 No. 01)
        txt = "<br>".join(e(ln) for ln in x["text"].strip().split("\n"))
        lk = ' lang="ko"' if tr_ and re.search(r"[가-힣]", x["text"]) else ""  # 영어판 · 일본어판에서 한국어 글은 한국어로 읽히게
        rp = ((x.get(lang) or {}).get("reply") or x.get("reply", "")) if tr_ else x.get("reply", "")
        rep = f'<div class="re"><span class="who">{t("gb_reply_by")}</span><p class="rp">{e(rp)}</p></div>' if rp else ""
        return f'<li data-no="{n:02d}" data-d="{e(dtxt(x["date"]))}"><p class="tx"{lk}>{txt}</p>{rep}</li>'  # 날짜는 받은 날(관리 화면 시트) — 종이 아래 옅은 한 줄
    priv = f'<a href="~R~privacy/">{t("gb_privacy")}</a>'  # 처리방침 쪽(한 · 영 모두 제 판 아래 privacy/ — ~R~은 그 판 맨 위, page()가 채움)
    # 11/2 방명록 쪽(/guestbook/ — 동원 "방명록 사이트를 먼저 추가하는 게 나은 거 같아 … 디자인은 바꿀 수 있으니까"): 묶음을 연락 칸에서 떼어 제 칸으로. 받는 곳(구글 폼)이 없으면
    # 쓰는 칸 대신 '곧 열립니다' 한 줄 — 받을 곳 없이 폼을 열면 남긴 글이 사라짐. 실린 글이 없으면 '첫 글을 기다립니다'
    # 12/8 동원 '방명록 E로 하자'(11/9 시안 기준/브랜드 시안/방명록쪽시안_v1/E_한장씩) — 실린 글은 모두 한 목록(최근 글이 먼저 · 12편 끊기 · '지난 글' 접기 없음 — 넘겨 읽음)
    body = f'<ol class="gx-src">{"".join(gb_li(x, len(gbook) - i) for i, x in enumerate(gbook))}</ol>' if gbook else ""
    # 11/2 엽서 한 장(동원 버튼 '① + ⑤ 엽서 + 달 묶음 (권장)' → '질문 없이' · '달 묶음은 없어도' · 실린 글 '가는 줄 목록, 번호 없이' · '이름 날짜도 없이 그냥 내용만'
    # — 목업 기준/브랜드 시안/방명록일곱방향_v1_휴대폰.png · 보고서 기준/레퍼런스/reports/방명록 화면 레퍼런스와 아이디어.md): 맨 위 쓰는 카드 한 장(받는 사람 줄 · 줄 친 글 칸 ·
    # 글자 수 · 안내 한 줄 · 남기기 · 단추 아래 약속 한 줄 — 보내면 그 자리가 상태 한 줄) → 아래 실린 글(글만 · 가는 줄). 이름 칸은 없음(받지 않음)
    # 동의 체크 둘(싣기 · 저작권 / 국외 이전)은 11/2 밤 안내 한 줄로(동원 "근데 방명록 쓰는데 무슨 동의 할 게 있어" → 목업 방명록동의시안_v1 → 'B 안내 한 줄 (권장)'):
    # 받는 것은 글 하나뿐 · 국외 이전은 처리방침 공개로(개인정보보호법 제28조의8 — 공개로 갈음하는 길[추정 · 법률 자문 아님]) · 체크 없이 단추 위 한 줄 + 처리방침 링크
    # 12/8 E — 쓰는 칸은 가운데 큰 한 줄 아래 알약 하나(누르면 글 칸으로 펼침 · 'n / 1,000' · 펼칠 때만 안내 한 줄 · 국외 이전 동의 · 처리방침).
    # 보내기는 전과 같은 길(form.gbf · data-endpoint · data-kind="gform" — 관리 화면 '출간 전 할 일'도 이 꼴을 읽음) · 받는 사람 줄(gb_to)은 시안에 없어 뺌
    arw_up = '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M7 12.5V1.5M2 6.5l5-5 5 5"/></svg>'
    if worker or gb_id or gf:
        # 구글 폼이면 칸 이름이 그 폼의 칸 번호(entry.…) · data-kind="gform"(main.js가 글 칸만 no-cors로 보냄)
        form_start = ('<form class="gbf gx-pw" data-clarity-mask="true" data-kind="worker" method="post">' if worker
                      else f'<form class="gbf gx-pw" data-clarity-mask="true" data-endpoint="{e(gf["action"])}" data-kind="gform" method="post">' if gf
                      else f'<form class="gbf gx-pw" data-clarity-mask="true" data-endpoint="https://formspree.io/f/{e(gb_id)}" method="post">')
        note = "" if worker else t("gb_note_g" if gf else "gb_note", privacy=priv)
        if worker:
            agreement = e(gb_labels["consent"])
            more = e(gb_labels["privacyMore"])  # 12/17 동원 '자세히로' — 문장에 무슨 동의인지 적혀 있어 링크는 짧게 · 읽어 주기엔 '개인정보 처리방침 자세히'
            short = f'<a href="~R~privacy/#s3" aria-label="{t("gb_privacy")} {more}">{more}</a>'  # 12/18 동원 '자세히를 누르면 내용에 해당하는 부분으로' — 처리방침 맨 위가 아니라 ③ 국외로 옮겨지는 정보(#s3 · 여섯 언어 모두 같은 번호)
            for link in ("({privacy})", "（{privacy}）"):
                agreement = agreement.replace(link, '<span class="gb3-privacy">' + link.replace("{privacy}", short) + "</span>")
        else:
            agreement = t("gb_xfer_agree", privacy=priv)
        card = (form_start
                + f'<div class="gx-pill"><label class="sr" for="gx-t">{t("gb_text")} — {t("gb_text_hint")}</label>'
                + f'<textarea id="gx-t" name="{e(gf["text"]) if gf and not worker else "message"}" maxlength="{GB_MAX}" rows="4" required></textarea>'
                + f'<button type="button" class="gx-go" tabindex="-1" aria-hidden="true">{arw_up}</button>'
                + f'<div class="gx-bar"><p class="cnt" hidden><span>0</span> / {gb_max_txt(lang)}</p></div>'  # 글자 수 — main.js가 켜고 셈(자바스크립트가 없으면 숨김)
                + '<svg class="gx-ring" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="26"/></svg></div>'
                + '<input class="hp" type="text" name="_gotcha" tabindex="-1" autocomplete="off" aria-hidden="true">'
                + '<div class="gx-fine">'
                + (f'<p class="gbn">{note}</p>' if note else "")
                # 국외 이전 별도 동의(11/18 밤 — 어드민 세션 law.go.kr 원문: 제28조의8 ①3은 '계약의 체결 및 이행을 위하여'라 방명록엔 안 맞을 여지 → 동원 버튼 '별도 동의 체크칸 (권장)' · ①1)
                # 11/2 'B 안내 한 줄'(체크 없음)을 이 한 칸만 되돌림 — 싣기 · 저작권은 안내 한 줄 그대로 · 보내지는 칸이 아님(구글 폼엔 글 칸만) · 안 고르면 main.js가 안내
                + f'<label class="agree gba"><input type="checkbox" name="xfer" required><span>{agreement}</span></label>'
                + f'<button class="send" type="submit"{" disabled" if worker else ""}>{t("gb_send")}</button></div>'  # 읽기 · Tab · 화면 순서 모두 동의 뒤 남기기
                + '<div class="gx-feedback"><p class="msg" role="status"></p>'
                + ('<div class="gb3-challenge"></div>' if worker else "") + '</div>'
                + '<button type="button" class="gx-again" hidden></button></form>')
    else:  # 받는 곳이 없으면 쓰는 칸 대신 '곧 열립니다'
        card = f'<div class="gx-pw"><p class="when">{t("gb_soon")}</p></div>'
    # 화면 상태(data-mode): empty 실린 글 0편 — 가운데 한 줄 + 알약 / read 한 편씩 넘김 / end 다 읽은 뒤 먹 화면 + 알약(main.js가 바꿈) · data-one: 1편이면 화살표 · 더미 · n / N 숨김(권장안)
    arw = lambda d: f'<svg viewBox="0 0 44 14" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><path d="{d}"/></svg>'  # noqa: E731
    deck = ('<div class="gx-deckwrap" id="all" role="region" aria-label="' + t("gb_deck") + '">'
            '<div class="gx-deck" id="recent"><div class="gx-under"></div><div class="gx-under"></div><div class="gx-under"></div><div class="gx-under"></div><div class="gx-sheets" aria-live="polite"></div></div>'
            f'<div class="gx-ctrl"><button type="button" class="gx-arw gx-prev" aria-label="{t("gb_prev")}">{arw("M43 7H1.5M7.5 1 1.5 7l6 6")}</button>'
            f'<div class="gx-mid"><p class="gx-count"><b>{len(gbook)}</b> / <span>{len(gbook)}</span></p><div class="gx-segs" role="group" aria-label="{t("gb_jump")}"></div>'
            f'<p class="gx-hint"><span class="gx-kb">{t("gb_hint_kb")} · </span>{t("gb_hint_swipe")}</p></div>'
            f'<button type="button" class="gx-arw gx-next" aria-label="{t("gb_next")}">{arw("M1 7h41.5M36.5 1l6 6-6 6")}</button></div>'
            f'<button type="button" class="gx-skip">{t("mm_write")} <span aria-hidden="true">→</span></button></div>') if gbook else ""
    invite = (f'<section class="gx-inv" id="write" aria-label="{t("gb_write")}"><div class="gx-msg"><p class="gx-ask">{t("gb_ask") if worker or gbook else t("gb_empty")}</p>'
              f'<p class="gx-done" role="status" tabindex="-1"></p></div>{card}<div class="gx-wait"></div></section>')
    guest = f'<div class="gx-stage" data-clarity-mask="true">{"" if worker else deck}{invite}</div>{"" if worker else body}'
    book_guest = ""
    if worker:
        book_guest = (SRC / "guestbook-book.html").read_text(encoding="utf-8").format(
            **{k: e(v) for k, v in gb_labels.items()}, worker=e(worker[0]), sitekey=e(worker[1]))
    # 바닥글 아래 띠 오른쪽은 고야드 문구 그대로 'Copyright © 2026 남동원. All rights reserved'(11/2 동원 "이런 느낌으로 바꿔" — site.json copyright) ·
    # 판권면(10/24 A)에서 이어 온 고친 날 · 판 · 쇄 줄은 이때 뺌(쇄를 세던 printing_no도 함께 — 되살릴 땐 git 기록 56579fb). 다시 쓰기 안내(note)는 안내 단에
    co = S["colophon"]
    # 화면 밝게 · 어둡게 · 시스템(10/26 A 먹 종이) — 판권면 줄, 처음은 밝게 · 누르면 main.js가 이 기기에 기억
    # 글자 대신 그림(10/28 B 선 그림 — 이름은 읽기 프로그램 · 마우스를 올리면 보이는 말로)
    thm = "".join(f'<button type="button" data-th="{k}" aria-pressed="{"true" if k == "light" else "false"}" aria-label="{e(x)}" title="{e(x)}">{THEME_ICONS[k]}</button>'
                    for k, x in zip(("system", "light", "dark"), L["theme_opts"].split("|")))
    def lang_item(x):  # 판권면 '언어' 줄 한 칸 — 지금 판은 글자(aria-current) · 다른 판은 같은 쪽 그 판으로(~L:말~) · 앞에 국기(11/10)
        nm = f'<span class="ln">{FLAG_ICON[x]}{LANG_NAME[x]}</span>'
        if x == lang:
            return f'<span aria-current="true">{nm}</span>'
        return f'<a class="lang" href="~L:{x}~" hreflang="{x}" lang="{x}">{nm}</a>'
    # 바닥글 — 고야드 꼴(11/2 동원 "우리 하단 푸터 고야드처럼 바꾸자 벤치마킹해보자 … 이모지 로 링크 타는 방식도 좋고" → 목업 기준/브랜드 시안/푸터시안_v1_A·B.png → "A 고야드 꼴 (권장)"):
    # 네 단(둘러보기 · 시집 · 안내 · 설정) 가운데 정렬 → 이름 표장 → 원 아이콘(인스타그램 · 유튜브 · 연락 · 교보문고) → 맺음 인사 → 아래 띠(왼쪽 언어 · 오른쪽 © · 고친 날 · 판 · 쇄).
    # 판권면(10/24 A)의 기록은 아래 띠 한 줄로 이어 감 · 스크립트가 읽는 이름(.colo · .thm · .mot · .lang · .cz-open)은 그대로 · 쪽 주소는 ~R~(page()가 그 판 맨 위로 채움)
    def fli(href, label, extra=""):  # 단 안 한 줄 링크 — 여는 부호로 시작하면 내어 걺(.hgs — 11/15)
        hg = ' class="hgs"' if label[:1] in "『「" else ""
        return f'<li{hg}><a href="{href}"{extra}>{label}</a></li>'
    nav_li = "".join(fli(f"~R~{p}", e(x)) for p, x in (("", L["nav"][0]), ("book/", L["nav"][1]), ("photo/", L["nav"][2]), ("video/", L["nav"][3]), ("music/", L["nav"][7]), ("rococo/", L["nav"][6]), ("guestbook/", L["nav"][5]), ("contact/", L["nav_cta"])))
    # 11/21 링크 쪽지 — 메가 메뉴에 칸이 없는 바닥글 링크(연락하기 · 처리방침 · 쿠키 설정 · 교보문고)는 data-lp 한 줄(ui.json lp_…)을 main.js가 읽음 · data-lp-pg면 그 메뉴 칸 그림(교보 → 시집 표지)
    nav_li = nav_li.replace('<a href="~R~contact/">', f'<a href="~R~contact/" data-lp="{t("lp_contact")}">', 1)
    book_li = (fli("~R~book/#toc", e(book["toc"]["label"]))
               + fli(e(book["buy_url"]), f'{e(book["store_label"])} ↗', f' target="_blank" rel="noopener"{gcc("판권면")} data-lp="{t("og_book_desc")}" data-lp-pg="book"'))
    info_li = ((fli("~R~privacy/", t("gb_privacy"), f' data-lp="{t("lp_privacy")}"') if (CONTENT / "privacy.json").exists() else "")
               + (f'<li><button type="button" data-lp="{t("lp_cookie")}" class="cz-open">{t("cz_open")}</button></li>' if ga else "")  # GA4를 켰을 때만 '쿠키 설정'(동의 관리 창 다시 열기 — consent.js)
               )  # 안내 단 작은 글 두 줄('글과 사진을 가져다 쓰려면…' · '광고 · 저절로 재생되는…')은 뺌(11/3 동원 '이거 지우자') — 처리방침 · 쿠키 설정 두 줄만
    # 설정 — 화면 밝게 · 어둡게 · 시스템(10/26 A · 10/28 선 그림) · 움직임 줄이기(11/1 밤 명품 제안 ⑥ 'A 스위치')
    ctl = (f'<dl class="ctl"><dt class="thm">{t("theme")}</dt><dd class="thm"><div role="group" aria-label="{t("theme")}">{thm}</div></dd>'
           f'<dt class="mot">{t("motion")}</dt><dd class="mot"><label><input type="checkbox" role="switch" aria-label="{t("motion_aria")}"></label></dd>'  # 스위치만(11/6 동원 "끔 - 기기 설정을 따름 이런 설명 없어도 되잖아" · "줄이기도 없어도 되지") — 이름은 화면 읽기(aria-label)에만
           # 글자(11/3 '다정한 UX' ④ A) — 보통 · 크게 · 더 크게, 단추 글자도 세 크기 · 화면 줄과 같은 꼴(고른 것 먹 + 밑줄)
           f'<dt class="thm">{t("fs")}</dt><dd class="thm fsz"><div role="group" aria-label="{t("fs")}">'
           + "".join(f'<button type="button" data-fs="{v}" aria-pressed="{str(v == "m").lower()}" aria-label="{t("fs_" + v)}" title="{t("fs_" + v)}"><span>{t("fs_g")}</span></button>' for v in ("m", "l", "xl"))
           + '</div></dd>'
           # 12/17 동원 '마우스 넣기' — 사이트 점 / 기본 화살표(마우스 있는 기기만 보임) · '설정 처음대로 좋다'
           f'<dt class="thm msp">{t("pointer")}</dt><dd class="thm msp"><div role="group" aria-label="{t("pointer")}">'
           + "".join(f'<button type="button" data-cur="{k}" aria-pressed="{str(k == "dot").lower()}" aria-label="{e(x)}" title="{e(x)}">{PTR_ICONS[k]}</button>'
                     for k, x in zip(("dot", "system"), L["pointer_opts"].split("|")))
           + f'</div></dd><dt class="thm msp"></dt><dd class="thm msp"><button type="button" class="rst-b ksh-b" aria-haspopup="dialog">{e(L["js"]["kb_title"])}</button></dd><dt class="thm rst"></dt><dd class="thm rst"><button type="button" class="rst-b">{t("set_reset")}</button></dd></dl>')  # 묶음 이름(role=group)은 dd 안쪽 div에 — dd에 role을 주면 dl에 둘 수 없는 칸이 됨(11/3 Lighthouse 접근성 · axe definition-list)
    ext = ' target="_blank" rel="noopener"'
    # 메뉴 펼침(11/15 동원 무인양품 캡처 "gnb 마우스 오버하면 저렇게 아래로 간단한 설명 나오는 거 너무 좋은 거 같은데" → 목업 기준/브랜드 시안/메뉴펼침시안_v1 → "b로 가자"):
    # 넓은 창 · 마우스 기기에서 맨 위 메뉴에 0.15초 머물면 띠 아래로 칸 — 설명 한 줄 + 진짜 사진 카드(이름 아래) · 사진 없는 곳은 줄 친 엽서 · 차례는 1부 첫 여섯 편 제목.
    # 띠 밖(</header> 뒤)에 둠(띠의 backdrop-filter가 안쪽 fixed를 가둠 — 휴대폰 메뉴와 같은 까닭) · 닫혀 있을 땐 inert + aria-hidden(키보드 · 읽기 도구는 메뉴 링크 그대로) ·
    # 사진은 data-src — 처음 열 때만 받음(쪽마다 쓸데없이 받지 않게) · 움직임은 main.js · 꾸밈은 style.css .mm
    # 메뉴 펼침 칸 — content/menu.json이 틀(11/18 동원 "번갈아가면서 … 미리 틀 … 까먹지 않게" → "틀은 원고에, 빈 칸은 숨김 (권장)")
    # 소개 4 · 시집 4 · 인스타그램 4 · 유튜브 4 · 음악 3 · 로코코 4 · 방명록 3(11/18 동원 "최대 4개 … 최소는 3개") — show: false 칸은 그리지 않음 · 보이는 칸이 하나면 그 메뉴의 solo 한 줄
    # 카드 위 멘트(11/17 토스 짜임 — 이어 읽으면 한 문장, 끝은 이름) · 위 설명 줄은 화면 읽기용(.sr)으로만 한 번 · 바깥 링크(교보문고)는 카드 아래
    # 설명 줄(mm_d_*)은 찾기 결과 그림 옆 한 줄(sr_th)에서 그대로 씀
    MENU = load("menu.json")
    ch_nm = (ch.get(lang, {}).get("name") if lang != "ko" else None) or ch.get("name", "")
    walls = [wsrc(psrc(p_)) for p_ in PH["items"][:8]]
    wall_first = walls[:1]
    # 자를 때 중심점(11/19 어드민 칸 보강 focus · thumb_focus · cover_focus — 칸 정의 v1 4 · 7절 5): 그림 주소 → object-position(정사각 · 16:9로 잘리는 자리만 — 메뉴 카드 · 찾기 그림 · 썸네일 · 표지)
    up_raw = videos.get("upcoming") or {}
    mu_alb = sorted(MU.get("albums", []), key=lambda a_: a_.get("date", ""), reverse=True)
    img_focus = {w_: p_.get("focus") for w_, p_ in zip(walls, PH["items"][:8]) if p_.get("focus")}
    if up_raw.get("thumb_focus"):
        img_focus[f"{P}assets/img/next.jpg"] = up_raw["thumb_focus"]
    if mu_cover and mu_alb and mu_alb[0].get("cover_focus") and mu_cover.endswith(str(mu_alb[0].get("cover") or "~")):
        img_focus[mu_cover] = mu_alb[0]["cover_focus"]
    xs_menu = sorted((strip_key(c_), i_, k_, c_["hex"], f_) for i_, p_ in enumerate(PH["items"]) for k_, f_ in enumerate([psrc(p_), *p_.get("kids", [])]) for c_ in [item_color(p_, k_, f_)])
    fmt = dict(name=e(S["name"]), ch=e(ch_nm), poem=poem_t, xs_n=len(xs_menu))

    def mtext(v, where):
        if isinstance(v, str) and v.startswith("ui:"):
            return e(L[v[3:]]).format(**fmt).replace(" ↓", "")
        if v == "@toc_label":
            return e(book["toc"]["label"])
        if v == "@rc_oneliner":
            return rc_t("oneliner")
        if isinstance(v, str) and v.startswith("@rc_feat:"):  # 로코코 페이지 세 기능 제목(rococo.json features — 말마다 있음)
            fs_ = RC.get("features") or []
            f_ = fs_[int(v[9:])].get("title", {}) if int(v[9:]) < len(fs_) else {}  # rococo.json이 없거나 기능이 모자라면 빈 이름(시험 견본 빌드 · 11/18 arttest 멈춤)
            return e(f_.get(lang) or f_.get("en") or f_.get("ko", ""))
        if isinstance(v, str) and v.startswith("@nav:"):
            return e(L["nav"][int(v[5:])])
        if isinstance(v, dict):
            if lang not in v:
                print(f"알림: content/menu.json {where} — {lang} 글이 없어 한국어로 그림(보이는 칸이면 다른 말 칸을 채울 것)")
            return e(v.get(lang) or v.get("ko", "")).format(**fmt)
        return e(v).format(**fmt)

    def mlines(v):
        if v == "@years":
            return list(dict.fromkeys(r["year"] for r in row_lang(tb["years"]["items"], lang) if r["text"]))  # 같은 해는 한 번 · 모두(12/13 — 앞 여섯만 읽어 '1995 — 2024'로 보였음)
        if v == "@faq":
            return [plain(x["q"]) for x in (S["contact"].get("faq") or [])][:4]
        if v == "@toc6":
            return [x["title"] for x in book["toc"]["parts"][0]["items"][:6]]
        return list(v or [])

    def mimg(v):
        if not v:
            return None
        if v.startswith("@wall"):
            i_ = int(v[5:])
            return walls[i_] if i_ < len(walls) else None
        if v == "@mu_cover":
            return mu_cover
        if v.startswith("img/stills/"):  # 영상 스틸은 빌드가 쪽을 그린 뒤 만듦(videos.json upcoming.stills 차례 = 1.jpg …) — 원본 목록에 그 번호가 있을 때만
            n_ = int(Path(v).stem) if Path(v).stem.isdigit() else 0
            return f"{P}assets/{v}" if 0 < n_ <= len((videos.get("upcoming") or {}).get("stills", [])) else None
        return f"{P}assets/{v}"  # 표지 · 사진 등도 빌드가 뒤에서 만들어 둠(그릴 때는 아직 없을 수 있음)

    def mhref(v):
        return {"@ig": e(iu), "@yt": e(ch.get("url", "")), "@buy": e(book["buy_url"])}.get(v, v)

    def soon_when(d):
        # '준비 중' 칸의 공개 날짜(11/18 동원 UX 넷 시안 ③ '틀만 넣기 · A 꼴 (권장)' — 기준/브랜드 시안/UX넷시안_v1): menu.json 칸의 date "YYYY" · "YYYY-MM" · "YYYY-MM-DD"
        # 날짜가 있고 아직 안 지났으면 배지가 '12월 공개'(빌드한 해와 다르면 '2027년 3월 공개') · 없거나 지났으면 '준비 중' 그대로(지난 날짜가 틀린 말로 남지 않게)
        if not d:
            return t("coming")
        ps = [int(x) for x in str(d).split("-")]
        y, m = ps[0], (ps[1] if len(ps) > 1 else 0)
        end = date(y, 12, 31) if not m else (date(y, m, ps[2]) if len(ps) > 2 else (date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1)))
        if end < build_day():
            return t("coming")
        if not m:
            return t("soon_y", y=y)
        mn = L["months"].split("|")[m - 1]
        return t("soon_m", m=m, mn=mn) if y == build_day().year else t("soon_ym", y=y, m=m, mn=mn)

    def mm_xs(k_, x):
        # 12/8 인스타그램 메뉴 B '넓은 색 띠 하나'(동원 "B 넓은 띠 하나" — 시안 기준/브랜드 시안/인스타메뉴시안_v1/B): 페이지와 같은 색 차례 띠(사진 전부)를 메뉴 폭 한 줄로 ·
        # 처음엔 늘 첫 색(맨 왼쪽) 사진이 펼쳐 있고(12/13 동원) · 마우스가 지나가면 그 자리 띠가 펼침(main.js — 페이지 띠와 같은 셈이라 열린 띠는 늘 마우스 밑) · 사진은 펼칠 때만 받음 ·
        # 아래 줄 오른쪽 '인스타그램에서 더 보기 ↗' — 띠 자체도 누르면 페이지로(마우스 몫 · 키보드 · 읽기 도구는 아래 두 링크)
        kick = mtext(x["k"], "photo xs 멘트")
        cells = []
        for key_, i_, kk_, hx, f in xs_menu:
            im = f'{P}assets/img/photos/wall/{e(Path(f).stem)}-360.webp'
            cells.append(f'<i class="o" style="--c:{hx}"><img data-src="{im}" alt="" width="150" height="206" decoding="async"></i>' if not cells
                         else f'<i style="--c:{hx}" data-im="{im}"></i>')
        return (f'<div class="mm-in" data-pg="{k_}" hidden><p class="sr">{kick}</p><div class="mm-row mm-xr">'
                # 12/13 동원 "인스타그램에서 더보기도 없애고 사진 73장을 색 차례로 늘어놓았어요 이거도 없애" — 위 문장(눈에 보이는 것만 · 읽기 도구용 p.sr는 둠)과 아래 링크를 뺌
                f'<a class="mm-c mm-xc" href="{mhref(x["href"])}" tabindex="-1" aria-hidden="true"><span class="mm-ph mm-xs">{"".join(cells)}</span></a></div></div>')

    def mm_write(k_, pane):
        # 12/8 방명록 메뉴 A '쓰기 칸'(동원 "A 쓰기 칸" — 시안 기준/브랜드 시안/방명록메뉴시안_v1/A): 빈 줄 칸 둘 + '준비 중' 먹 칸 → 방명록 글 칸과 같은 꼴의 둥근 칸 하나(890 폭) ·
        # 누르면 방명록 글 칸으로 가 바로 씀(#write — main.js가 초점) · 아래 줄 약속 한 줄(gb_when — 날짜 없는 말이라 빌드 뒤에도 안 낡음) · 오른쪽 '방명록 →'
        w_ = pane["write"]
        kick = mtext(pane["solo"], "guestbook solo")
        arrow = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg>'
        return (f'<div class="mm-in" data-pg="{k_}" hidden><p class="sr">{kick}</p><div class="mm-row mm-xr">'
                f'<a class="mm-c mm-wc" href="{mhref(w_["href"])}" aria-label="{t("gb_write")}">'  # 12/14 동원 '이거 빼' — 쓰기 칸 위 멘트 없음(화면 읽기용 이름만)
                '<span class="mm-ph mm-wb"><span class="mm-wt"><i aria-hidden="true"></i></span>'  # 12/14 동원 '이거도 빼' — 칸 속 안내 글 없음(깜박이는 커서와 화살표만 · 링크 이름은 aria-label)
                f'<b aria-hidden="true">{arrow}</b></span></a>'
                f'</div></div>')  # 12/13 동원 "방명록 화살표도 없애"

    def mm_wait(k_, key_, href):
        # 12/17 동원 'B안' — 영상 · 곡 · 앱이 아직 없는 동안 유튜브 · 음악 · 로코코 판은 같은 안내만('● 준비 중' · 한 줄 · 그 페이지로) · 나오면 아래 원래 판이 저절로
        line = t(f"sn_{key_}")
        return (f'<div class="mm-in" data-pg="{k_}" hidden><p class="sr">{line}</p><div class="mm-row mm-xr"><a class="mm-c mm-sn" href="{href}">'
                f'<span class="mm-k" aria-hidden="true"><i></i>{t("coming")}</span><span class="mm-n">{line}</span>'
                f'<span class="mm-d">{t(f"sn_{key_}_go")} <span aria-hidden="true">→</span></span></a></div></div>')

    def mm_rc(k_, pane):
        # 12/9 로코코 메뉴 C '앱 화면 다섯'(동원 "C 앱 화면 다섯" — 시안 기준/브랜드 시안/로코코메뉴시안_v1/C): 아이콘 + '준비 중' 먹 칸 셋 → 기능 다섯(rococo.json features)의
        # 실제 앱 화면(사이트에 둔 캡처 shot)을 폰 틀로 · 이름은 기능 제목 · 위 멘트는 줄 전체에 한 줄(로코코 한 줄 소개 — 칸마다 기능 머리말을 달면 이름과 같은 말이 두 번)
        # · 아래 줄 상태 한 줄(준비 중이면 soon_web · 열면 cta) · 오른쪽 '로코코 →'
        s_ = pane["shots"]
        href = mhref(s_["href"])
        out = []
        for f_ in (RC.get("features") or [])[:5]:
            if not f_.get("shot"):
                continue
            out.append(f'<a class="mm-c" href="{href}"><span class="mm-ph mm-rs">'
                       f'<img data-src="{P}assets/img/rococo/{e(f_["shot"])}" alt="" width="120" height="261" decoding="async"></span>'
                       f'<span class="mm-n">{mtext(f_.get("title", ""), "rococo 기능 제목")}</span></a>')
        st_ = rc_t("soon_web") if RC.get("status", "preparing") == "preparing" else rc_t("cta")
        kick = mtext(pane["solo"], "rococo solo")
        return (f'<div class="mm-in" data-pg="{k_}" hidden><p class="sr">{kick}</p><div class="mm-row mm-xr"><div class="mm-r5">{"".join(out)}</div>'
                f'<p class="mm-n mm-xf"><span>{st_}</span></p></div></div>')  # 12/13 동원 "로코코 화살표도 없애"

    def mm_mu(k_, pane):
        # 12/9 음악 메뉴 C '재생 줄'(동원 "C 재생 줄" — 시안 기준/브랜드 시안/음악메뉴시안_v1/C): '준비 중' 먹 칸 둘 + 빈 줄 칸 → 음악 페이지 재생 줄 꼴 한 줄(890 폭) ·
        # 표지(가장 최근 앨범 · 없으면 먹 칸) · 제목(앨범이 있으면 앨범 이름 · 없으면 음악 페이지 제목) · 아래 줄(앨범 해 · 없으면 '첫 앨범을 만들고 있어요') · 재생 원 · 0:00 ── –:––
        # 줄 전체가 음악 페이지로 가는 링크(재생은 페이지에서 — 메뉴에서 소리가 나지 않게) · 곡이 생기면 재생 원이 먹으로
        def tx(v):
            return e(v.get(lang) or v.get("en") or v.get("ko", "")) if isinstance(v, dict) else e(v or "")
        kick = mtext(pane["solo"], "music solo")
        a0 = mu_alb[0] if mu_alb else None
        title = tx(a0.get("title")) if a0 else tx(MU.get("title"))
        sub = e(str(a0.get("date", ""))[:4]) if a0 else tx(MU.get("empty"))
        cov = f'<img data-src="{mu_cover}" alt="" width="56" height="56" decoding="async">' if mu_cover else ""
        on = " on" if mu_items else ""
        return (f'<div class="mm-in" data-pg="{k_}" hidden><p class="sr">{kick}</p><div class="mm-row mm-xr">'  # 12/14 동원 '이거 빼' — 재생 줄 위 멘트 없음(화면 읽기용 이름만)
                f'<a class="mm-c mm-pw{on}" href="{mhref(pane["player"]["href"])}"><span class="mm-ph mm-pl"><span class="mm-pcv">{cov}</span>'
                f'<span class="mm-plt"><b>{title}</b><small>{sub}</small></span><i class="mm-plb" aria-hidden="true"></i>'
                f'<span class="mm-plr" aria-hidden="true">0:00<i></i>–:––</span></span></a>'
                '</div></div>')  # 12/13 동원 "음악 화살표도 없애"

    def mm_vid(k_, pane):
        # 12/9 유튜브 메뉴 A '첫 편 크게'(동원 "A 첫 편 크게" — 시안 기준/브랜드 시안/유튜브메뉴시안_v1/A): 첫 편 공개 전(items 없음)일 때만 —
        # 최신 편 · 장면 모음 · '준비 중' 먹 칸 · 유튜브 네 칸 → 썸네일(next.jpg 366 × 206 · '공개 전 · 지금 편집 중') + 첫 편 줄(영상 페이지 첫 화면과 같은 말 vx_eyebrow · vx_who) ·
        # 아래 줄 '유튜브에서 구독하기 ↗'(채널 한 줄은 12/13 뺌)(영상 페이지와 같은 구독 확인 주소) · 편이 공개되면 menu.json의 옛 네 칸(cards)이 다시 맡음
        u_ = V["upcoming"]
        kinds_ = L["kinds"]
        kind_ = e(kinds_.get(u_.get("kind", ""), u_.get("kind", "")))
        facts_ = " · ".join(e(x) for x in u_.get("facts", []))
        return (f'<div class="mm-in" data-pg="{k_}" hidden><p class="sr">{e(ch["name"])}</p><div class="mm-row mm-xr"><span class="mm-k" aria-hidden="true">{e(ch["name"])}</span>'
                f'<a class="mm-c mm-vw" href="{mhref(pane["hero"]["href"])}"><span class="mm-ph mm-vt"><img data-src="{P}assets/img/next.jpg" alt="" width="366" height="206" decoding="async">'
                f'<b>{t("vx_state_b")} · {t("vx_state")}</b></span><span class="mm-vx"><small>{t("vx_eyebrow", no="001", kind=kind_)}</small>'
                f'<span class="mm-vh">{marked(u_.get("kind", "영화"), u_["title"], lang)}</span><span class="mm-vs">{t("vx_who", creator=e(u_.get("creator", "")), facts=facts_)}</span></span></a>'
                '</div></div>')  # 12/13 동원 "유튜브에서 구독하기도 없애"

    def mm_me(k_, pane):
        # 12/9 소개 메뉴 A '사진 + 한 줄 + 목록'(동원 "A 사진 + 한 줄 + 목록" — 시안 기준/브랜드 시안/소개메뉴시안_v1/A): 글 칸 · 사진 · 연도 목록 · 질문 목록 네 칸 →
        # 사진(190 × 260) · 이름 + 첫 화면 한 줄(tk_about) · 오른쪽 목록 셋(About Me → · 걸어온 길 첫 해 — 끝 해 · 연락하기 →) · 자주 묻는 질문은 12/13 뺌 · 위 멘트는 옛 앞 세 칸 멘트를 이음
        # (이름 아래 '크리에이티브 스튜디오'는 넣지 않음 — 아래 한 줄 끝과 같은 말이라)
        cs = pane["cards"]
        vis = [c_ for c_ in cs if c_.get("show", True)]
        sep = ", " if lang == "ko" else "、" if lang == "ja" else " "
        kick = mtext(pane["kick"], "소개 멘트") if pane.get("kick") else sep.join(mtext(c_.get("k", ""), "소개 멘트") for c_ in vis[:3]).rstrip(", ")  # 한 · 일은 쉼표를 넣어 잇고, 다른 말은 멘트에 든 쉼표 그대로 · 끝 쉼표만 뗌
        yrs = sorted(mlines("@years"))  # 첫 해 — 끝 해
        arr = '<span aria-hidden="true">→</span>'
        rows = [(vis[1], arr), (vis[2], f"{yrs[0]} — {yrs[-1]}" if yrs else arr)] + [(c_, arr) for c_ in cs if c_.get("n") == "ui:nav_cta"][:1]
        lis = "".join(f'<li><a href="{mhref(c_["href"])}">{mtext(c_["n"], "소개 목록")}<span>{m_}</span></a></li>' for c_, m_ in rows)
        return (f'<div class="mm-in" data-pg="{k_}" hidden><p class="sr">{kick}</p><div class="mm-row mm-xr"><span class="mm-k" aria-hidden="true">{kick}</span><div class="mm-ab">'
                f'<a class="mm-c mm-abp" href="{mhref(vis[1]["href"])}" tabindex="-1" aria-hidden="true"><span class="mm-ph"><img data-src="{mimg(pane["about"]["photo"])}" alt="" width="190" height="260" decoding="async"></span></a>'
                f'<div class="mm-n mm-abt"><span class="mm-abh">{e(S["name"])}</span><span class="mm-abs">{t("tk_about", city=t("tk_city"))}</span></div>'
                f'<ul class="mm-n mm-abl">{lis}</ul></div></div></div>')

    def mm_pane(k_, pane):
        if k_ in ("video", "music", "rococo") and page_soon(site, k_):  # '준비 중'이면 메뉴 판도 안내만(B안)
            return mm_wait(k_, k_, f"~R~{k_}/")
        if pane.get("xs"):
            return mm_xs(k_, pane["xs"])
        if pane.get("write"):
            return mm_write(k_, pane)
        if pane.get("shots"):
            return mm_rc(k_, pane)
        if pane.get("player"):
            return mm_mu(k_, pane)
        if pane.get("about"):
            return mm_me(k_, pane)
        if pane.get("hero") and not V["items"] and V["upcoming"].get("title"):
            return mm_vid(k_, pane)
        cards = [c_ for c_ in pane["cards"] if c_.get("show", True)]
        kicks = ([mtext(pane["solo"], f"{k_ or '소개'} solo")] if len(cards) == 1 and pane.get("solo")
                 else [mtext(c_.get("k", ""), f"{k_ or '소개'} 멘트") for c_ in cards])
        out = []
        for c_, kk in zip(cards, kicks):
            href = mhref(c_["href"])
            label = mtext(c_["n"], f"{k_ or '소개'} 칸 이름") + (" ↗" if c_.get("arrow") else "")
            img, fit = mimg(c_.get("img")), c_.get("fit", "img")
            if fit == "soon":  # 아직 내용이 없는 칸(11/18 동원 "미리 만들어 놓으라고 했잖아 5 4 5 4") — 먹 칸 + 음악 표지와 같은 '● 준비 중' 배지
                ph = f'<span class="mm-ph mm-soon"><b><i aria-hidden="true"></i>{soon_when(c_.get("date"))}</b></span>'
            elif fit == "tc":
                ph = '<span class="mm-ph mm-tc">' + "".join(f"<i>{e(x)}</i>" for x in mlines(c_.get("lines"))) + "</span>"
            elif img and fit in ("img", "ct"):
                ph = f'<span class="mm-ph{" mm-ct" if fit == "ct" else ""}"><img data-src="{img}" alt="" width="206" height="206" decoding="async"{focus_style(img_focus.get(img))}></span>'
            elif img:  # 엽서 꼴이지만 그림이 있으면(음악 첫 표지) 그림으로
                ph = f'<span class="mm-ph"><img data-src="{img}" alt="" width="206" height="206" decoding="async"{focus_style(img_focus.get(img))}></span>'
            else:
                ph = '<span class="mm-ph mm-pc"></span>'
            tgt = ' target="_blank" rel="noopener"' if href.startswith("http") else ""
            hg = " hgs" if label[:1] in "『「" else ""
            top = f'<span class="mm-k" aria-hidden="true">{kk}</span>' if kk else ""  # 윗줄이 없는 판은 자리도 없음(12/17 시집 판)
            out.append(f'<a class="mm-c" href="{href}"{tgt}>{top}{ph}<span class="mm-n{hg}">{label}</span></a>')
        link = (f'<p class="mm-d"><a class="mm-l" href="{mhref(pane["link"])}" target="_blank" rel="noopener">{e(book["store_label"])} ↗</a></p>'
                if pane.get("link") == "@buy" else "")
        said = f'<p class="sr">{" ".join(kicks)}</p>' if any(kicks) else ""
        return f'<div class="mm-in" data-pg="{k_}" hidden>{said}<div class="mm-row">{"".join(out)}</div>{link}</div>'
    mega = ('<div class="mm" id="mm" role="region" aria-label="' + t("mm_label") + '" aria-hidden="true" inert>'
            + "".join(mm_pane(k_, MENU["panes"][k_]) for k_ in ("", "book", "photo", "video", "music", "rococo", "guestbook") if k_ in MENU["panes"])
            + '</div>')
    fnm = dict(zip(("ig", "yt", "mail", "book"), t("ficon_names").split("|")))  # 11/18 아이콘 아래 작은 이름(읽기 도구는 aria-label을 읽으니 aria-hidden)
    # 언어(10/31 동원 "언어 설정 하단 푸터로 빼" · 11/1 세 판 '한국어 · English · 日本語') — 아래 띠 왼쪽: 지금 판은 먹 글자 · 다른 판은 그 쪽의 같은 자리로(~L:말~)
    # 11/9 네 개 나열 → '🌐 KO ▾' 하나 + 위로 펼침(동원 레퍼런스 그림 · 목업 기준/브랜드 시안/푸터언어고르기시안_v1 → "A 지구본 (권장)") · 펼친 목록엔 국기(11/10 동원 — 위 FLAG_ICON)
    # <details>라 스크립트 없이도 열림(처리방침 · 404처럼 main.js 없는 쪽도 같음) · 바깥 누름 · Esc로 닫기는 main.js · 고른 판의 ✓는 CSS(글자에 섞지 않음)
    # 11/20 동원 — 현재 언어부터. 12/16 동원 — 바닥글은 메뉴와 같은 말 이름.
    lang_items = "".join(f"<li>{lang_item(x)}</li>" for x in [lang] + [y for y in LANGS if y != lang])

    def language_picker(label, classes, icon=""):
        return (f'<details class="{classes}"><summary><span class="sr">{t("lng_pick")}: </span>'
                f'{icon}<span lang="{lang}">{label}</span>{CARET_ICON}</summary><ul>{lang_items}</ul></details>')

    # 12/17 바닥글 언어: 휴대폰은 말 이름(모바일 통합 시안), 768px 이상은 운영처럼 KOR 세 글자(시안 "768px 이상은 약자 그대로")
    langs = language_picker(f'<span class="ls-n">{LANG_NAME[lang]}</span><span class="ls-s">{LANG3[lang]}</span>', "lsw", GLOBE_ICON)
    # 12/8 푸터 F '먹 바탕 빈 화면'(동원 "일단 F로 해봐봐" — 시안 기준/브랜드 시안/푸터시안_v3/F_먹바탕 · 이솝 꼴): 짙은 바탕 #252525 · 아이보리 글자 ·
    # 한 화면 높이 한가운데 NAMDONGWON.COM(표장 글꼴 · 들어오면 자간이 모이며 나타남) + 바닥 한 줄(저작권 | 둘러보기 8 | 안내 …… 아이콘 셋 | 설정 ∧ | 언어 ∧).
    # 동원 12/8 "왜 계속 시집을 강조하는 거야 … 남동원의 페이지라는 것만" → '시집' 단 · 교보문고 아이콘 · 가운데 표장 줄은 뺌. 설정(.ctl — .thm · .mot · .fsz)과 언어(.lsw) · 쿠키 설정(.cz-open)은
    # main.js · 시험이 읽는 이름 그대로 두고 자리만 옮김 — 설정은 '설정 ∧'를 누르면 바닥 줄 위로 펼침
    icons = "".join(f'<li><a href="{h}" aria-label="{a}"{x}>{FOOT_ICONS[k]}<span class="fnm" aria-hidden="true">{e(fnm[k])}</span></a></li>' for k, h, a, x in (
        ("ig", e(iu), e(L["ficon_names"].split("|")[0]), ext), ("yt", e(ch.get("url", "")), e(L["nav"][3]), ext), ("mail", "~R~contact/", L["nav_cta"], "")))
    dom = e(urlparse(base).netloc or base).upper()
    dom_html = dom.replace(".", '<span class="dot">.</span>')
    colo = (f'<div class="colo ff"><div class="ff-nmw"><a class="ff-nm" href="#" aria-label="{dom} — {t("totop")}">{dom_html}</a></div>'
            f'<div class="ff-bot"><div class="ff-fold" id="ff-set"><div><div class="ff-setrow">{ctl}</div></div></div>'
            f'<div class="ff-line"><div class="ff-side ff-l"><p class="cp">{e(S["copyright"])}</p><span class="ff-vr" aria-hidden="true"></span>'
            f'<nav aria-label="{t("foot_pages")}"><ul class="ff-lks">{nav_li}</ul></nav><span class="ff-vr" aria-hidden="true"></span>'
            f'<nav aria-label="{t("foot_info")}"><ul class="ff-lks">{info_li}</ul></nav></div>'
            f'<div class="ff-side ff-r"><ul class="ficons">{icons}</ul><span class="ff-vr" aria-hidden="true"></span>'
            f'<button type="button" class="ff-st" aria-expanded="false" aria-controls="ff-set">{t("foot_settings")}<span class="ff-chev" aria-hidden="true"></span></button>'
            f'<span class="ff-vr" aria-hidden="true"></span><div class="lng">{langs}</div></div></div></div></div>')
    FOOT[lang] = colo  # 처리방침 · 404 쪽도 같은 푸터(12/8 — 전엔 두 쪽에 푸터가 없었음)

    secs = ("me", "poem", "photo", "video", "contact", "guestbook", "rococo", "music")  # 음악(11/17)은 ui.json nav 여덟째  # 로코코(11/15)는 ui.json nav 일곱째 — 앞 여섯 차례는 그대로  # 방명록(11/2)은 ui.json nav 여섯째 낱말 — 앞 다섯 차례는 그대로
    navname = dict(zip(secs, L["nav"]))  # 낱말은 ui.json nav 그대로(찾기 칸 이름도 이 차례로 씀)
    others = [x for x in LANGS if x != lang]  # 다른 판 — og:locale:alternate · hreflang · 언어 줄
    # 맨 위 띠는 쪽마다 page()가 만듦(10/31 쪽 나누기 — 메뉴가 칸 자리 #… 대신 쪽 주소)
    preload = ("".join(f'<link rel="preload" href="{P}assets/fonts/{f}" as="font" type="font/woff2" crossorigin>\n' for f in
                       ((EN_FIRST, "ndw-sans-light-first.woff2", "ndw-sans-semibold-first.woff2") if lat
                        else () if ru else (JA_LIGHT_ONLY, *JA_FIRST) if tr_ else ("bon-myeongjo-light.woff2", *FIRST)) + (LOGO_FONT[0],)))  # 맨 위 줄 표장(2.5KB · 11/19 0시) — 늦게 오면 맥 Didot(가늘게)에서 바뀌어 보여 모든 판에서 미리  # 러시아어판(11/6)은 첫 화면 작은 판 없이(러시아어 글꼴 한 벌)  # 일본어판(11/1)은 일본어 첫 화면 작은 판
    # 첫 화면 작은 판만 미리 받음(한국어 10/27 B · 영어 10/27 점검 — 영어 첫 화면은 본명조를 한 자도 안 그리는데 통째 판을 받아 문이 늦었음). 작은 고딕 판(PTDF)은 ASCII를 늘 담아 영어 첫 화면에도 씀
    # 시 아래 출처 줄은 시집 제목 · 쪽수(10/27 동원 "탁본 - 61쪽 이런식으로 쓰는 게 아니라 문을 열고 나오면 살아 있는 것들로 가득 차 있다 - 61쪽") — 제목은 표지 줄 나눔 자리에서만 갈리고,
    # 쪽수는 제목 끝 토막 안에 붙여 함께 넘어감(토막 밖에 두면 영어 390에서 'Living Things' / ', pages 61–62'로 갈렸음). 영어는 기울임을 제목에만
    head, _, tail = t("pgno", book="\0", pages=e(S["poem"]["pages"]).replace(" ", NB)).partition("\0")
    bt = e(book["title"])
    if lat and bt in SPLIT:
        a, z = SPLIT[bt]
        ptitle = f'<span class="tt"><i><span class="tt">{a}</span></i> <span class="tt"><i>{z}</i>{tail}</span></span>'
    else:
        ptitle = tt(bt, not lat, tail, q=RQ if ru else None)
    pgno = head + ptitle + (f'<br>{t("translated")}' if L["translated"] and pair else "")  # 일본어판 「韓国語からの翻訳」도 같은 자리(번역이 있을 때만)
    note = f'<p class="note">{t("ship_note")}</p>' if L["ship_note"] else ""
    # 만든 사람 한 줄(10/28 동원 '모두 직접 했어' — 일본 디테일 보고서 ⑨, 書肆侃侃房 · 港の人가 장정까지 역할어로 적는 방식) — 책 카드 사양 아래, 이름은 한 덩어리
    credit_txt = keep(book["credit"]).replace(e(S["name"]), e(S["name"]).replace(" ", NB)) if book.get("credit") else ""
    credit = f'<small class="bcr">{credit_txt}</small>' if credit_txt else ""
    # 책 카드 박물관 라벨(10/29 동원 'A 라벨은 책 카드로' — 새 눈 비평 고침 2): 휴대폰은 첫 화면 라벨이 여기로 — 작품은 카드 제목이, 소장처는 사기 단추가 맡아
    # 지은이(만든 사람 줄 그대로) · 사양 · (이달의 한 줄) · 재료만. 제목 아래 사양 · 만든 사람 두 줄(small)은 컴퓨터 · 태블릿에서만 보임(그쪽은 첫 화면 라벨이 그대로)
    plab = (f'<dl class="plab"><div><dt>{t("ex_author")}</dt><dd>{e(S["name"])}</dd></div>'
            + "".join(f'<div><dt>{e(r["k"])}</dt><dd>{keep(r["v"])}</dd></div>' for r in book["colophon"]) + '\x00MONTH\x00'  # 사양 → 판권면처럼 판 · 꼴 · 펴낸 곳 · ISBN(11/4 동원 'B 판권면처럼 칸 나눔' — 판권문장시안_v1 · Nieves · 七月堂 · 사실은 교보 상품 쪽 제작사양 그대로)
            f'<div><dt>{t("ex_medium")}</dt><dd>{medium}</dd></div></dl>')
    # 시집 소개 · 차례(10/25 A 아래로 이어 쌓기) — 책 카드 다음에 머리 두 줄 → 소개 한 단락 → 차례(「탁본」 줄만 먹)
    # 글은 교보에 올린 최종본 그대로. 영어판은 옮긴 제목 곁에 한국어 원제를 작게(「탁본」 대역과 같은 방식)
    bi, toc, toc_ko = book["intro"], book["toc"], site["book"]["toc"]  # 차례 줄은 {title, page, en: {title}}(10/25 원고 옮기기 — 한 · 영이 한 줄에)
    ko_tag = ' lang="ko"'

    # 차례에서 열기(10/25 ④ C): 달마다 시 한 편 — 그달 줄은 먹으로 바뀌고 아래에 한 행이 열림, 지난달 줄은 먹으로 남음(차례가 자람).
    # book.monthly는 빌드한 달까지만 열림(출간 소식과 같은 날짜 규칙). 영어판은 옮긴 행 아래에 한국어 원문을 작게
    day = build_day()
    titles = {r["title"] for p in toc_ko["parts"] for r in p["items"]} | {r["title"] for r in toc_ko["tail"]}
    mk = tb["monthly"]["items"]
    for m in mk:
        if m["title"] not in titles:
            raise SystemExit(f"이달의 한 줄 제목이 차례에 없음: {m['title']} (content/monthly.json)")
        if not (m.get("en") or {}).get("lines"):  # 이달의 한 줄은 영어 꼭(설계서 ②)
            raise SystemExit(f"이달의 한 줄 영어가 비어 있음: {m['title']} (content/monthly.json)")
    opened = sorted((row_lang(m, lang) for m in mk if m["month"] <= day.strftime("%Y-%m")), key=lambda m: m["month"])
    mo, cur = {m["title"]: m for m in opened}, (opened[-1]["title"] if opened else None)
    month_ko = {m["title"]: row_lang(m, "ko") for m in mk}

    tn = [0]
    month_row = [""]  # 첫 화면 라벨의 '이달의 한 줄' 줄 — 그달 줄이 열렸을 때만(toc_li가 채움)

    def toc_li(row, ko_row, part=None):
        tn[0] += 1  # 차례 줄마다 id(t1, t2 …) — 찾기 결과가 그 줄로 감
        ix["toc"].append((tg["toc"], row["title"] + (f' · {ko_row["title"]}' if tr_ else ""),
                          L["search_toc_where"].format(part=part, page=row["page"]) if part else L["search_page"].format(page=row["page"]), f"#t{tn[0]}"))
        m = mo.get(ko_row["title"])
        cls = "mo" if m and ko_row["title"] == cur else ("mo past" if m else "")
        ko = f' <small{ko_tag}>{e(ko_row["title"])}</small>' if tr_ else ""
        attr = f' id="t{tn[0]}"' + (f' class="{cls}"' if cls else "")
        # 12/13 동원 "그냥 시의 제목만 나열되면" → 'A안 네 단' — 제목만(쪽수 · 점선 · 달 표시 없음)
        return f'<li{attr}><span class="bx-t">{e(row["title"])}{ko}</span></li>'

    def part(p, kp):
        lis = "".join(toc_li(r, k, p["name"]) for r, k in zip(p["items"], kp["items"]))
        return f'<section class="bx-part" aria-label="{e(p["name"])}"><h3>{e(p["name"])}</h3><ol>{lis}</ol></section>'
    parts = "".join(part(p, kp) for p, kp in zip(toc["parts"], toc_ko["parts"]))
    tail_lis = "".join(toc_li(r, k) for r, k in zip(toc["tail"], toc_ko["tail"]))
    n_poems = sum(len(p["items"]) for p in toc["parts"])
    pp_total = int(re.search(r"\d+", site["book"]["spec"]).group(0))  # 쪽 수는 한국어 사양 첫 숫자(110쪽)
    # 「탁본」 읽기 화면의 머리 · 첫 면 · 끝 면 글(D 메모 '진짜 데이터만' — 차례에서 셈): '3부 · 61–62쪽' · '3부의 첫 편' · 끝 면 두 문장
    raw = lambda k, **kw: L[k].format(**kw)  # noqa: E731 — 데이터 속성에 넣을 글(한 번만 이스케이프)
    pi_ = next(i for i, kp in enumerate(toc_ko["parts"]) if any(k["title"] == site["poem"]["title"] for k in kp["items"]))
    pno_ = [k["title"] for k in toc_ko["parts"][pi_]["items"]].index(site["poem"]["title"]) + 1
    poem_part, last_ = toc["parts"][pi_]["name"], toc["parts"][pi_]["items"][-1]
    qt = (lambda s: f"“{s}”") if en else (lambda s: f"«{NNB}{s}{NNB}»") if fr else (lambda s: f"«{s}»") if (ru or es) else (lambda s: f"「{s}」")  # noqa: E731
    jo = lambda s, a, b: a if (ord(s[-1]) - 0xAC00) % 28 else b  # noqa: E731 — 받침이 있으면 a(은 · 이) · 없으면 b(는 · 가)
    ptn = S["poem"]["title"]
    poem_pages = f'{poem_part} · {S["poem"]["pages"]}'
    poem_first = raw("bx_first" if pno_ == 1 else "bx_nth", part=poem_part, n=pno_)
    poem_end1 = raw("bx_end1" if pno_ == 1 else "bx_end1n", poem=qt(ptn), part=poem_part, n=pno_, jo=jo(ptn, "은", "는") if lang == "ko" else "")
    poem_end2 = raw("bx_end2", part=poem_part, last=qt(last_["title"]), page=last_["page"], n=len(toc["parts"][pi_]["items"]), jo=jo(poem_part, "은", "는") if lang == "ko" else "")
    rail = "".join(f'<li><button type="button" data-part="{i}"><span>{e(p["name"])}</span></button></li>' for i, p in enumerate(toc["parts"]))
    # A의 덮는 판(손잡이 선 · 「차례」 · 4부 · 60편) = D 고정 구간의 머리 — 첫 화면 아래에 살짝 보이다가 올라와 덮고, 그대로 붙어 가로 넘김(세로 스크롤 → 부마다 머묾 + 넘김)
    bx_toc = (f'<section id="toc" class="bx-toc" aria-labelledby="toc-t"><h2 id="toc-t" class="toc-h">{e(toc["label"])}</h2>'
              f'<div class="toc4">{parts}</div><ul class="toc-tail">{tail_lis}</ul></section>')  # 12/13 'A안 네 단' — 네 부가 한 화면(옆 넘김 · 카드 없음)
    month_row[0] = ""  # 12/9 이달의 한 줄 무대를 빼서 라벨의 '이달의 한 줄 — 읽기 ↓' 줄도 뺌(갈 곳 #mline이 없음)
    exl, plab = (x.replace("\x00MONTH\x00", month_row[0]) for x in (exl, plab))
    exl = exl.replace("<dl>", f'<dl class="n{6 if month_row[0] else 5}">', 1)  # 라벨 칸 수 — 컴퓨터 한 줄 짜임이 '이달의 한 줄'이 든 달(여섯 칸)에도 맞게(10/29 고침 2)  # 첫 화면 라벨의 '이달의 한 줄' — 차례에서 그달 줄을 찾은 뒤(열린 줄이 없으면 빈 칸)
    # 시집 상태 낱말 · 시집 소식(10/25 A 쌓이는 소식 세 줄) — 빌드한 날 기준: 나온 날 전이면 '출간 예정', 그날부터 '판매 중'.
    # 소식은 책에 일어난 일(판권면 '고친 날'은 사이트에 일어난 일) — 날짜가 지난 것만, 최근 세 줄 + 나머지는 '지난 소식'으로 접음
    on_sale = day >= date.fromisoformat(book["published"])  # 12/9 '판매 중'이면 점에 초록 불(.on — 동원 "초록 불 들어와야 하는 거 아닌가?" → 교보마크시안_v1 B)
    state = f'<p class="bstate{" on" if on_sale else ""}"><i aria-hidden="true"></i>{t("book_on" if on_sale else "book_soon")}</p>'
    # 12/13 동원 "이것도 빼자" — 시집 쪽 '시집 소식' 칸을 뺌(글 news.json과 RSS 피드는 그대로 · 화면 · 찾기 · 메뉴 '새' 점에는 안 씀)
    # 12/8 시집 A+D — 사기(D 맨 끝): 뒤표지는 아래에서 · 책등은 위에서 엇갈려 맞물림 → 제목 · 소개 · 판 정보(판권면 칸) · '책장에 꽂기' 단추 · 소식.
    # 같은 그림 두 번 금지 — 앞표지는 첫 화면에만, 여기는 뒤표지 + 책등. 메뉴 '시집 뒷면'(book/#back) · 찾기의 책 제목(#bookcard)이 여기로
    bx_buy = (f'<section id="bookcard" class="bx-buy" aria-labelledby="bx-bt"><i id="back" aria-hidden="true"></i><div class="bx-bx">'
              f'<p class="bcap"><span>{t("bx_backcap")}</span></p>'  # 12/13 동원 "뒤표지 책등은 왼쪽 위에 … (시집)은 빼도 되지"
              
              f'<button type="button" class="obj" aria-haspopup="dialog" aria-label="{e(L["js"]["bk3_open"])}"><img class="bk" src="{P}assets/img/back.jpg" width="600" height="882" alt="" loading="lazy" draggable="false">'
              f'<img class="sp" src="{P}assets/img/spine.jpg" width="42" height="878" alt="" loading="lazy" draggable="false"></button>'
              f'<div class="info">{state}<h2 class="bt2 rv2" id="bx-bt">{book_title}</h2>'
              f'<p class="bx-tx rv2">{keep(bi["text"])}</p>{plab}'
              f'<a class="cta rv2" href="{e(book["buy_url"])}" target="_blank" rel="noopener"{gcc("책카드")}><span class="ctl">{e(book["buy_label"])}</span>'
              f'<span class="cts">{kyobo_mark(t("buy_where"), chip=True)}<span class="ar" aria-hidden="true">↗</span></span></a>{note}</div></div></section>')
    ui_js = json.dumps({**L["js"], "guestbookBook": {**gb_labels, 
                        "promptHero": L["gb_ask"],
                        "privacy": L["gb_privacy"]}} if worker else L["js"], ensure_ascii=False).replace("</", "<\\/")

    # 사이트 안 찾기(10/26 검색 A 전체 화면 창) — 맨 위 막대 돋보기 → 흰 한 장 · 추천 주제(content/search.json) · 찾을 거리(#sidx). 찾기는 main.js
    # 칸 이름(10/26 동원 "소개나 시집 이런 대분류들도 검색될 수 있게") — 맨 위 막대의 다섯 칸. 다섯째 값은 그 칸에 든 것의 낱말(약력 · 차례 …) — 칸 이름에 없는 말로도 찾게
    # 페이지 줄 그림 + 설명(11/16 동원 구글 캡처 "gnb에 좀 닿는 그런 검색들은 이미지로 넣을까?" → 시안 기준/브랜드 시안/찾기결과그림시안_v1 'A 그림 사각 (권장)'):
    # 여섯째 값 [그림 · 맞춤 · 설명] — 그림 · 설명은 메뉴 펼침(mm_panes)과 같은 것(같은 카피 · 같은 사진) · 그림 없는 연락 · 방명록은 선 그림 이름(mail · pen) · 맞춤 ct = 표지 통째로 옅은 바탕 위(메뉴 펼침과 같게 — 윗부분만 자르면 검은 띠만 보였음)
    sr_th = {"me": (f"{P}assets/img/me.webp", "", t("mm_d_me", name=S["name"])), "poem": (f"{P}assets/img/cover.jpg", "ct", t("mm_d_book")),
             "photo": (wall_first[0] if wall_first else "pen", "" if wall_first else "i", t("mm_d_photo")), "video": (f"{P}assets/img/next.jpg", "", t("mm_d_video")),
             "contact": ("mail", "i", ""), "guestbook": ("pen", "i", t("mm_d_gb")), "rococo": (f"{P}assets/img/rococo-app.png", "", rc_t("oneliner")), "music": (mu_cover or "note", "" if mu_cover else "i", t("mm_d_music"))}
    ix["sec"] = [(tg["sec"], x, w, f"#{'toc' if sid == 'poem' else sid}", k, list(sr_th[sid])) for sid, x, w, k in zip(secs, L["nav"], L["search_sec_where"].split("|"), L["search_sec_keys"].split("|"))]
    # 12/9 글자 팔레트 칸을 빼서 찾기 줄('팔레트' → #palette)도 뺌
    ix["book"] += [(tg["book"], plain(book["title"]), book["spec"], "#bookcard"), (tg["book"], book["buy_label"], book["store"], book["buy_url"], L["search_buy_keys"])]  # 책 제목 결과는 책 카드로(10/27 가4 — 휴대폰에서 #poem이면 책 카드가 한 화면 아래)
    # 12/13 동원 "없는 데이터가 있는 거 같은데" — 화면에서 빠진 자기소개 문장 · 소식 칸은 찾을 거리에서도 뺌(이름 · 한 줄만)
    ix["me"][:0] = [(tg["me"], S["name"], "", "#me"), (tg["me"], S["tagline"], "", "#me")]
    # 12/17 동원 '검색 내용을 지금 사이트에 맞게' — 남기는 틀이 없으면 '메시지로 남기기' 줄은 뺌(연락 페이지에 없음)
    ix["contact"] += ([(tg["contact"], L["label_contact"], "", "#contact")] if endpoint else []) + [(tg["contact"], l["name"], "", l["url"]) for l in links]
    ix["contact"] += [(tg["contact"], plain(x["q"]), L["faq_title"], f"#fq{i}") for i, x in enumerate(S["contact"].get("faq") or [], 1)]  # 자주 묻는 질문 — 질문 글로 찾고 그 질문으로(펼쳐짐)
    # 12/17 지금 화면에 있는데 검색에 없던 것 — 시집 메뉴의 네 칸 · 로코코 기능 · 유튜브의 스틸 · 크레딧 · 방명록 쓰기 · 메일 · 처리방침
    pg_, bk_, a_ = L["nav"][1], plain(book["title"]), f"{P}assets/img/"
    ix["book"] += [(tg["book"], name_, "", href_, f"{pg_} {name_}", [a_ + im_, "ct", pg_]) for name_, href_, im_ in
                   ((L["mm_front"], "#home", "cover.jpg"), (L["mm_back"], "#back", "back.jpg"), (L["mm_side"], "#back", "spine.jpg"))]
    ix["book"].append((tg["book"], book["toc"]["label"], "", "#toc", f"{pg_} {book['toc']['label']}", [a_ + "cover.jpg", "ct", pg_]))
    rn_ = L["nav"][6]
    ix["rococo"] = [(rn_, (f_.get("title") or {}).get(lang) or f_["title"]["ko"], "", "#rc-feat", f"{rn_} rococo", [a_ + "rococo-app.png", "", rn_])
                    for f_ in (RC.get("features") or [])]
    up_ = videos.get("upcoming") or {}
    if up_.get("stills"):
        ft_ = (up_.get(lang) or {}).get("title") or up_.get("title", "")
        vch_ = t("vx_chaps").split("|")
        ix["video"] += [(tg["video"], html.unescape(t("vx_stills_h", n=len(up_["stills"]))), "", "#v-stills", ft_, [a_ + "next.jpg", "", ft_]),
                        (tg["video"], html.unescape(vch_[3]), "", "#v-credits", f"{ft_} {up_.get('creator', '')}", [a_ + "next.jpg", "", ft_])]
    ix["guestbook"] = [(L["nav"][5], L["mm_write"], "", "#write", f"{L['nav'][5]} {L['mm_write']}", ["pen", "i", L["nav"][5]])]
    ix["contact"] += [(tg["contact"], L["mail"], "", "#contact", f"{L['mail']} email gmail", ["mail", "i", L["nav_cta"]]),
                      (tg["contact"], L["gb_privacy"], "", "~R~privacy/", f"{L['gb_privacy']} privacy")]
    # 11/18 다른 이름으로도 찾기(동원 — 시안 기준/브랜드 시안/UX여섯째시안_v1/⑨): 한국어판에서 lily · rubbing · iwai, 영어판에서 '릴리'가 0건이었음(실측).
    # 다른 판 제목 · 원제 · 만든 이 · 로마자를 그 판 찾을 낱말(다섯째 값) 끝에 '¦'로 이어 붙임 — 보이는 글은 그 판 말 그대로 · main.js가 '¦' 뒤 이름으로 맞으면 결과 밑에 그 이름
    RAW = site  # render가 받은 원고(시험은 자기 폴더에 site.json을 두지 않음 — 11/18 arttest)
    def al_(*vals):
        seen_, out_ = set(), []
        for v_ in vals:
            v_ = plain(str(v_ or "")).strip()
            if v_ and v_.lower() not in seen_: seen_.add(v_.lower()); out_.append(v_)
        return out_
    def l_(l, *ks):
        d_ = RAW if l == "ko" else RAW.get(l) or {}
        for k_ in ks: d_ = (d_ or {}).get(k_)
        return d_
    AL = {"#bookcard": al_(*(l_(l, "book", "title") for l in LANGS)),
          "#poem": al_(*(l_(l, "poem", "title") for l in LANGS), romanize(RAW["poem"]["title"]), *(l_(l, "book", "title") for l in LANGS)),
          "#me": al_(*(l_(l, "name") for l in LANGS), romanize(RAW["name"]), "Nam Dongwon"),
          "#video": al_(RAW["channel"]["name"], *((RAW["channel"].get(l) or {}).get("name") for l in LANGS), romanize(RAW["channel"]["name"]))}
    vids_ = [videos.get("upcoming") or {}] + list(videos.get("items", []))
    mus_ = list(mu_items)
    def add_al(it_, names_):
        here_ = {it_[1].lower()} | set((it_[4] if len(it_) > 4 and isinstance(it_[4], str) else "").lower().split("¦")[:1])
        names_ = [n_ for n_ in names_ if n_.lower() not in here_ and n_.lower() not in it_[1].lower()]
        if not names_: return it_
        kw_ = (it_[4] if len(it_) > 4 and isinstance(it_[4], str) else "") + "¦" + "¦".join(names_)
        return (*it_[:4], kw_, *it_[5:]) if len(it_) > 4 else (*it_, kw_)
    # 12/17 동원 화면 — 한국어판에서 'cont'가 0건: 페이지 줄은 여섯 말의 메뉴 이름(Contact · Photo · Music …)으로도 찾음
    navs_ = [ui_lang(load("ui.json"), l)["nav"] for l in LANGS]
    ix["sec"] = [add_al(it_, al_(*(n_[k_] for n_ in navs_))) for k_, it_ in enumerate(ix["sec"])]
    for cat_, lst_ in ix.items():
        for i_, it_ in enumerate(lst_):
            if it_[3] in AL and (cat_ in ("sec", "book") or it_[1] == S["name"]): lst_[i_] = add_al(it_, AL[it_[3]])
            elif cat_ == "video":
                for v_ in vids_:
                    t_ = (v_.get(lang) or {}).get("title") or v_.get("title")
                    if t_ and t_ in it_[1]: lst_[i_] = add_al(it_, al_(v_.get("title"), v_.get("orig"), v_.get("creator"), *((v_.get(l) or {}).get("title") for l in LANGS), *((v_.get(l) or {}).get("creator") for l in LANGS)))
            elif cat_ == "music":
                for m_ in mus_:
                    if it_[1] == ((m_.get(lang) or {}).get("title") or m_["title"]): lst_[i_] = add_al(it_, al_(m_["title"], *((m_.get(l) or {}).get("title") for l in LANGS)))
    sj = load("search.json") if (CONTENT / "search.json").exists() else {"suggest": []}

    # 인기 검색어 순위(11/15 동원 무인양품 캡처 → 찾기창순위시안_v1 'B 진짜 순위 (권장)'): content/search_rank.json — 관리 화면이 주마다 GA4 search 이벤트(동의한 방문의 찾은 말 · 11/7부터)를
    # 세어 판마다 상위 10을 씀 · 다섯 줄 넘게 있을 때만 순위(번호 · 1~3위 먹 · 지난주와 견준 변화), 없으면 지금 고른 목록을 '바로 가기'로(순위가 아니므로)
    rk = load("search_rank.json") if (CONTENT / "search_rank.json").exists() else {}
    # 11/24 원고 꼴(어드민 세션 제안 · 관리 화면 표와 같은 꼴): items[] 한 줄 = 한국어 term + 줄 안 판별 term · 옛 꼴(langs.{판}.items)도 읽음(순서가 어긋나도 안전)
    if rk.get("items") is not None:
        rk_src = [({**x, "term": x.get("term") or ""} if lang == "ko" else {**x, "term": ((x.get(lang) or {}).get("term") or "")}) for x in rk["items"]]
    else:
        rk_src = ((rk.get("langs") or {}).get(lang) or {}).get("items", [])
    rk_items = [x for x in rk_src if (x.get("term") or "").strip()][:10]
    rk_items = rk_items if len(rk_items) >= 5 and (rk.get("updated") or rk.get("curated")) else []
    rk_cur = bool(rk.get("curated"))  # 동원이 정한 고정 순위(11/15) — 센 것이 아니라 날짜 · 변화 표시 없이 번호만
    rk_when = "" if rk_cur or not rk_items else f'<small>{t("rank_when", date=dtxt(rk.get("updated", "")))}</small>'  # 기준 날짜(집계 순위일 때만)
    rk_day = rk.get("updated", "")

    def rk_li(x, k):  # 순위 한 줄 — 누르면 그 말로 찾음(추천 줄과 같은 option · data-q)
        prev, now = x.get("prev"), k + 1
        chg = (t("rank_new") if prev is None else t("rank_same") if prev == now else t("rank_up", n=prev - now) if prev > now else t("rank_down", n=now - prev))
        mark = (t("rank_new") if prev is None else "—" if prev == now else f"▲{NB}{prev - now}" if prev > now else f"▼{NB}{now - prev}")
        tail = "" if rk_cur else f'<i aria-hidden="true">{mark}</i><span class="sr">{chg}</span>'
        return (f'<li role="none"><button type="button" role="option" id="sg{k}" aria-selected="false" class="rk" data-q="{e(x["term"])}">'
                f'<b>{now}</b><span>{e(x["term"])}</span>{tail}</button></li>')

    def sug_li(x, k):  # 추천 주제 한 줄 — go: 쪽 안 자리 · 'buy'(교보) / q: 그 말로 찾기 · 줄마다 모든 칸, 안 쓰는 쪽은 ""(설계서 7절) · 방향키로 고르는 줄(option, id sg{k})
        if tr_:  # 영어판은 en 칸으로 — en.label이 비었거나 찾을 말 줄인데 en.q가 비면 그 줄을 뺌(관리 화면 '영어 빔 — 영어판에서 숨겨짐'과 같은 규칙, 10/26) · 일본어판은 ja 칸으로 같은 규칙(11/1)
            o = x.get(lang) or {}
            if not o.get("label") or (x.get("q") and not o.get("q")):
                return ""
            x = {**x, **o}
        if not x.get("label"):  # 이름이 빈 줄도 뺌(관리 화면이 막지만 원고를 손으로 고칠 때 대비)
            return ""
        note = f'<i>{e(x.get("note", ""))}</i>'
        hang = ' class="hang"' if x["label"][:1] in "「『" else ""  # 여는 부호로 시작하면 내어 걸기(본명조 앞 빈 0.6em 안팎)
        opt = f' role="option" id="sg{k}" aria-selected="false"'
        if x.get("q"):
            return f'<li role="none"><button type="button"{opt}{hang} data-q="{e(x["q"])}">{e(x["label"])}{note}</button></li>'
        href = book["buy_url"] if x.get("go") == "buy" else (x.get("go") or "#home")
        ext = href.startswith("http")
        return (f'<li role="none"><a{opt}{hang} href="{e(href)}"' + (' target="_blank" rel="noopener"' if ext else "") + (gcc("찾기") if x.get("go") == "buy" else "")
                + f'>{e(x["label"])}{" ↗" if ext else ""}{note}</a></li>')
    # 입력 칸은 combobox — 추천 · 결과 목록(listbox) 가운데 보이는 쪽을 aria-controls로, 방향키로 고른 줄은 aria-activedescendant로(main.js)
    srch = (f'<div class="srch" role="dialog" aria-modal="true" aria-label="{t("search_label")}" hidden><div class="in">'
            f'<div class="bar">{SEARCH_ICON}<input type="search" name="q" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="sr-sug" placeholder="{t("search_ph")}" data-ph-s="{t("search_ph_s")}" aria-label="{t("search_label")}" autocomplete="off" enterkeyhint="search">'
            f'<button type="button" class="clr" aria-label="{t("search_clear")}" hidden><svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="9"/><path d="M6 6l6 6M12 6l-6 6"/></svg></button>'
            f'<button type="button" class="x">{t("close")}</button></div>'
            + (f'<p class="sr-lab" id="sr-lab">{t("search_suggest")}{rk_when}</p><ul class="sug rks" id="sr-sug" role="listbox" aria-labelledby="sr-lab">{"".join(rk_li(x, k) for k, x in enumerate(rk_items))}</ul>' if rk_items
               else f'<p class="sr-lab" id="sr-lab">{t("search_quick")}</p><ul class="sug" id="sr-sug" role="listbox" aria-labelledby="sr-lab">{"".join(sug_li(x, k) for k, x in enumerate(sj["suggest"]))}</ul>')
            + f'<p class="sr" role="status"></p><p class="sr-n" id="sr-n" hidden></p><ul class="sr-res" id="sr-res" role="listbox" aria-labelledby="sr-n"></ul><p class="sr-none" hidden><span>{t("search_none")}</span><small>{t("search_none_hint")}</small></p>'
            f'<div class="sr-foot"><button type="button" class="sr-close">{t("search_close")}</button></div></div></div>\n')  # 넓은 창 닫기는 목록 아래 오른쪽(11/15 동원 '찾기칸시안_v1 A' — 무인양품 꼴) · 휴대폰은 위 닫기 그대로
    # 찾을 거리(#sidx)는 쪽마다 page()가 — 갈 곳(#t3 등)을 그 쪽에서 본 주소로 바꿔 넣음

    def paths(k):
        # 첫 화면 두 길(10/29 동원 'A' — 새 눈 비평 고침 2 · 10/24 '같은 무게'): 「탁본」 읽기 · 책장에 꽂기를 한자리에 — 휴대폰은 책 옆 아래(.ps · 책 아랫선),
        # 컴퓨터 · 태블릿은 작은 제목 아래 한 줄(.pl). 한 번에 하나만 보여 읽기 도구도 한 번만 읽음(.hs · .hsl과 같은 방식)
        # 12/9 동원 "시 탁본 읽기 이거 없애줘" — 첫 화면 「탁본」 읽기 링크 뺌(메뉴 셋째 칸도 같은 날 '시집 옆면'으로) · 「탁본」은 아래로 내려 읽음 · 찾기 · 바닥글 길은 그대로
        shared, copy_fail = (e(L["js"][key]) for key in ("shared", "copy_fail"))
        return (f'<p class="paths {k}"><span class="buyrow">'
                f'<a class="buy sb" href="{e(book["buy_url"])}" target="_blank" rel="noopener"{gcc("첫화면")}>{e(book["buy_label"])} <span class="ar ne" aria-hidden="true">↗</span></a>'
                f'<button type="button" class="buy shr" data-shared="{shared}" data-copy-fail="{copy_fail}">{t("share")}{SHARE_ICON}</button>'
                f'<span class="share-status" role="status"></span><span class="whr">{kyobo_mark(t("buy_where"))}</span></span></p>')

    # 쪽 나누기(10/31 — PAGES): 칸은 전처럼 그리고 쪽마다 나눠 담음 — 소개(/) · 시집(/book/: 문 · 첫 화면 책 · 「탁본」 · 책 카드 · 소식 · 차례 · 글자 팔레트)
    # · 인스타그램(/photo/) · 유튜브(/video/) · 연락(/contact/ — 방명록 함께). 판권면은 연락 칸 끝에서 모든 쪽 끝 바닥글로
    # 소개 쪽은 소개만(10/31 동원 "애초에 랜딩페이지랑 각자 따로 놀게 하면 좋잖아, 굳이 저렇게 소개에서 링크를 깔 필요가 없잖아") — 쪽 사이 길은 맨 위 띠 메뉴가 맡음(갈래 넷 목록 뺌)
    # 소개 첫 화면(11/1 동원 "내 웹사이트 랜딩 페이지 https://motionsites.ai/?prompt=toka-hero 이런 느낌이면 좋겠다" → 시안 기준/브랜드 시안/첫화면_TOKA시안_v1 → 버튼 "A 뒷모습 (권장)",
    #   v2 11/1 밤 → 시안 기준/브랜드 시안/첫화면_TOKA_v2시안_A·B.png → 버튼 "A CREATIVE STUDIO (권장)"): 화면 폭의 큰 이름(nam dongwon — 세 판 같은 로고, 옅은 회색) 앞에 선 사람 ·
    #   오른쪽 큰 영어 두 줄(레퍼런스 문구 'CREATIVE STUDIO' — ui.json tk_big)과 그 아래 레퍼런스 문장 꼴 한 줄(도시는 굵게 — tk_about) · 왼쪽 첫 시집 제목 두 줄과 제목 폭만큼 긴 '시집 소개 페이지 보러 가기 ↗' ·
    #   구석 시계는 영어 두 줄(9:58 PM / SEOUL, KOREA — 동원 "시계는 그냥 차라리 영어로 … AM PM 쓰면", main.js가 서울 시각을 채움). 아래 소개 칸은 이 말을 되풀이하지 않음. 들어오는 차례는 style.css(.tk.go)
    tk_title = "<br>".join(t("tk_title").split("|"))  # 제목 두 줄(줄은 |) · 영어는 기울임
    tk_title = f"<i>{tk_title}</i>" if lat else tk_title
    tk_big = "".join(f"<span>{w}</span>" for w in t("tk_big").split("|"))
    tk_about = t("tk_about", city=f"<b>{t('tk_city')}</b>")
    tk_pic = ""
    if ME_IMG.exists():
        with Image.open(ME_IMG) as im:
            # 대체 글(11/2 동원 버튼 '짧은 설명 넣기 (권장)' — 전엔 빈칸이라 hiddentext 알림 · 화면 읽기에 아무 말 없음): ui.json me_alt 세 판
            tk_pic = f'<img class="tk-p" src="{P}assets/img/me.webp" alt="{t("me_alt")}" width="{im.width}" height="{im.height}" decoding="async" fetchpriority="high">' + TK_PGO_JS  # 받는 대로 보이기 — main.js(느린 휴대폰에서 2초+)를 기다리지 않음(11/14 'A 사람 먼저')
    tk = (f'<div class="tk"><p class="tk-w" aria-hidden="true" lang="en">{" ".join(f"<span>{w}</span>" for w in t("tk_word").split())}</p>{tk_pic}'
          f'<div class="tk-s"><p class="s" lang="en">{tk_big}</p><p class="ab">{tk_about}</p></div>'
          f'<div class="tk-l"><p class="k">{t("tk_kick")}</p><p class="tt">{tk_title}</p>'
          f'<a class="tk-btn" href="~R~book/"><span>{t("tk_cta")}</span><span aria-hidden="true">↗</span></a></div>'
          f'<p class="tk-c" aria-hidden="true" lang="en"><span class="tm"></span><span class="ct">{t("tk_clock")}</span></p></div>\n')
    # 아래 소개 칸의 약력은 첫 화면 왼쪽 책 제목과 겹치지 않게 제목을 뺌(11/1 밤) — '첫 시집 『…』로' → '첫 시집으로' · 第一詩集『…』で → 第一詩集で · 영어 ', *…*' 뺌. 검색 · 다른 곳의 약력은 그대로
    bio_me = (re.sub(r"\s*『[^』]*』로", "으로", S["bio"]) if lang == "ko" else re.sub(r"『[^』]*』", "", S["bio"]) if lang == "ja"
              else re.sub(r"\s*«[^»]*»", "", S["bio"]) if lang == "ru"  # 러시아어판(11/6) — '… сборником стихов «…».' → '… сборником стихов.'

              else re.sub(r",\s*\*[^*]+\*", "", S["bio"]))
    if lang == "ko":  # 휴대폰에서 '… 태어났다. 2026년 / 첫 시집으로'로 갈리지 않게 둘째 문장 머리를 붙임 공백으로 — 줄은 문장 끝에서 갈림(10/25 마지막 점검 ③의 뜻)
        bio_me = re.sub(r"(\d{4}년) (첫) (시집으로)", rf"\1{NB}\2{NB}\3", bio_me)
    # 읽은 사람의 한 줄(11/3 동원 '추천 리스트 더' ① → 목업 읽은사람한줄시안_v1 'A 고른 한 줄 (권장)' — 칸 정의 `기준/웹사이트 읽은 사람의 한 줄 칸 정의_v1.md`):
    # 실린 방명록 글 가운데 동원이 백오피스에서 '시집 쪽에' 건 하나(guestbook.json book: true · 여럿이면 날짜가 늦은 것) → 「탁본」 아래 · 글은 원문 그대로(옮기지 않음) · 이름 없음 · 걸린 글이 없으면 칸 없음
    pin = next((x for x in gbook if x.get("book")), None)
    rdl = ""
    if pin:
        pd = date.fromisoformat(pin["date"][:10])
        pday = f"{MONTHS[pd.month - 1]} {pd.day}" if en else esday(pd, False) if es else frday(pd, False) if fr else rday(pd, False) if ru else f"{pd.month}月{pd.day}日" if tr_ else f"{pd.month}월{NB}{pd.day}일"
        lk = ' lang="ko"' if tr_ and re.search(r"[가-힣]", pin["text"]) else ""
        rdl = (f'<figure class="rdl"><figcaption class="k">{t("rdl_k")}</figcaption><blockquote{lk}>“{e(" ".join(pin["text"].split()))}”</blockquote>'
               f'<p class="w">{t("rdl_from", day=pday)}</p><a href="~R~guestbook/">{t("rdl_go")}</a></figure>')
    # 소개 허브(11/23 동원 "소개는 B랑 C 합치면 좋을 거 같아 연도 연혁 끝나면 C가 차례로 나오는 식으로" → 시안 기준/브랜드 시안/소개허브시안_v2/BC_합침 · "둘 다 넣어"):
    # 첫 화면 → 약력(가운데 인용 단락) → 연혁(연표 years.json을 해마다 묶어 큰 연도 · 왼쪽 고정 연도 롤 · 가운데 실) → 마지막 해 실 끝에서 갈래 문 넷(시집 · 인스타그램 · 유튜브 · 방명록 —
    # 큰 그림 + 글 좌우 번갈아). 전의 연표 목록 · '지금' 칸 · 기록 점 그림 · 다음 페이지 카드는 시안대로 뺌(문이 그 몫). 움직임은 main.js(hub)
    dfmt = lambda d: (f"{MONTHS[d.month - 1]}{NB}{d.day}, {d.year}" if en else esday(d) if es else frday(d) if fr else rday(d) if ru else jday(d) if tr_ else f"{d.year}년{NB}{d.month}월{NB}{d.day}일")  # noqa: E731 — '지금' 고친 날과 같은 꼴
    # 12/13 동원 "1번으로 … 이 페이지들(About Me · 다섯 칸)은 둘 다 계속 있어야 돼 … 그 사이의 것을 1번으로 채워" — 해마다 한 칸(11/23~)을 접고 연표 한 장:
    # 왼쪽 배운 것(원고가 ' 독학'으로 끝나는 줄) · 가운데 연도(검은 실이 지나감) · 오른쪽 낸 것 · 만든 것(시안 기준/브랜드 시안/연표기획시안_v1 1번)
    yg, yn, yf = [], 0, 0  # 해마다 [해, [(id, 글, 배운 것인가), …]] — id는 전처럼 줄마다 y1 · y2 …(찾기 · '걸어온 길'이 그 줄로) · yf = 각주 번호(아래 각주 목록 fnb와 같은 차례)
    for r, k in zip(row_lang(tb["years"]["items"], lang), row_lang(tb["years"]["items"], "ko")):
        if not r["text"]:
            continue
        yn += 1
        if not yg or yg[-1][0] != r["year"]:
            yg.append([r["year"], []])
        # 12/14 어드민 대조 9 · 10번: 두 단 연표(12/13)가 '가는 곳'(url)과 각주 번호를 잃었던 것 — 줄 글을 링크로 감싸고 각주가 있으면 번호
        if r["note"]:
            yf += 1
        col = k.get("col")  # 12/17 어드민 칸 — "study" 혼자 배운 것 · "made" 낸 것·만든 것 · 없으면 전처럼 글 끝 ' 독학'
        study = col == "study" if col in ("study", "made") else k["text"].strip().endswith(" 독학")
        yg[-1][1].append((f"y{yn}", row_link(r.get("url"), rich(study_name(r["text"], lang) if study else r["text"])) + (f'<sup class="fr">{yf}</sup>' if r["note"] else ""), study))
    def ytrow(i, y, rows):
        cell = lambda study: "".join(f'<p id="{k}">{x}</p>' for k, x, st in rows if st is study)  # noqa: E731
        return (f'<div class="yt-r" style="--i:{i + 1}"><h3 class="yt-y">{e(y)}</h3>'
                f'<div class="yt-l">{cell(True)}</div><div class="yt-m">{cell(False)}</div></div>')
    chron = (f'<div class="yt"><div class="yt-h" style="--i:0"><span>{t("tl_learned")}</span><span>{t("tl_made")}</span></div>'
             + "".join(ytrow(i, y, rows) for i, (y, rows) in enumerate(yg)) + '</div>')
    # 왼쪽 연도 롤(.rail)은 11/24 뺌(동원 "이거 없애고 그냥 기존대로 그 작은 선으로 대체해") — 연혁 구간도 왼쪽 칸 표시(main.js .si)가 맡음
    # 갈래 문 — 원고에서: 시집(site.json book) · 인스타그램(사진 피드 — 동원이 설명을 단 사진 가운데 맨 앞) · 유튜브(videos.json 다음 편 · 공식 스틸) · 방명록(실린 글 수 · 엽서 꼴 글 칸)
    # 11/23 밤 동원 "지금 로코코라던가 다른 것들도 많이 생겼잖아" — 문은 맨 위 메뉴 차례(NAV_PG, 소개 빼고): 시집 · 인스타그램 · 유튜브 · 음악 · 로코코 · 방명록.
    # 문마다 제목은 그 페이지 한 줄(next_d_* — 다음 페이지 카드와 같은 글 · 이 페이지엔 카드가 없음), 둘째 줄은 원고의 지금 상태(출간일 · 게시물 수 · 첫 편 · 앨범 · 앱 · 실린 글) · 그림은 메뉴 펼침 판(sr_th)과 같은 그림
    # 연표(2026 시집 · 유튜브 줄)와 같은 말이 겹치지 않게 시집 제목 · 채널 이름은 문 제목에 쓰지 않음
    bspec = [x.strip() for x in book.get("spec", "").split("·")]
    pub = date.fromisoformat(book["published"]) if book.get("published") else None
    SOON_B = f'<b class="g-soon"><i aria-hidden="true"></i>{t("coming")}</b>'
    def g_book():
        return (f'<span class="g-pic g-cover"><img src="{P}assets/img/cover.jpg" alt="" width="600" height="881" loading="lazy" decoding="async"></span>',
                e(book.get("credit", "")), keep(" · ".join(e(x) for x in bspec[:2] if x)), e(book.get("store", "")), t("next_d_book"),
                [(keep(dfmt(pub)) + " · " if pub else "") + (t("book_on") if pub and pub <= day else t("book_soon"))], t("tk_cta"))
    def g_photo():
        # 12/13 밤 동원 "랜딩페이지의 소개에서 사진 페이지 … 물고기에서 저 거로" — 문 그림은 photos.json의 door(file · pos)가 먼저, 그 파일이 없으면 설명 있는 첫 사진 → 첫 사진
        door = PH.get("door") or {}
        pk = next((p for p in PH["items"] if p["file"] == door.get("file")), None)
        pos = door.get("pos") if pk and re.fullmatch(r"\d{1,3}% \d{1,3}%", door.get("pos") or "") else "50% 58%"
        pk = pk or next((p for p in PH["items"] if p.get("alt") and not is_art(p)), PH["items"][0] if PH["items"] else None)
        if not pk:
            return None
        n_ph = sum(1 + len(p.get("kids") or []) for p in PH["items"])
        return (f'<span class="g-pic"><img src="{P}assets/img/photos/{e(Path(pk["file"]).stem)}.{photo_pick(psrc(pk))[0]}" alt="" loading="lazy" decoding="async" style="object-position:{pos};--px:{pos.split()[0]}"></span>',
                e(pk.get("alt") or ""), keep(e(pk.get("date") or "")), f'<span lang="en">@{e(acc["handle"])}</span>', t("next_d_photo"),
                [t("door_ig_n", n=num_txt(len(PH["items"]), lang), m=num_txt(n_ph, lang))], None)
    def g_video():
        uu = V["upcoming"]
        if V["items"]:
            v0 = V["items"][0]
            vst = (e(v0["title"]) if lat else marked(v0["kind"], v0["title"], lang)) + " · " + keep(e(v0["date"].replace("-", ".")))
            vimg = f'https://i.ytimg.com/vi/{e(v0["youtube_id"])}/hqdefault.jpg'
        else:
            vst = ((e(uu["title"]) if lat else marked(uu.get("kind", ""), uu["title"], lang)) + " · " if uu.get("title") else "") + t("first_soon")
            vimg = f"{P}assets/img/stills/1.jpg" if uu.get("stills") else (f"{P}assets/img/next.jpg" if uu.get("thumb") else "")
        yh = ch["url"].rstrip("/").rsplit("/", 1)[-1]
        return ((f'<span class="g-pic"><img src="{vimg}" alt="" loading="lazy" decoding="async" style="object-position:49% 50%"></span>' if vimg else '<span class="g-pic"></span>'),
                keep(e(uu.get("credit", ""))) if not V["items"] else "", keep(" · ".join(e(x) for x in uu.get("facts", []))) if not V["items"] else "",
                f'<span lang="en">{e(yh)}</span>' if yh.startswith("@") else "", t("next_d_video"), [vst], None)
    def g_music():  # 곡이 생기면 첫 앨범 표지 · 없으면 음악 페이지의 레코드판 꼴(그림 없음 · CSS) + '준비 중'
        pic = (f'<span class="g-pic"><img src="{mu_cover}" alt="" loading="lazy" decoding="async"></span>' if mu_cover
               else f'<span class="g-pic g-disc"><span class="g-vy" aria-hidden="true"></span>{SOON_B}</span>')
        return (pic, "", "", "", t("next_d_music"), [mu_t("empty") if not mu_items else t("mu_meta_1" if len(mu_items) == 1 else "mu_meta", n=len(mu_items), m=max(1, round(sum(x.get("dur") or 0 for x in mu_items) / 60)))], None)
    def g_rococo():  # 앱 아이콘(메뉴 펼침 판과 같은 그림) · 상태 한 줄은 rococo.json
        pre_ = RC.get("status") == "preparing"
        return (f'<span class="g-pic g-app"><img src="{P}assets/img/rococo-app.png" alt="" loading="lazy" decoding="async">{SOON_B if pre_ else ""}</span>',
                "", "", "", rc_t("oneliner"), [rc_t("soon_web") if pre_ else ""], None)
    # 12/13 동원 "밑에는 이거로 바꾸자 스크롤이 길어서" · "방명록까지는 있을 필요없어 5개로" — 갈래 문 여섯(화면 여섯 장)을 한 화면 다섯 칸으로(시안 랜딩장면 C_한눈에).
    # 칸 전체가 그 페이지 링크 · 올리거나 초점을 받은 칸이 넓어짐(main.js .gps) · 처음엔 사진 칸이 열림 · 영상 스틸은 출처를 칸 위에 늘 보임
    GATE = {"book": ("poem", g_book), "photo": ("photo", g_photo), "video": ("video", g_video), "music": ("music", g_music), "rococo": ("rococo", g_rococo)}
    doors_html, gn = "", 0
    for pg_ in NAV_PG:
        if pg_ not in GATE:
            continue
        key_, fn_ = GATE[pg_]
        got = fn_()
        if not got:
            continue
        fr_, cl_, cr_, mt_, h_, ls_, go_ = got
        gn += 1
        # 12/13 동원 "시집 음악 로코코가 사진 유튜브처럼 꽉 찼으면" → 시안 '칸_채우기' 1번: 시집 = 뒷표지(검은 띠 + 세로선) · 음악 = 칸 가득 음반(앨범 표지가 생기면 표지) · 로코코 = 공유 카드 색 동그라미
        if pg_ == "book":
            fr_ = '<span class="gp-back"><i></i></span>'
        elif pg_ == "music" and not mu_cover:
            fr_ = '<span class="gp-disc"></span>'
        elif pg_ == "rococo":
            fr_ = (f'<span class="gp-roco"><span class="gp-rl"><img src="{P}assets/img/rococo-mark.svg" alt="" width="108" height="108" loading="lazy" decoding="async"></span></span>')  # 12/14 동원 "로코코 로고 정한거로" — 로코코 12/11 확정 49번 심볼 · "로고만 보이게"(이름은 칸 아래에 있음)
        cred_ = f'<span class="gp-cr">{cl_}</span>' if pg_ == "video" and cl_ else ""
        doors_html += (f'<a class="gp gp-{pg_}" href="~R~{pg_}/" style="--i:{gn - 1}"><span class="gp-bg" aria-hidden="true">{fr_}</span>{cred_}'
                       f'<span class="gp-tx"><span class="gp-lab"><span class="gp-no">{gn:02d}</span><i aria-hidden="true"></i><span class="gp-nm" aria-hidden="true">{e(navname[key_])}</span></span>'
                       f'<span class="gp-st"><span class="gp-big">{e(navname[key_])}</span><span class="gp-more"><span class="gp-t">{t("gp_" + pg_)}</span>'
                       f'<span class="gp-go">{go_ or t("door_go", page=e(navname[key_]))}<i aria-hidden="true">→</i></span></span></span></span></a>')

    def rococo_sec():  # 로코코 쪽 본문 — 12/8 시안 A '고정 폰'(동원 '로코코는 A로 하자' — 기준/브랜드 시안/로코코소개시안_v2/A_고정폰 · 토스 홈 꼴)
        # 첫 화면(아이콘 · 슬로건 두 줄 · 한 줄 · 홈 폰 떠오름) → 넓은 창은 폰이 붙고 왼쪽 기능 ①~⑤ 진행(지금 것만 먹 · 나머지 .2 · 폰 화면 겹쳐 바뀜 · 01/05 · 눈금 · 폰 밖 카드) → 믿음 두 줄 → 끝 칸
        # 휴대폰은 고정을 풀고 기능 = 카드 한 장. 기능 하나 = 1.0화면(시안 1.2에서 줄임 — 동원 '전체를 짧게'). 단추는 status 그대로(preparing → 'artrococo.com · 곧 열려요' 글자 · 스토어 배지 없음)
        if not RC:
            return ""
        tr = lambda d: e((d or {}).get(lang) or (d or {}).get("en") or (d or {}).get("ko", ""))  # noqa: E731
        icon = f"{P}assets/img/rococo-app.png"  # 12/14 동원 "로코코 로고도 로코코 페이지에" — 12/11 새 앱 아이콘(이 페이지만)
        shot = lambda f: f"{P}assets/img/rococo/{e(f)}" if f and (CONTENT / "img/rococo" / f).exists() else ""  # noqa: E731
        feats = RC.get("features", [])
        N = len(feats)
        st = RC.get("status", "preparing")
        href = e(RC.get("url", "") + (RC.get("url_lang") or {}).get(lang, ""))
        btn = (f'<p class="rca-cta"><span class="dot" aria-hidden="true"></span>{rc_t("soon_web")}</p>' if st == "preparing"
               else f'<p class="rca-cta"><a href="{href}" target="_blank" rel="noopener">{rc_t("cta")} <span aria-hidden="true">↗</span></a></p>')
        slog = rc_t("slogan")
        cut = re.search(r"(, |、|\. )", slog)  # 두 줄 — 쉼표 · 읽점 · 마침표 뒤에서
        l1, l2 = (slog[:cut.end()].rstrip(), slog[cut.end():]) if cut else (slog, "")
        two = lambda k: "<br>".join(e(x) for x in tr(RC.get(k)).split("|")) if RC.get(k) else ""  # noqa: E731
        SP = '<path d="M12 2.8l2.75 5.6 6.15.9-4.45 4.33 1.05 6.12L12 16.87l-5.5 2.88 1.05-6.12L3.1 9.3l6.15-.9z"/>'
        stars = "".join(f'<span class="st" style="--k:{k};--f:{f}"><svg class="base" viewBox="0 0 24 24">{SP}</svg><span class="fill"><svg viewBox="0 0 24 24">{SP}</svg></span></span>'
                        for k, f in enumerate((1, 1, 1, 1, .5)))
        hist = "".join(f'<i style="--k:{k};--h:{h}%"></i>' for k, h in enumerate((6, 10, 8, 16, 22, 44, 62, 100, 72, 38)))
        rows_t = tr(RC.get("taste_rows")).split("|")
        f0_tags = feats[0].get("tags", []) if feats else []
        def feature_title(i, feat):
            title = f'<span class="no">{i + 1:02d}</span><span class="h">{tr(feat["title"])}</span>'
            return (f'<h4 class="rca-heading"><button type="button" class="rca-fh">{title}</button>'
                    f'<span class="rca-fh rca-static">{title}</span></h4>')

        lis = "".join(
            f'<li class="rca-feat{" on" if i == 0 else ""}" data-i="{i}">'
            + feature_title(i, f)
            + (f'<div class="rca-fs" aria-hidden="true"><div class="rca-phone"><div class="scr"><img src="{shot(f.get("shot"))}" alt="" loading="lazy" decoding="async" width="804" height="1748"></div></div></div>' if shot(f.get("shot")) else "")
            + f'<div class="rca-fb"><div class="rca-fi"><p>{tr(f["text"])}</p><ul class="rca-tags">{"".join(f"<li style=--k:{k}>{tr(tg)}</li>" for k, tg in enumerate(f.get("tags", [])))}</ul></div></div></li>'
            for i, f in enumerate(feats))
        shots = "".join(f'<img class="shot{" on" if i == 0 else ""}" data-i="{i}" src="{shot(f.get("shot"))}" alt="" loading="lazy" decoding="async" width="804" height="1748">' for i, f in enumerate(feats) if shot(f.get("shot")))
        pops = (f'<div class="pop pop-find" data-i="0"><p class="pop-k">{rc_t("pop_find")}</p><div class="chips">{"".join(f"<span style=--k:{k}>{tr(tg)}</span>" for k, tg in enumerate(f0_tags))}</div></div>'
                f'<div class="pop pop-star" data-i="1"><p class="pop-k">{rc_t("pop_star")}</p><div class="stars">{stars}</div><p class="pop-line"><span>{rc_t("pop_line")}</span><i class="caret"></i></p><p class="pop-s">{rc_t("pop_star_s")}</p></div>'
                f'<div class="noti-ghost" data-i="2"></div><div class="pop pop-noti" data-i="2"><img src="{icon}" alt=""><div><p class="n-h"><b>Rococo</b><span>{rc_t("noti_now")}</span></p><p class="n-t">{rc_t("noti_t")}</p><p class="n-s">{rc_t("noti_s")}</p></div></div>'
                f'<div class="pop pop-taste" data-i="3"><p class="pop-k">{rc_t("taste_k")}</p><div class="hist">{hist}</div><div class="hist-x"><span>0.5</span><span>{rc_t("taste_x")}</span><span>5.0</span></div>'
                f'<ul class="taste-rows">{"".join(f"<li><span>{x}</span><b>·</b></li>" for x in rows_t)}</ul></div>')
        trust = "".join(f'<div class="rca-tr"><span class="tn">{i + 1:02d}</span><h4 class="rv">{tr(x["title"])}</h4><p class="rv">{tr(x["text"])}</p></div>' for i, x in enumerate(RC.get("trust", [])))
        home = shot(RC.get("shot_home"))
        return f"""  <section id="rococo" class="rca" aria-labelledby="rococo-t" style="--n:{N}">
    <div class="rca-hero"><div class="rca-copy"><p class="rca-kick rv"><img src="{icon}" alt="" width="30" height="30"><span>{rc_t("kicker")}</span></p>
      <h2 class="rca-h1" id="rococo-t"><span class="rv">{e(l1)}</span>{f'<span class="rv">{e(l2)}</span>' if l2 else ""}</h2><p class="rca-tag rv">{rc_t("oneliner")}</p></div>
      <div class="rca-stage">{f'<div class="rca-halo" aria-hidden="true"></div><div class="rca-phone hero-phone"><div class="scr"><img src="{home}" alt="{tr(RC.get("shot_home_alt"))}" width="804" height="1748" fetchpriority="high"></div></div>' if home else ""}</div>
      <div class="rca-cue" aria-hidden="true"><i></i><span>{rc_t("cue")}</span></div></div>
    <div class="rca-pin" id="rc-feat"><div class="rca-sticky"><div class="rca-grid">
      <div class="rca-left"><p class="rca-sk rv">{rc_t("how_k")}</p><h3 class="rca-h2 rv">{two("how_h")}</h3><ol class="rca-feats">{lis}</ol></div>
      <div class="rca-right" aria-hidden="true"><div class="rca-st"><div class="disc"></div><div class="floor"></div><div class="rca-phone main-phone"><div class="scr">{shots}</div></div>{pops}</div>
        <div class="rca-rail"><p class="count"><span class="roll"><span class="roll-in rno">{"".join(f"<i>{i + 1:02d}</i>" for i in range(N))}</span></span><span class="of">/ {N:02d}</span></p><div class="ticks"></div>
          <p class="rname"><span class="roll-in rnm">{"".join(f"<i>{tr(f['k'])}</i>" for f in feats)}</span></p></div></div>
    </div></div></div>
    <div class="rca-trust" id="rc-trust"><div class="wrap"><p class="rca-sk rv">{rc_t("trust_k")}</p><h3 class="rca-h2 rv">{two("trust_h")}</h3>{trust}</div></div>
    <div class="rca-end"><div class="rca-panel"><img class="rca-icon rv" src="{icon}" alt="{rc_t("kicker")}" width="84" height="84" loading="lazy">
      <p class="rca-et rv">{rc_t("end_title")}</p><div class="rv">{btn}</div>{"" if st == "launched" else f'<p class="rca-note rv">{rc_t("soon_app")}</p>'}
      <a class="rca-top rv" href="#rococo">{rc_t("totop")} <span aria-hidden="true">↑</span></a></div></div>
  </section>
"""

    def music_sec():  # 음악 쪽 본문(11/17 'A 목록 + 재생 줄' — 왼쪽 표지 · 오른쪽 곡 목록 · 고른 곡 가사 · 누르면 화면 아래 재생 줄) · 재생은 main.js
        # 11/17 동원 "이런 거 쓰지말고 뭐 몇년도 앨범이다 이런 거 말해야지" → 앨범마다 한 판(애플 뮤직 앨범 페이지 짜임): 갈래 · 해 → 앨범 이름 → 이름 → 곡 목록 → 발매일 · 곡 수, 길이 — 만든 도구 문구는 쓰지 않음
        play, pause = t("mu_play"), t("mu_pause")
        def fmt(sec_):
            return f"{int(sec_) // 60}:{int(sec_) % 60:02d}" if sec_ else ""
        def loc(v):  # 문자 또는 말마다 사전
            return e(v.get(lang) or v.get("en") or v.get("ko", "")) if isinstance(v, dict) else e(v or "")
        def ttl(x):
            return e((x.get(lang) or {}).get("title") or x["title"])
        def lyr(x):
            txt = x.get(f"lyrics_{lang}") or x.get("lyrics") or ""
            return "".join(f"<p>{'<br>'.join(e(l_) for l_ in st_.split(chr(10)))}</p>" for st_ in re.split(r"\n\s*\n", txt.strip()) if st_.strip())
        img = lambda f: f"{P}assets/img/music/{e(f)}" if f else ""  # noqa: E731
        SOON = f'<b><i aria-hidden="true"></i>{t("coming")}</b>'
        # 앨범 묶기 — 앨범 칸이 없는 곡은 그 곡 하나로 싱글
        albs = {a_["id"]: {**a_, "tracks": []} for a_ in MU.get("albums", [])}
        for x in mu_items:
            ab = albs.get(x.get("album")) or albs.setdefault("single-" + x["id"], {"id": "single-" + x["id"], "title": (x.get(lang) or {}).get("title") or x["title"], "kind": "single", "date": x.get("date", ""), "cover": x.get("cover"), "tracks": []})
            ab["tracks"].append(x)
        albs = sorted((a_ for a_ in albs.values() if a_["tracks"]), key=lambda a_: a_.get("date", ""), reverse=True)
        anchor = {x["id"]: f"mu{len(mu_items) - i}" for i, x in enumerate(mu_items)}  # 오래된 곡부터 mu1 · mu2 …(찾기 · 공유 주소)
        sel, gi, blocks = ' class="sel"', 0, []
        for ai, ab in enumerate(albs):
            tr_s = sorted(ab["tracks"], key=lambda x: (x.get("no") or 999, x.get("date", "")))
            rows, lys = [], []
            for n, x in enumerate(tr_s):
                rows.append(f'<li id="{anchor[x["id"]]}" data-i="{gi}" data-src="{P}assets/music/{e(x["file"])}" data-cover="{img(x.get("cover") or ab.get("cover"))}"{sel if n == 0 else ""}>'
                            f'<span class="ma-n">{n + 1:02d}</span><span class="ma-ti">{ttl(x)}'
                            + (f'<small>{t("mu_from", poem=e(x["from_poem"]))}</small>' if x.get("from_poem") else "")
                            + f'</span><span class="mu-tm">{fmt(x.get("dur") or iso_secs(x.get("duration")))}</span>'
                            f'<button type="button" class="mu-pl" aria-label="{play}: {ttl(x)}">{MU_PLAY}</button></li>')
                lrc = parse_lrc(x.get(f"lrc_{lang}") or x.get("lrc"))  # 줄 시간표가 있는 곡만 따라가기(지금 부르는 줄만 먹 · 그 줄이 창 위 35% 자리로 · 줄을 누르면 그 자리부터 — main.js) · 없으면 전처럼 가사 전문
                if lrc:
                    lns = "".join('<span class="ma-gap"></span>' if not l_ else f'<button type="button" class="ma-ln" data-t="{t_:.2f}"><span class="ma-lx" aria-hidden="true">{fmt(t_) or "0:00"}</span>{e(l_)}</button>' for t_, l_ in lrc)
                    lys.append(f'<div class="ma-ly fol" data-i="{gi}"{"" if n == 0 else " hidden"}><h3 class="mu-k">{t("mu_lyrics")} · {ttl(x)}</h3><div class="ma-lw"><div class="ma-lt">{lns}</div></div></div>')
                elif x.get("lyrics") or x.get(f"lyrics_{lang}"):
                    lys.append(f'<div class="ma-ly" data-i="{gi}"{"" if n == 0 else " hidden"}><h3 class="mu-k">{t("mu_lyrics")} · {ttl(x)}</h3>{lyr(x)}</div>')
                gi += 1
            mins = max(1, round(sum(x.get("dur") or iso_secs(x.get("duration")) or 0 for x in tr_s) / 60))  # 11/19 duration(ISO · m4a 머리에서 어드민이 읽음)도 셈
            meta = " · ".join(y for y in (dtxt(ab["date"]) if ab.get("date") else "", t("mu_meta_1" if len(tr_s) == 1 else "mu_meta", n=len(tr_s), m=mins)) if y)
            kind = t("mu_kind_" + ab.get("kind", "album")) + (f' · {ab["date"][:4]}' if ab.get("date") else "")
            hid = ' id="music-t"' if ai == 0 else ""
            c0 = img(tr_s[0].get("cover") or ab.get("cover"))
            pre = ab.get("status") == "preparing" or ab.get("date", "") > day.isoformat()  # 발매 전(발매일이 빌드한 날보다 뒤 · status preparing) — 표지에 '준비 중'(유튜브 첫 편 썸네일과 같은 배지 · 11/17 동원 "준비중 띄워야지")
            vst = f' style="background-image:url({c0})"' if c0 else ""
            vy = f'<div class="ma-vy" aria-hidden="true"><i><b{vst}></b></i></div>'  # 11/23 표지 뒤 레코드판(Erased Tapes 꼴) — 재생하면 오른쪽으로 나와 33회전(1.8초에 한 바퀴) · main.js
            blocks.append(f'''    <div class="ma"><div class="ma-l"><div class="ma-st">{vy}<div class="ma-cv{" soon" if pre else ""}">{f'<img src="{c0}" alt="{e(loc(ab["cover_alt"]) if isinstance(ab.get("cover_alt"), dict) else ab.get("cover_alt") or "")}" loading="lazy" decoding="async"{focus_style(ab.get("cover_focus"))}>' if c0 else ""}{SOON if pre else ""}</div></div></div>
      <div class="ma-r"><p class="mu-k">{kind}</p><h2 class="mu-t"{hid}>{loc(ab["title"])}</h2><p class="mu-one">{e(S["name"])}</p>
      <ol class="ma-ol" aria-label="{t("mu_list")}">{"".join(rows)}</ol><p class="ma-meta">{meta}</p>{"".join(lys)}</div></div>''')
        if not blocks:
            blocks = [f'''    <div class="ma"><div class="ma-l"><div class="ma-cv soon">{SOON}</div></div>
      <div class="ma-r"><p class="mu-k">{mu_t("kicker")}</p><h2 class="mu-t" id="music-t">{mu_t("title")}</h2><p class="ma-empty">{mu_t("empty")}</p></div></div>''']
        dock = ("" if not mu_items else
                f'<div class="ma-dock" role="region" aria-label="{t("mu_player")}" hidden><div>'
                f'<button type="button" class="mu-pl" aria-label="{play}">{MU_PLAY}</button><b class="ma-now"></b>'
                f'<span class="mu-tm ma-cur">0:00</span><input class="ma-seek" type="range" min="0" max="1000" step="1" value="0" aria-label="{t("mu_seek")}">'
                f'<span class="mu-tm ma-dur"></span></div><audio preload="none"></audio></div>')
        return (f"""  <section id="music" aria-labelledby="music-t" data-play="{play}" data-pause="{pause}" data-ic-play='{MU_PLAY}' data-ic-pause='{MU_PAUSE}'>\n"""
                + "\n".join(blocks) + f"\n    {dock}\n  </section>\n")

    sec = {
        # 시집 쪽 h1(11/1 동원 버튼 "함께 넣어 (권장)" — 명품 사이트 조사 제안 ①: 상품 쪽 h1은 상품 이름): 이름 · 첫 시집 줄 + 큰 제목 + 작은 제목을 한 h1로 — 보이는 모양은 그대로(전엔 h1이 위 작은 줄뿐).
        # 휴대폰의 작은 제목은 책 옆(.side .hs — 읽기 도구에는 숨김)이 보이고, h1 안의 작은 제목(.hsl)은 휴대폰에선 화면 밖 글(읽기 도구만) · 768px부터 보임
        # 11/18 읽기 모드에서 시만(동원 버튼 "A 시만 깨끗이 (권장)"): 첫 화면 · 이달의 한 줄 · 팔레트에 rd-extra — Readability가 'extra'가 든 칸을 본문 후보에서 뺌(접근성 영향 없는 클래스만 · role은 바꾸지 않음)
        # 11/29 링크 점검(관리 화면 — 11/19부터 48곳 '열리지 않음'): 메뉴 '시집 뒷면' book/#back은 main.js가 읽는 주소라 자리가 없었음 → 첫 화면 맨 앞에 숨은 #back 표시(hidden — 화면 · 스크롤 그대로)
        # 12/8 시집 A+D(동원 "시집 페이지 맨 위에는 A 부분으로 하고 그 아래는 전부 D로" — 시안 기준/브랜드 시안/시집쪽시안_v1/A_고정덮기 · D_가로넘김):
        # 첫 화면 = A 고정 + 덮기(앞표지 + 큰 명조 제목이 sticky로 붙고, 아래 차례 판 머리가 살짝 보이다가 올라와 덮음 · 덮이는 동안 첫 화면이 물러남)
        # 덮는 판부터 아래는 D — 고정 가로 넘김 차례(#toc) · 「탁본」 펼쳐 읽기(#poem이 한 면 = 한 연 읽기 화면이 됨) · 이달의 한 줄 · 팔레트 · 사기(#bookcard)
        "home": f"""  <div class="bx-stage"><section id="home" class="bx-hero rd-extra" aria-label="{t("home_label")}">
    <div class="bx-hi"><figure class="bx-cov"><img src="{P}assets/img/cover.jpg" alt="{t("cover_alt", book=e(book["title"]) if en else e(book["title"]))}" width="600" height="881" fetchpriority="high" draggable="false"></figure>
      <div class="bx-tt"><h1 class="hh"><span class="kick"><span class="sr">{e(S["name"])} </span><span class="name" data-type="{e("|".join(typing_steps(L["ex_kick"])))}">{t("ex_kick")}</span></span>
      <span class="ht">{ht}</span><span class="hs">{hs}</span></h1>{paths("pl")}</div></div>
  </section>
  {bx_toc}</div>
""",  # 12/9 동원 "이것도 없애줘" — 이달의 한 줄 무대(#mline · stage[0]) 뺌 · 차례 카드의 월 꼬리표(li.mo)는 그대로
        # 11/18 시 칸은 <article>(따로 읽히는 한 편 — HTML 표준) — 읽기 모드 단추는 '긴 문단 · article' 글자 수로 뜨는데(Readability isProbablyReaderable) 한국어 시 행은 짧아 못 넘음 · 칸 전체로 899자(점수 27.5 > 20)
        # 「탁본」 — 스크립트가 있으면 D의 '펼쳐 읽기' 화면(차례 「탁본」 줄에서 clip-path로 펼쳐짐 · 한 면 = 한 연 · 끌어 넘김 · ← → · Esc) · 없으면 차례 아래 그대로 읽힘.
        # 길게 눌러 탁본 뜨기 · 세 줄 복사 출처 · 각주 · 읽은 사람의 한 줄은 그대로(같은 .poem · .ln)
        "poem": "",  # 12/13 동원 "탁본은 이제 읽을 수 없으니까" — 시 칸을 내지 않음(글은 content/poem*.txt에 남음)
        "palette": "  " + bx_buy + "\n",  # 12/9 동원 "이것도 없애줘" — 글자 팔레트 칸(#palette) 뺌 · 이 자리 이름은 사기 칸이 그대로 씀
        # 소개 허브(11/23) — 약력 → 연혁 → 갈래 문. '지금'(.now)은 시안대로 화면에서 빠짐(편집 중인 편은 유튜브 문 둘째 줄) — 관리 화면 미리 보기가 찾는 자리만 빈 채로 남김(.fn과 같은 까닭)
        "me": f"""  {tk}  <section id="me" class="hub" aria-labelledby="me-t">
    <div class="hi"><p class="hi-yrs" aria-hidden="true">{e(yg[0][0]) if yg else ""}—{e(yg[-1][0]) if yg else ""}</p><p class="label">{t("label_me")}</p><h2 class="h2" id="me-t">{t("me_h")}</h2><p class="bio">{e(S["tagline"])}</p><i class="hi-line" aria-hidden="true"></i></div>
    <div class="hflow"><div class="thread" aria-hidden="true"><i></i></div>
      <div class="years chron">{chron}</div>{fnb}<div class="now" hidden></div>
      <div class="gps" data-si="{t("si_work")}"><div class="gps-row">{doors_html}</div></div></div>
  </section>
""",
        "photo": f"""  <section id="photo" class="wallp" aria-labelledby="photo-t">
    <div class="wall xs"><div class="wl"><h2 class="sr" id="photo-t">{e(acc["handle"])}</h2>{f'<p class="wd">{e(acc["desc"])}</p>' if acc.get("desc") else ""}</div>
      {mp_stage}{mp_controls}
      <div class="xs-bar" role="group" aria-label="{t("wall_label", n=len(xs))}">{xs_strips}</div>
      {mp_scrub}{mp_hint}
      </div>
    <div class="caps" hidden>{"".join(caps)}</div>
  </section>
""",
        "video": vx_sec or f"""  <section id="video"{' class="solo"' if solo else ""} aria-labelledby="video-t">
    <p class="label">{t("label_video")}</p>
    <div class="l"><div class="ch2"><h2 id="video-t"{ko_attr if re.search("[가-힣]", ch["name"]) else ""}>{e(ch["name"])}</h2><span>{e(ch["desc"])}</span></div>{latest}
      <div class="vside">{info}{pastnone}<a class="buy" href="{e(ch["url"] + sub_)}" target="_blank" rel="noopener">{go} ↗</a></div></div>
    {"" if solo else f'<div class="r"><p class="sub">{t("past")}</p>{past}</div>'}
  </section>
""",
        "contact": f"""  <section id="contact" class="ct" aria-labelledby="contact-t">
    <h2 class="ct-h" id="contact-t" lang="en">{t("contact_title")}</h2>
    {ct_words}
  </section>
""",
        "rococo": rococo_sec(),
        "music": music_sec(),
        "guestbook": f"""  <section id="guestbook" class="gx" data-mode="{"read" if gbook and not worker else "empty"}"{" data-one" if len(gbook) == 1 and not worker else ""}{" data-worker" if worker else ""} aria-labelledby="guestbook-t">
    <div class="gx-ink" aria-hidden="true"></div>
    <h2 class="sr" id="guestbook-t">{t("gb_h")}</h2>
    {guest}
  </section>
{book_guest}""",
    }
    # 지난번 뒤 새로 생긴 것 점(11/3 동원 '다정한 UX' ⑥ → 칸 정의 `기준/웹사이트 새것 점 칸 정의_v1.md` → 목업 새것점시안_v1 'A 먹 점 6px (권장)'):
    # 쪽마다 지금 보이는 항목 열쇠의 지문(sha1 8자) — 판과 상관없이 한국어 원고 기준(번역만 고친 것은 새것 아님) · 모든 쪽에 다섯 쪽 표(#nw)를 실어 main.js가 이 기기의 지난 지문과 견줌
    # 12/17 '준비 중' 페이지 — 원래 내용은 그대로 두고 soon 칸이 켜진 동안만 안내로 바꿔 끼움
    for k_ in ("video", "music", "rococo"):
        if not page_soon(site, k_):
            continue
        name_ = e(L["nav"][{"video": 3, "music": 7, "rococo": 6}[k_]])
        more = f'<a class="wait-l" href="{e(ch["url"])}" target="_blank" rel="noopener">{t("sn_video_ch")} ↗</a>' if k_ == "video" else ""
        sec[k_] = (f'  <section id="{k_}" class="wait" aria-labelledby="{k_}-t"><p class="wait-k"><i aria-hidden="true"></i>{t("coming")}</p>'
                   f'<h2 class="wait-h" id="{k_}-t">{t(f"sn_{k_}")}</h2><p class="wait-n">{name_}</p>{more}</section>\n')

    def mark(*keys):
        return hashlib.sha1("\n".join(map(str, keys)).encode("utf-8")).hexdigest()[:8]
    open_months = [m["month"] for m in mk if m["month"] <= day.strftime("%Y-%m")]
    nwm = {"": mark(tb["now"].get("updated", ""), len(tb["years"].get("items", []))),
           "book": mark(*sorted(open_months)[-1:],
                        *([pin["date"] + pin["text"][:20]] if pin else [])),  # 읽은 사람의 한 줄(11/3)이 바뀌면 시집 쪽에 점
           "photo": mark(*[x.get("file", "") for x in photos.get("items", [])]),
           "video": mark((videos.get("upcoming") or {}).get("title", ""), *[x.get("youtube_id", "") for x in videos.get("items", [])]),
           "rococo": mark(RC.get("status", ""), *(RC.get("stores") or {}).values(), *(RC.get("beta") or {}).values()),  # 로코코(11/15) — 상태 · 스토어 · 베타 링크가 바뀌면 점
           "music": mark(*[x["id"] for x in mu_items]),  # 음악(11/17) — 새 곡이 생기면 점
           "guestbook": mark(*[x["date"] + x["text"][:20] for x in gbook])}
    nw_js = json.dumps(nwm, separators=(",", ":"))
    if page_soon(site, "video"):
        ix["video"] = [x for x in ix["video"] if not x[3].startswith("#v-")]
    if page_soon(site, "rococo"):
        ix["rococo"] = []
    items = [list(x) for k in ix for x in ix[k]]
    top_of = {"": "me", "book": "poem", "photo": "photo", "video": "video", "music": "music", "rococo": "rococo", "guestbook": "guestbook", "contact": "contact"}  # 메뉴 이름 · 쪽 제목에 쓰는 칸

    def page(k):
        R = "../" if k else ""  # 이 판 맨 위(소개)까지
        PP = R + ("../" if tr_ else "")  # docs 맨 위(assets · 아이콘)까지
        kp = f"{k}/" if k else ""
        url = f"{base}{'/' + lang if tr_ else ''}/{kp}"
        # 검색 결과 이동 경로(11/4 동원 '④ 넣기 (권장)' — Schema.org BreadcrumbList · 구글 결과에 'namdongwon.com › 시집'): 첫 화면(이름) › 이 쪽 — 첫 화면은 없음
        # 쪽마다 덧붙는 구조화 데이터(11/19 어드민 칸 보강 — 칸 정의 v1 7절 7 · 8 · 9): 사진 · 스틸 ImageObject(출처 · 쓰는 조건이 있을 때만) ·
        # 음악 MusicRecording(길이 · digitalSourceType — 화면 글에는 안 씀) · 영상 VideoObject(published_at이 찼을 때만 — 유튜브 API가 나중에 채움)
        pld = []
        if k == "photo":
            for p_ in PH["items"]:
                o_ = image_ld(f'{base}/assets/img/photos/{Path(p_["file"]).stem}.{photo_pick(psrc(p_))[0]}', p_, p_.get("alt") or "")
                if o_:
                    pld.append(o_)
        if k == "video" and not page_soon(site, "video"):
            u_raw = videos.get("upcoming") or {}
            if u_raw.get("thumb"):
                o_ = image_ld(f"{base}/assets/img/next.jpg", u_raw, u_raw.get("title", ""))
                pld += [o_] if o_ else []
                for i_ in range(1, len(u_raw.get("stills", [])) + 1):
                    o_ = image_ld(f"{base}/assets/img/stills/{i_}.jpg", u_raw)
                    pld += [o_] if o_ else []
            for v_ in V["items"]:
                if v_.get("published_at") and v_.get("youtube_id"):
                    vo = {"@type": "VideoObject", "name": v_["title"], "uploadDate": v_["published_at"], "description": v_.get("title", ""),
                          "thumbnailUrl": f'https://i.ytimg.com/vi/{v_["youtube_id"]}/hqdefault.jpg', "embedUrl": f'https://www.youtube.com/embed/{v_["youtube_id"]}',
                          "url": f'https://www.youtube.com/watch?v={v_["youtube_id"]}'}
                    if iso_secs(v_.get("duration")):
                        vo["duration"] = v_["duration"]
                    pld.append(vo)
        if k == "music":
            for x_ in mu_items:
                d_ = x_.get("duration") or (f'PT{int(x_["dur"]) // 60}M{int(x_["dur"]) % 60}S' if x_.get("dur") else "")
                mo = {"@type": "MusicRecording", "name": (x_.get(lang) or {}).get("title") or x_.get("title", ""), "byArtist": {"@id": me}}
                if d_:
                    mo["duration"] = d_
                if x_.get("digital_source_type"):
                    mo["digitalSourceType"] = DST_URL + x_["digital_source_type"]
                if license_url(x_):
                    mo["license"] = license_url(x_)
                pld.append(mo)
        pg_ld = ('\n<script type="application/ld+json">' + json.dumps({"@context": "https://schema.org", "@graph": pld}, ensure_ascii=False).replace("</", "<\\/") + "</script>") if pld else ""
        crumb = ("" if not k else '\n<script type="application/ld+json">' + json.dumps({"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": S["name"], "item": f"{base}{'/' + lang if tr_ else ''}/"},
            {"@type": "ListItem", "position": 2, "name": L["nav"][secs.index(top_of[k])], "item": url}]}, ensure_ascii=False).replace("</", "<\\/") + "</script>")  # '</'는 '<\/'로(11/16 보안 점검 — 원고 값에 '</script>'가 있어도 칸이 끊기지 않게)
        bpg = k == "book"
        logo_pre = f'<link rel="preload" href="{P}assets/fonts/{LOGO_FONT[0]}" as="font" type="font/woff2" crossorigin>' + "\n"  # 표장 글꼴(2.5KB · 11/19 0시) — 시집 쪽 밖에서도 미리(f-string 안 백슬래시는 3.9에서 안 됨 — 밖에서 만듦)

        def link(pg):  # 같은 판의 쪽 주소 — 이 쪽에서 본 상대 주소
            return "./" if pg == k else R + (f"{pg}/" if pg else "") or "./"

        def go(href):  # 칸 자리(#id) → 이 쪽에서 본 주소: 같은 쪽이면 그대로 · 다른 쪽이면 그 쪽 주소(그 쪽 맨 위 칸이면 # 없이 — 시집 쪽은 문 · 첫 화면부터)
            if href.startswith("~R~"):
                return R + href[3:]
            if not href.startswith("#") or href == "#main":
                return href
            pg = page_of(href[1:])
            if pg == k:
                return href
            return link(pg) if PAGES[pg][0] == href[1:] else link(pg) + href
        # 맨 위 띠: 메뉴 넷(소개 · 시집 · 인스타그램 · 유튜브 — 쪽 차례와 같게, 지금 쪽은 먹 · 밑줄 · aria-current) | 언어 · 찾기 · [연락하기](10/28 차례 그대로)
        nav = "".join(f'<a href="{link(pg)}" data-pg="{pg}"' + (' class="on" aria-current="page"' if pg == k else "") + f'>{e(navname[top_of[pg]])}</a>'
                      # 메뉴 펼침 키보드 단추(11/15 동원 버튼 "① 메뉴 펼침 키보드 (권장)" — 애플 실측 꼴: 메뉴 링크 다음 ⌄ 단추, 초점일 때만 보임 · Enter로 #mm 그 쪽 칸 · main.js)
                      + f'<button type="button" class="mmk" data-mk="{pg}" aria-expanded="false" aria-controls="mm" aria-label="{t("mm_open", page=e(navname[top_of[pg]]))}">{MK_CARET}</button>'
                      for pg in NAV_PG)  # data-pg — 새것 점(11/3)이 쪽을 앎
        # 맨 위 띠(10/31 동원 "gnb 이거 있잖아 가운데로 넣어" · "언어 설정 하단 푸터로 빼"): 이름 | 메뉴 넷(가운데) | 찾기 · [연락하기] — 언어는 바닥글 판권면 '언어' 줄로
        # 11/18 맨 위 줄 언어(동원 "gnb 검색 옆에다 두는 게 나을까?" → 시안 기준/브랜드 시안/UX여섯째시안_v1/⑭ → "A는 좋긴한데 … 검색 오른쪽 왼쪽" → 버튼 "A-2 검색 왼쪽 (권장)"):
        # 바닥글과 같은 '🌐 KOR ▾'를 찾기 왼쪽에 · 목록은 아래로 펼침(.lsw-top) · 넓은 창(메뉴가 보이는 폭)에서만 — 휴대폰 · 태블릿은 메뉴 맨 아래 언어 줄 · 바닥글은 그대로
        act = language_picker(LANG3[lang], "lsw lsw-top")  # 11/18 동원 — 맨 위 줄은 'KOR ▾' 글자만
        act += f'<button type="button" class="sq" aria-label="{t("search_label")}" aria-haspopup="dialog">{SEARCH_ICON}<span class="sqt" aria-hidden="true">{t("search_label")}</span></button>'  # 사이트 안 찾기(10/26) · 11/18 1280부터 빈 칸 꼴(.sqt — NN/g 넓은 창은 보이는 글 칸)
        act += f'<a class="cta{" on" if k == "contact" else ""}" href="{link("contact")}"' + (' aria-current="page"' if k == "contact" else "") + f'>{t("nav_cta")}</a>'  # 연락하기 — 먹 채운 상자(연락 쪽에선 맨 위에서도 먹 — 지금 쪽 표시)
        # 휴대폰 메뉴 단추의 목록(11/1 밤 동원 버튼 "B 메뉴 단추"): 메뉴와 같은 쪽 · 같은 차례, 쪽 이름만 큰 명조로(동원 "url 은 빼") — 띠 밖(</header> 뒤)에 둠: 띠의 흐림(backdrop-filter)이 안쪽 fixed를 띠 높이에 가둠
        # 11/18 휴대폰 · 태블릿 메뉴 맨 아래 언어 줄(전엔 메뉴에 언어가 없어 바닥글까지 내려가야 했음) — 지금 판은 굵은 글자 · 다른 판은 같은 쪽 그 판으로(~L:말~ · .lang이라 보던 칸으로도)
        mlang = (f'<p class="mlang" role="group" aria-label="{t("lng_pick")}">{GLOBE_ICON}' + "".join(f'<span aria-current="true" lang="{x}">{LANG_NAME[x]}</span>' if x == lang else f'<a class="lang" href="~L:{x}~" hreflang="{x}" lang="{x}">{LANG_NAME[x]}</a>' for x in LANGS) + '</p>')
        mnu = "".join(f'<li><a href="{link(pg)}" data-pg="{pg}"' + (' aria-current="page"' if pg == k else "") + f'>{e(navname[top_of[pg]])}</a></li>' for pg in NAV_PG)
        lang_href = {x: f'{PP}{"" if x == "ko" else x + "/"}{kp}' for x in others}  # 같은 쪽의 다른 판 — 바닥글 '언어' 줄(~L:말~)
        ptitle = title if not k else f'{L["nav"][secs.index(top_of[k])]} — {S["name"]}'
        tab = S["logo"] if not k else f'{S["logo"]} — {L["nav"][secs.index(top_of[k])]}'  # 탭 제목은 표장 먼저(11/3 동원 "내 지금 웹사이트 이렇게 나오는 것도 바꾸자" → 목업 탭제목시안_v1 'B 표장만') — 링크 미리보기(og) · 읽기 도구용 h1은 이름 · 소개 그대로
        h1 = "" if bpg else f'<h1 class="sr">{e(S["name"] if not k else ptitle)}</h1>\n'  # 시집 쪽은 첫 화면 h1(이름 · 첫 시집) 그대로, 다른 쪽은 읽기 도구용 쪽 제목
        oimg, otitle, odesc = (og_img, og_title, og_poem) if k == "book" else (f"og-{lang}.jpg" if tr_ else "og.jpg", ptitle, S["description"])
        if not k:  # 첫 화면(11/21 'B 첫 화면 닮은 카드' · '이름 한 줄 + 첫 화면 문장'): 책 카드 기간에도 첫 화면 카드 — 제목은 이름 한 줄, 설명은 첫 화면 CREATIVE STUDIO 아래 문장(tk_about)
            oimg, odesc = (f"og-home-{lang}.jpg" if tr_ else "og-home.jpg"), L["tk_about"].format(city=L["tk_city"])
        if k in OG_PAGES:  # 쪽마다 공유 카드(11/4) — 그 쪽 그림 · 그 쪽 한 줄
            oimg, odesc = (f"og-{k}-{lang}.jpg" if tr_ else f"og-{k}.jpg"), og_page_text(site, photos, lang, k)[1]
        so = seo.get(f"/{kp}", {})
        stitle, sdesc = (so.get("title") or "").strip(), (so.get("desc") or "").strip()
        desc = sdesc or S["description"]
        odesc = odesc or desc
        if stitle:
            tab = stitle
        if not (card and k == "book"):
            otitle, odesc = stitle or otitle, sdesc or odesc
        sidx = json.dumps([[*x[:3], go(x[3]), *x[4:]] for x in items], ensure_ascii=False).replace("</", "<\\/")
        body = "".join(sec[s] for s in PAGES[k])
        # 12/13 동원 "이 다음 페이지 이것도 빼도 될 거 같아" — 쪽 끝 다음 쪽 카드(11/3~)를 모든 쪽에서 뺌
        ld_js = json.dumps(ld, ensure_ascii=False).replace("</", "<\\/")  # '</'는 '<\/'로(11/16 보안 점검) — 파이썬 3.9는 f-string 안에 \\를 못 씀
        html_ = f"""<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="format-detection" content="telephone=no">
<title>{e(tab)}</title>
<meta name="description" content="{e(desc)}"><meta name="author" content="{e(S["name"])}">{"" if tr_ else verify_tags(site)}
<link rel="canonical" href="{e(url)}">
<link rel="alternate" hreflang="ko" href="{e(base)}/{kp}">
<link rel="alternate" hreflang="en" href="{e(base)}/en/{kp}">
<link rel="alternate" hreflang="ja" href="{e(base)}/ja/{kp}">
<link rel="alternate" hreflang="ru" href="{e(base)}/ru/{kp}">
<link rel="alternate" hreflang="es" href="{e(base)}/es/{kp}">
<link rel="alternate" hreflang="fr" href="{e(base)}/fr/{kp}">
<link rel="alternate" hreflang="x-default" href="{e(base)}/{kp}">
<link rel="alternate" type="application/rss+xml" title="{e(S["name"])}" href="{e(base)}{"/" + lang if tr_ else ""}/feed.xml">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{e(S["name"])}">
<meta property="og:url" content="{e(url)}">
<meta property="og:title" content="{e(otitle)}">
<meta property="og:description" content="{e(odesc)}">
<meta property="og:image" content="{e(base)}/assets/{oimg}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{e(otitle)}">
<meta property="og:locale" content="{L["og_locale"]}">
{"".join(f'<meta property="og:locale:alternate" content="{ui["og_locale"][x]}">{chr(10)}' for x in others)}<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="{P}favicon.svg?v={ICON_V}" type="image/svg+xml">
<link rel="icon" href="{P}favicon-32.png?v={ICON_V}" sizes="32x32" type="image/png">
<link rel="icon" href="{P}favicon-192.png?v={ICON_V}" sizes="192x192" type="image/png">
<link rel="apple-touch-icon" href="{P}apple-touch-icon.png?v={ICON_V}">
<link rel="manifest" href="{"/" + lang + "/" if tr_ else "/"}manifest.webmanifest">
<meta name="apple-mobile-web-app-title" content="NAM DONGWON">
{TURBO_HEAD if k in TURBO_PG else ""}{HEAD_JS if bpg else HEAD_JS_PLAIN}{PAGE_SHARE_JS}
{SPEC_RULES}
{preload if bpg else logo_pre}<link rel="stylesheet" href="{P}assets/style.css">
<script type="application/ld+json">{ld_js}</script>{crumb}{pg_ld}
</head>
<body>
{door if bpg else ""}
<a class="skip" href="#main">{t("skip")}</a>
<header class="top"><a class="logo" href="{link("")}">{e(S.get("logo") or S["name"])}</a><button type="button" class="mb" aria-expanded="false" aria-controls="mnu" data-open="{t("menu")}" data-close="{t("close")}">{t("menu")}</button>
  <nav aria-label="{t("nav_label")}">{nav}</nav><div class="act">{act}</div></header>
<nav class="mnu" id="mnu" aria-label="{t("nav_label")}" hidden><ol>{mnu}</ol>{mlang}</nav>{mega}
<main id="main">
{h1}{body}</main>{BOOK_READY_JS if bpg else ""}
<footer class="foot">{colo}</footer>
<button type="button" class="totop" aria-label="{t("totop")}" hidden><svg viewBox="0 0 8 6" aria-hidden="true" focusable="false"><path d="M.4 4.8 4 1.2l3.6 3.6"/></svg></button><button type="button" class="totop tobot" aria-label="{t("tobot")}" hidden><svg viewBox="0 0 8 6" aria-hidden="true" focusable="false"><path d="M.4 4.8 4 1.2l3.6 3.6"/></svg></button>
{sheet if bpg else ""}
{pv if k == "photo" else ""}{srch}<script id="sidx" type="application/json">{sidx}</script><script id="nw" type="application/json">{nw_js}</script>
<script id="ui" type="application/json">{ui_js}</script>
{f'<script src="{P}assets/turbo.js" defer data-turbo-eval="false"></script>{chr(10)}' if k in TURBO_PG else ""}<script src="{P}assets/main.js" defer data-turbo-eval="false"></script>{MAIN_ERR_JS}
<script src="{P}assets/cursor.js" defer data-turbo-eval="false"></script>
{consent_html(L, ga, urlparse(base).netloc or base, clarity(site), cf_consent(site)).replace('href="~R~privacy/"', 'href="/' + (lang + '/' if tr_ else '') + 'privacy/"').replace('href="#cz-sv3"', 'href="~CZSK~"').replace(' data-turbo-permanent hidden>', f' data-lang="{lang}" data-turbo-permanent hidden>', 1) + f'<script src="{P}assets/consent.js" defer data-turbo-eval="false"></script>{chr(10)}' if ga else ""}{gc_tag}</body>
</html>
"""
        html_ = re.sub(r'href="(#[\w-]+)"', lambda m: f'href="{go(m.group(1))}"', html_)  # 칸 사이 링크(첫 화면 '「탁본」 읽기' · 차례 · 찾기 추천 …)를 쪽 주소로
        html_ = html_.replace("~P~", PP).replace("~R~", R).replace("~CZSK~", "#cz-sv3")  # 11/21 동의 창(#cz)은 페이지를 갈아 끼워도 그대로 남아(Turbo permanent) 안 링크가 페이지마다 같아야 함 — 처리방침은 뿌리부터(/privacy/ · /en/privacy/) · '저장으로 건너뛰기'는 #만(위 칸 사이 링크 바꾸기에서 뺌)
        for x, href in lang_href.items():
            html_ = html_.replace(f"~L:{x}~", href)
        return html_
    return {k: page(k) for k in PAGES}


# 처리방침 고르개 닫기(11/20) — 바깥을 누르거나 Esc면 닫힘 · 하나를 열면 다른 하나는 닫힘(동원 "다른 곳 마우스 눌러도 나갈 수 있게 … 전부 다" — 이 쪽은 main.js가 없어 따로 몇 줄)
PPV_JS = ('<script data-turbo-eval="false">(function(){var D=[].slice.call(document.querySelectorAll(".ppv-d"));function shut(x){D.forEach(function(d){if(d!==x)d.open=false})}'
          'D.forEach(function(d){d.addEventListener("toggle",function(){if(d.open)shut(d)})});'
          'document.addEventListener("click",function(e){D.forEach(function(d){if(d.open&&!d.contains(e.target))d.open=false})});'
          'document.addEventListener("keydown",function(e){if(e.key==="Escape")D.forEach(function(d){if(d.open){d.open=false;d.querySelector("summary").focus()}})})})();</script>')


# 처리방침 '← 돌아가기'(11/20 동원 "남동원으로 이상한 거 같아 돌아가기나 나가기 아니면 뭐 닫기 이런 거로") — 우리 사이트에서 왔으면 보던 쪽으로(뒤로 가기) · 밖에서 바로 왔으면 링크 그대로 첫 화면으로
PPB_JS = ('<script data-turbo-eval="false">(function(){try{var r=document.referrer&&new URL(document.referrer);if(!r||r.origin!==location.origin||history.length<2)return;'
          '[].forEach.call(document.querySelectorAll(".ppt .ppb,.pp .back .buy"),function(a){a.addEventListener("click",function(e){if(e.button||e.metaKey||e.ctrlKey||e.shiftKey)return;e.preventDefault();history.back()})})}catch(x){}})();</script>')


def privacy_versions():
    # 11/20 처리방침 지난 판(동원 "toss.im/privacy-policy?id=… 이런식으로 우리도 좀 깔끔하게 관리" → 시안 처리방침정리시안_v1 → 버튼 "A 토스식"):
    # content/privacy_versions/<시행일>.json 한 장 = 그 시행일(updated)로 올라간 마지막 원고 — 10/27 · 11/1 · 11/2 · 11/7은 git 기록에서 채움(11/20) · 앞으로는 진짜 빌드가 updated가 바뀌면 그날 판을 남김
    d = CONTENT / "privacy_versions"
    out = {}
    if d.is_dir():
        for f in sorted(d.glob("*.json")):
            try:
                out[f.stem] = json.loads(f.read_text(encoding="utf-8"))
            except ValueError:
                pass
    return out


def page_privacy(site, lang, ver=None):
    # 개인정보 처리방침 한 쪽(10/27 — 방명록 · 문의 폼을 켜기 전에, 초안 `기준/개인정보 처리방침 초안_v1.md`). content/privacy.json이 없으면 만들지 않음.
    # 한국어 docs/privacy/ · 영어 docs/en/privacy/ · 일본어 docs/ja/privacy/(11/1) — 검색에는 내지 않음(noindex) · 고른 화면(어두운 모드)은 첫 그림 전에 · 글자는 사이트 글꼴(쓰인 글자 모으기에 함께 넣음)
    if not (CONTENT / "privacy.json").exists():
        return None
    P, en, tr_ = load("privacy.json"), lang == "en", lang in TR
    VS = privacy_versions()
    p = VS[ver] if ver else P  # 지난 판이면 그 판 원고 · 화면 말(ver_ui · history · back · title)은 늘 지금 원고에서
    worker = guestbook_worker(site) if not ver else None
    preview = None  # 12/17 새 방명록 내용은 privacy.json 본문(12/17 판)에 합침
    if ver and lang not in p["title"]:
        return None  # 그 판에 이 말이 아직 없었음(일본어판 11/1 · 러시아어판 11/2 판부터 …)
    g = lambda d: e(d["en"] if en else d[lang] if lang in TR and d.get(lang) else d["ko"])  # noqa: E731 — 일본어 · 러시아어(11/6)가 아직 없는 줄은 한국어(빈 칸 알림은 ja_gaps)
    R = ("../../" if tr_ else "../") + ("../" if ver else "")  # 쪽 자리에서 docs/ 맨 위까지 — 지난 판은 /privacy/<시행일>/로 한 칸 더 깊음
    current_labels = load("ui.json")["privacy_lang_current"] if ver else {}
    def same_version(x):
        return bool(ver and x in VS[ver]["title"])
    def lhref(x):
        root = R + ("" if x == "ko" else x + "/") + "privacy/"
        return root + (f"{ver}/" if same_version(x) else "")
    def language_label(x):
        return e(current_labels[x]) if ver and not same_version(x) else LANG_NAME[x]
    pp_foot = FOOT.get(lang, "")  # 12/8 푸터 F — 모든 쪽에 같은 바닥글(처리방침에도)
    if pp_foot:
        pp_foot = pp_foot.replace("~R~", "../" + ("../" if ver else ""))
        for x_ in LANGS:
            pp_foot = pp_foot.replace(f"~L:{x_}~", lhref(x_))
            pp_foot = pp_foot.replace(f'{FLAG_ICON[x_]}{LANG_NAME[x_]}</span>',
                                      f'{FLAG_ICON[x_]}{language_label(x_)}</span>')
        pp_foot = f'<footer class="foot">{pp_foot}</footer>'
    up = "../../" if ver else "../"  # 그 판 첫 화면(한국어 / · 영어 /en/ …)
    VU = P.get("ver_ui", {})
    base = site["base_url"].rstrip("/")
    d = date.fromisoformat(p["updated"])
    when = f"{MONTHS[d.month - 1]} {d.day}, {d.year}" if en else esday(d) if lang == "es" else frday(d) if lang == "fr" else rday(d) if lang == "ru" else jday(d) if tr_ else f"{d.year}년 {d.month}월 {d.day}일"
    # when이 붙은 줄은 그것을 켰을 때만(방문 셈 when "goatcounter" · 방명록 when "guestbook" — 10/27) · 칸에 보일 줄이 없으면 그 칸의 empty 한 줄 · 방문 셈을 켜면 첫 문단도 lead_counted로
    # GA4(11/1): when "ga4" 줄은 켰을 때만 · unless "ga4" 줄('쿠키를 쓰지 않습니다' · 저장소 둘)은 켜면 숨김 · 첫 문단은 lead_ga · 동의 창과 '쿠키 설정'(동의를 거두는 곳)도 이 쪽에
    ga = ga4(site)
    on = {"goatcounter": bool(goatcounter(site)), "ga4": bool(ga), "clarity": bool(clarity(site)), "cfwa": bool(cf_beacon(site)), "guestbook": not worker and bool(site["contact"].get("guestbook_formspree_id") or gform(site)),
          "youtube": bool((load("videos.json") if (CONTENT / "videos.json").exists() else {}).get("items"))}  # 영상 칸 재생(유튜브 퍼가기 재생기 — 11/7 관리 화면 개인정보 데이터 맵 실측) — 실린 영상이 있을 때만
    def shown(section_number, items):
        if preview:
            items = preview["sections"].get(str(section_number), []) + [
                item for item in items if not item.get("legacy_guestbook_storage")
            ]
        return [i for i in items if on.get(i.get("when"), True) and not on.get(i.get("unless"), False)]
    lead = p["lead_ga"] if on["ga4"] and p.get("lead_ga") else p["lead_counted"] if on["goatcounter"] and p.get("lead_counted") else p["lead"]
    if preview:
        lead = preview["lead"]
    # 하9 — 목록 안 가운뎃점(이름 · 메일 · 내용)이 줄 머리로 가지 않게 앞 낱말에 붙임
    dotb = lambda h: re.sub(r"(?<![\w/.])(policies\.google\.com/privacy)", r'<a href="https://\1" target="_blank" rel="noopener">\1</a>', h.replace(" · ", NB + "· "))  # Google 처리방침은 눌러 가게(YouTube API 서비스 정책 III.A.2 '링크')
    # 8절 보호책임자 메일(11/18 동원 버튼 '메일 주소 (권장)') — 원문엔 {mail}만, 주소는 site.json contact.email에서 글자 참조(&#nn;)로 넣어 긁는 봇을 덜 탐(연락 쪽 .ml과 같은 뜻 · 이 쪽은 main.js가 없어 글자 참조로)
    em = site["contact"].get("email") or {}
    mref = "".join(f"&#{ord(ch)};" for ch in f'{em.get("user", "")}@{em.get("domain", "")}') if em.get("user") else ""
    mail = f'<a href="&#109;&#97;&#105;&#108;&#116;&#111;&#58;{mref}">{mref}</a>' if mref else ""
    dotb_m = lambda h: dotb(h).replace("{mail}", mail)  # noqa: E731
    secs = "".join(f'<h2 id="s{n}">{g(x["h"])}</h2><ul>{"".join(f"<li>{dotb_m(g(i))}</li>" for i in (shown(n, x["items"]) or [x["empty"]] * ("empty" in x)))}</ul>' for n, x in enumerate(p["sections"], 1))
    # 11/20 토스식(시안 처리방침정리시안_v1 'A'): 목차(누르면 그 절) · 마지막 절 '시행일 및 변경 이력' · 위에 언어 · 시행일 고르개(지난 판 보기) — 고르개는 <details>(이 쪽은 main.js가 없어 스크립트 없이도 열림)
    def fday(iso):
        x = date.fromisoformat(iso)
        return f"{MONTHS[x.month - 1]} {x.day}, {x.year}" if en else esday(x) if lang == "es" else frday(x) if lang == "fr" else rday(x) if lang == "ru" else jday(x) if tr_ else f"{x.year}. {x.month:02d}. {x.day:02d}"
    cur = P["updated"]
    dates = sorted({*VS, cur}, reverse=True)
    dates = [x for x in dates if x == cur or lang in VS[x]["title"]]  # 이 말이 있던 판만
    me = ver or cur
    n9 = len(p["sections"]) + 1  # 번호는 그 판 절 수 + 1(지난 판은 절이 다섯이라 6.)
    h9 = (f"{chr(0x245F + n9)} " if g(p["sections"][0]["h"]).startswith("①") else f"{n9}. ") + g(VU["h9"]) if VU.get("h9") else ""  # 11/28 토스 말투 — 그 판 그 말의 첫 절이 ①~⑧ 꼴이면 ⑨(지금 한국어판), 1. 꼴이면 9.(다른 말 · 지난 판)
    hist = [x for x in P.get("history", []) if x["date"] <= me]
    log_li = "".join('<li><time datetime="' + x["date"] + '">' + fday(x["date"]) + "</time><span>" + g(x["note"]) + "</span></li>" for x in hist)
    sec9 = ('<h2 id="s' + str(len(p["sections"]) + 1) + '">' + h9 + '</h2><p class="ppv-now">' + g(VU["this"]).replace("{d}", fday(me)) + '</p><ul class="ppv-log">' + log_li + "</ul>") if h9 and not preview else ""
    if sec9:
        secs += sec9
    heads = re.findall(r'<h2 id="(s\d+)">(.*?)</h2>', secs)
    toc_li = "".join('<li><a href="#' + i + '">' + t_ + "</a></li>" for i, t_ in heads)
    toc = ('<nav class="ppv-toc" aria-labelledby="ppv-toc-t"><p id="ppv-toc-t">' + g(VU["toc"]) + "</p><ol>" + toc_li + "</ol></nav>") if VU.get("toc") else ""
    def vhref(x):  # 이 말의 그 판 주소(이 쪽에서 본 상대 주소)
        return f'{up}privacy/' + ("" if x == cur else f"{x}/")
    lng = [lang] + [x for x in LANGS if x != lang]
    eff = lambda x: g(VU["eff"]).replace("{d}", fday(x)) + (g(VU["cur"]) if x == cur else "")  # noqa: E731
    lang_d = (f'<details class="ppv-d ppv-l"><summary><span class="sr">{g(VU["lang"])}: </span><span lang="{lang}">{LANG_NAME[lang]}</span></summary><ul>'
              + "".join(f'<li><a class="ppv-o" href="{lhref(x)}" lang="{x}" hreflang="{x}"' + (' aria-current="page"' if x == lang else "") + f'><span class="ln">{FLAG_ICON[x]}{language_label(x)}</span></a></li>' for x in lng) + '</ul></details>')
    ver_d = (f'<details class="ppv-d ppv-v"><summary><span class="sr">{g(VU["ver"])}: </span>{eff(me)}</summary><ul>'
             + "".join(f'<li><a class="ppv-o" href="{vhref(x)}"' + (' aria-current="page"' if x == me else "") + f'>{eff(x)}</a></li>' for x in dates) + '</ul></details>')
    date_display = f'<p class="ppv-now">{g(preview["effective"])}</p>' if preview else ver_d
    sels = f'<div class="ppv-sel">{date_display}{lang_d}</div>' if VU.get("eff") else ""  # 11/20 동원 "토스처럼 … 업데이트 날짜 왼쪽 언어 선택은 오른쪽" — 시행일 넓게 왼쪽 · 언어 좁게 오른쪽(좁은 화면은 언어 위)
    oldbar = f'<p class="ppv-old"><a href="{vhref(cur)}">{g(VU["old"])}</a></p>' if ver else ""
    # 다른 판 처리방침 — 11/1 일본어판부터 둘(한국어 · English · 日本語 가운데 지금 판 빼고 같은 차례) · 낱말은 그 말 제 이름(판권면 언어 줄과 같음)
    oth = "".join(f'<a class="oth" href="{lhref(x)}" lang="{x}" hreflang="{x}">{language_label(x)}</a>' for x in LANGS if x != lang)
    cz = ckp = ""
    if ga:
        Lp = ui_lang(load("ui.json"), lang)
        # 동의 창 안 '처리방침' 링크(~R~privacy/)는 그 판의 처리방침으로 — 영어 · 일본어판은 '../'(/en/privacy/ · /ja/privacy/) · 한국어판은 R(11/1 영어판이 한국어 처리방침으로 가던 것 고침)
        cz = (consent_html(Lp, ga, urlparse(base).netloc or base, clarity(site), cf_consent(site)).replace('href="~R~privacy/"', f'href="/{lang + "/" if tr_ else ""}privacy/"').replace("~R~", up if tr_ else R)
              .replace(' data-turbo-permanent hidden>', f' data-lang="{lang}" data-turbo-permanent hidden>', 1) + f'<script src="{R}assets/consent.js" defer data-turbo-eval="false"></script>\n')  # 11/21 이어 받기 — 메뉴 페이지와 같은 창(처리방침 링크 뿌리부터 · 판 표시)
        ckp = f'<p class="ckp"><button type="button" class="cz-open">{e(Lp["cz_open"])}</button></p>\n'
    return f"""<!doctype html>
<html lang="{lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
{TURBO_HEAD}{PAGE_SHARE_JS}<title>{e(site["logo"])} — {g(P["title"])}{" · " + fday(ver) if ver else ""}</title><meta name="robots" content="noindex">
<link rel="canonical" href="{e(base)}{"/" + lang if tr_ else ""}/privacy/"><meta name="theme-color" content="#ffffff">
<link rel="icon" href="{R}favicon.svg?v={ICON_V}" type="image/svg+xml"><link rel="stylesheet" href="{R}assets/style.css">
<script data-turbo-eval="false">try{{var t=localStorage.getItem("theme");if(t==="dark"||t==="system")document.documentElement.setAttribute("data-theme",t);if(localStorage.getItem("motion")==="reduce")document.documentElement.setAttribute("data-motion","reduce")}}catch(x){{}}{CUR_EARLY}</script></head>
<body><div class="ppt"><a class="ppl" href="{up}">{e(site.get("logo") or site["name"])}</a><a class="ppb" href="{up}">{g(P["back"])}</a></div><main class="pp">
<h1 class="h2">{g(P["title"])}</h1>
{oldbar}{sels}<p class="lead">{g(lead)}</p>
{ckp}{toc}{secs}
{"" if sec9 or preview else f'<p class="up">{g(p["updated_label"])} <time datetime="{d.isoformat()}">{when}</time></p>'}
<p class="back"><a class="buy" href="{up}">{g(P["back"])}</a>{"" if sels else oth}</p>
</main>{pp_foot}{PPV_JS if sels else ""}{PPB_JS}{cz}<script src="{R}assets/turbo.js" defer data-turbo-eval="false"></script><script src="{R}assets/main.js" defer data-turbo-eval="false"></script><script src="{R}assets/cursor.js" defer data-turbo-eval="false"></script></body></html>
"""


def page_404(site, ja=True):
    def localized_footer(lg):
        body = FOOT.get(lg, "")
        body = body.replace("~R~", "/" if lg == "ko" else f"/{lg}/")
        for x_ in LANGS:
            body = body.replace(f"~L:{x_}~", "/" + ("" if x_ == "ko" else x_ + "/"))
        return body
    nf_foot = f'<footer class="foot" lang="ko" id="nf-foot">{localized_footer("ko")}</footer>' if FOOT.get("ko") else ""
    nf_foot += "".join(f'<template id="nf-foot-{lg}">{localized_footer(lg)}</template>'
                       for lg in TR if lg in FOOT and (ja or lg not in ("ja", "ru")))
    # 없는 쪽 하나(GitHub Pages는 맨 위 404.html 하나만 씀) — 한국어와 영어를 함께 · 11/1부터 일본어 두 줄도(일본어 글이 있을 때만)
    # ja=False는 한국어 · 영어 글꼴에 담을 글자를 모을 때(일본어 글자는 일본어판 글꼴에만)
    ui = load("ui.json")
    k, en = (lambda key: e(ui[key]["ko"])), (lambda key: e(ui[key]["en"]))
    jl = (lambda key: e(ui[key]["ja"])) if ja and all(ui[x].get("ja") for x in ("nf_title", "nf_lead", "nf_back")) else None
    # 다섯 쪽 길(11/3 동원 '추천 리스트 더' ③ → 목업 404길시안_v1 'B 다섯 쪽만' — NN/g 404 개선 글의 '주요 쪽으로 가는 길' 관행): 말마다 '첫 화면으로' 아래 그 판의 다섯 쪽
    def five(lang, base):
        names = ui["nav"][lang]
        return (f'<nav class="nfp" lang="{lang}" aria-label="{e(ui["nav_label"][lang])}">'
                + "".join(f'<a href="{base}{pg}">{e(names[i])}</a>' for i, pg in ((0, ""), (1, "book/"), (2, "photo/"), (3, "video/"), (7, "music/"), (6, "rococo/"), (5, "guestbook/"))) + "</nav>")
    def lang_heading(lang):
        return f'<span class="nf-lang">{LANG_NAME[lang]}</span>'

    jp = (f'\n<p class="lead" lang="ja">{lang_heading("ja")}{jl("nf_title")}。{jl("nf_lead")}</p>\n<p lang="ja"><a class="buy" href="/ja/">{jl("nf_back")}</a></p>\n{five("ja", "/ja/")}') if jl else ""
    rl = (lambda key: e(ui[key]["ru"])) if ja and all(ui[x].get("ru") for x in ("nf_title", "nf_lead", "nf_back")) else None  # 러시아어 두 줄(11/6) — 일본어와 같은 자리 · 같은 규칙
    jp += (f'\n<p class="lead" lang="ru">{lang_heading("ru")}{rl("nf_title")}. {rl("nf_lead")}</p>\n<p lang="ru"><a class="buy" href="/ru/">{rl("nf_back")}</a></p>\n{five("ru", "/ru/")}') if rl else ""
    for lx in ("es", "fr"):  # 스페인어 · 프랑스어 두 줄(11/10) — 라틴 글자라 한국어 · 영어 글꼴로(ja=False에도 넣음)
        if all(ui[x].get(lx) for x in ("nf_title", "nf_lead", "nf_back")):
            sl = (lambda key, lx=lx: e(ui[key][lx]))
            jp += f'\n<p class="lead" lang="{lx}">{lang_heading(lx)}{sl("nf_title")}. {sl("nf_lead")}</p>\n<p lang="{lx}"><a class="buy" href="/{lx}/">{sl("nf_back")}</a></p>\n{five(lx, f"/{lx}/")}'
    # 언어판 주소(/en/없는쪽/ 등)로 들어오면 그 말 줄을 맨 위로(12/6 제안 14 — GitHub Pages는 404.html 한 장이라 주소 앞부분을 보고 브라우저에서 순서만 바꿈 · 스크립트가 꺼져도 지금처럼 한국어 먼저 여섯 말이 다 보임)
    nf_txt = {"ko": [ui["nf_title"]["ko"], ui["nf_lead"]["ko"]], "en": [ui["nf_title"]["en"], ui["nf_lead"]["en"]]}
    for lx in ("ja", "ru", "es", "fr"):
        if all(ui[x].get(lx) for x in ("nf_title", "nf_lead", "nf_back")):
            nf_txt[lx] = [ui["nf_title"][lx], ui["nf_lead"][lx]]
    nf_js = ('<script>(function(T){var m=location.pathname.match(/^\\/(en|ja|ru|es|fr)\\//),L=m&&m[1],M=document.querySelector("main.nf"),h=M&&M.querySelector("h1"),l=L&&T[L]&&M.querySelector(\'p.lead[lang="\'+L+\'"]\'),'
             'b=l&&M.querySelector(\'p[lang="\'+L+\'"]:not(.lead)\'),n=l&&M.querySelector(\'nav[lang="\'+L+\'"]\'),k=h&&h.nextElementSibling;if(!(h&&l&&b&&n&&k))return;'
             'document.documentElement.lang=L;document.title=document.title.split(" \\u2014 ")[0]+" \\u2014 "+T[L][0];k.lang="ko";k.textContent=T.ko[0]+". "+T.ko[1];'
             'h.lang=L;h.textContent=T[L][0];l.textContent=T[L][1];h.after(l);l.after(b);b.after(n);'
             'var f=document.getElementById("nf-foot"),t=document.getElementById("nf-foot-"+L);'
             'if(f&&t){f.replaceChildren(t.content.cloneNode(true));f.lang=L}})(' + json.dumps(nf_txt, ensure_ascii=False).replace("</", "<\\/") + ')</script>')
    return f"""<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
{TURBO_HEAD}{PAGE_SHARE_JS}<title>{e(site["logo"])} — {k("nf_title")}</title><meta name="robots" content="noindex">
<link rel="icon" href="/favicon.svg?v={ICON_V}" type="image/svg+xml"><link rel="stylesheet" href="/assets/style.css"><script data-turbo-eval="false">try{{var t=localStorage.getItem("theme");if(t==="dark"||t==="system")document.documentElement.setAttribute("data-theme",t);if(localStorage.getItem("motion")==="reduce")document.documentElement.setAttribute("data-motion","reduce")}}catch(x){{}}{CUR_EARLY}</script></head>
<body><main class="nf">
<p class="label">404</p>
<h1 class="h2">{k("nf_title")}</h1>
<p class="lead">{k("nf_lead")}</p>
<p><a class="buy" href="/">{k("nf_back")}</a></p>
{five("ko", "/")}
<p class="lead" lang="en">{lang_heading("en")}{en("nf_title")}. {en("nf_lead")}</p>
<p lang="en"><a class="buy" href="/en/">{en("nf_back")}</a></p>
{five("en", "/en/")}{jp}</main>{nf_foot}{nf_js}<script src="/assets/turbo.js" defer data-turbo-eval="false"></script><script src="/assets/main.js" defer data-turbo-eval="false"></script><script src="/assets/cursor.js" defer data-turbo-eval="false"></script>{'<script src="/assets/consent.js" defer data-turbo-eval="false"></script>' if ga4(site) else ""}</body></html>
"""


# 틈 점검(11/4 — 10/28 미뤄 둔 일본 브랜드 디테일 ④ · 새 후보 2차 ③): 만든 쪽 글에서 손으로 놓치기 쉬운 틈을 빌드마다 훑어 '알림'만(쪽은 그대로).
# ① 바닥글 © 연도가 올해보다 옛 해 ② 쪽수 범위에 '-'(→ '–') ③ 『』「」〈〉《》 짝이 안 맞음 ④ 한 낱말뿐인 그림 대체 글 ⑤ 견본 낱말(lorem · TODO · 0000 · XXX)
def brace_check():
    # 괄호 점검(11/4 점심 뒤 — 벽 768 블록의 닫는 괄호가 빠져 그 아래 손 반응 아홉 · 다섯이 컴퓨터에서만 걸렸음): style.css는 @media 안 규칙을 늘 들여 씀 →
    # 블록 안(깊이 1 이상)에 들여 쓰지 않은 규칙 줄이 있으면 '닫는 괄호가 빠졌을 수 있음'으로 알림(첫 자리 하나)
    depth, hit = 0, None
    for i, l in enumerate((HERE / "src/style.css").read_text(encoding="utf-8").split("\n"), 1):
        s = re.sub(r"/\*.*?\*/", "", l)
        if depth > 0 and hit is None and s[:1] not in ("", " ", "}", "@", "\t") and "{" in s:
            hit = i
        depth += s.count("{") - s.count("}")
    if hit or depth:
        print(f"알림: 괄호 점검 — style.css {hit or '끝'}줄 근처에서 @media 블록이 닫히지 않은 채 규칙이 이어짐(깊이 {depth}) — 닫는 괄호를 확인할 것")


def gap_check():
    from datetime import date
    yr, hits = date.today().year, []
    site = json.loads((CONTENT / "site.json").read_text(encoding="utf-8"))
    for c in [site.get("copyright", "")] + [(site.get(lg) or {}).get("copyright", "") for lg in ("en", "ja")]:
        m = re.search(r"©\s*(\d{4})(?:\s*[–-]\s*(\d{4}))?", c)
        if m and int(m.group(2) or m.group(1)) < yr:
            hits.append(f"© {m.group(0)[1:].strip()} → 올해 {yr}")
    pairs = ("『』", "「」", "〈〉", "《》")
    for f in sorted(DOCS.rglob("*.html")):
        src = f.read_text(encoding="utf-8")
        body = re.sub(r"<(script|style)\b.*?</\1>", " ", src, flags=re.S)
        text = html.unescape(re.sub(r"<[^>]+>", " ", body))
        where = str(f.relative_to(DOCS))
        for m in re.finditer(r"\d+\s*-\s*\d+\s*(?:쪽|p\b|pp\b|頁)", text):
            hits.append(f"{where} 쪽수 '-' {m.group(0)}")
        for o, c in pairs:
            if text.count(o) != text.count(c):
                hits.append(f"{where} {o}{c} 짝 {text.count(o)}:{text.count(c)}")
        for m in re.finditer(r'<img\b[^>]*\balt="([^"]*)"', body):
            a = html.unescape(m.group(1)).strip()
            if a and " " not in a and len(a) <= 4:
                hits.append(f"{where} 대체 글 한 낱말 '{a}'")
        for m in re.finditer(r"\b(?:[Ll]orem|[Ii]psum|TODO|FIXME|XXX)\b|\b0000\b", text):  # TODO · FIXME는 대문자만 — 스페인어 'todo'(모두)를 잡지 않게(11/10)
            hits.append(f"{where} 견본 낱말 '{m.group(0)}'")
    if hits:
        print(f"알림: 틈 점검 {len(hits)}곳 — " + " · ".join(hits[:6]) + (" …" if len(hits) > 6 else ""))
    else:
        print("틈 점검: 0곳")


# 단 검사(10/28 동원 '고치고 검사기 넣어' — 기준/웹사이트 단 검사_2026-10-28.md): style.css가 10/28 단(머리 주석)을 지키는지 빌드마다 훑음.
# 단 밖인데 일부러 둔 값은 (선택자 머리, 속성): 까닭으로 허용 — 새로 일부러 둘 값이 생기면 까닭과 함께 여기에
SCALE_SP = {0, 2, 4, 6, 8, 12, 16, 22, 30, 36, 44, 64, 20, 72, *range(48, 61)}  # 간격 열한 단 + 자리 값(옆 여백 20 · 64 · 두 단 틈 72 · 창 안쪽 48–60)
SCALE_LH = {"1", "1.05", "1.2", "1.3", "1.5", "1.6", "1.7", "1.9", "2"}
SCALE_FS = {11, 12.5, 13, 14, 15}
SCALE_LS = {"0", "normal", "inherit", "-.05em", "-.04em", "-.035em", "-.02em", "-.01em", ".04em", ".12em", ".3em"}  # 자간 다섯 단(11/3 UX 점검 ⑦ → 목업 자간정리시안_v1 'A 다섯 단 (권장)') — 큰 제목 보정(음수) · 0 · 작은 머리 · 메뉴 · 라벨 0.04 · 대문자 · 영어 머리 0.12 · 표장 0.3  # 16px 아래 작은 글자 — 고딕 11 · 12.5 · 14 · 명조 13 · 14 · 15
SCALE_ALLOW = {
    (".ff-nm", "letter-spacing"): "푸터 F 표장 NAMDONGWON.COM — 시안 실측 자간(휴대폰 .16em · 넓은 창 .2em · 12/8 동원 '일단 F로')",
    (".colo .mot input", "margin"): "스위치 누르는 자리 24px의 줄 높이 되돌림(11/3)", (".colo .mot input::before", "top"): "스위치 틀 자리", (".colo .mot input::after", "left"): "스위치 손잡이 자리", (".colo .mot input:checked::after", "left"): "스위치 손잡이 자리(켬)",
    (".ptr", "margin-left"): "26px 당겨서 새로 고침 표시 가운데(11/14)", (".skip", "left"): "화면 밖에 숨김", (".hp", "left"): "방명록 빈칸 함정 — 화면 밖",
    (".top nav a::before", "inset"): "누르는 자리 44px", (".tk-w", "font"): "첫 화면 큰 영어 이름 — 두 줄 간격 .86(시안 그대로)", (".pbook .bk .sh", "bottom"): "책 그림자 자리",
    (".top nav .lang .fl", "line-height"): "국기 줄 높이 0", (".years sup.fr", "font"): "각주 위첨자 줄 높이 0",
    (".lsw .cr", "top"): "바닥글 언어 고르개 화살표를 대문자 가운데에 — 토스 실측 맞춤(11/17 동원 \"바로 글자 중간에\")", (".lsw .cr", "margin-left"): "화살표를 글자에 붙임 — 토스 실측(11/17 동원 \"좀 더 붙어있는 거 같지 않아?\")", (".top .lsw-top .cr", "top"): "맨 위 줄 언어 화살표를 글자 가운데(32)에 — 실측(11/18 동원 \"kor 자체가 지금 크기나 위치가 안 맞잖아\")",
    (".vplay .play", "margin"): "58px 동그라미 가운데", (".touch", "margin"): "58px 동그라미 가운데",
    (".vplay .play::after", "left"): "재생 세모 자리", (".vplay .play::after", "top"): "재생 세모 자리",
    ("#poem>.l", "top"): "띠 아래 제목 자리", ("#me>.l", "top"): "띠 아래 제목 자리",
    ("#contact>.l", "top"): "띠 아래 제목 자리", ("#palette>.l", "top"): "띠 아래 제목 자리",
    (".ct-ln", "margin"): "연락 C — 큰 'Contact'와 낱말 셋 사이 150px(12/14 동원 'C로 가자' · 시안 그대로)",
    (".gx>.l", "top"): "방명록 E — 라벨 아래 캡션 자리(30 + 라벨 19 + 12)", (".gx-prev", "left"): "방명록 E — 종이 밖 화살표 자리(시안 136px)", (".gx-next", "right"): "방명록 E — 종이 밖 화살표 자리(시안 136px)",
    (".gx-go", "right"): "방명록 E — 56px 알약 안 40px 둥근 단추 가운데", (".gx-go", "top"): "방명록 E — 56px 알약 안 40px 둥근 단추 가운데",
    # 표장(11/3 동원 '이름 표기 여덟' → "2 자간 넓게 가늘게" · 실측 겹침으로 좁은 폭 한 단계 작게)
    (".top .logo", "font"): "표장 Didot 13px — 고른 꼴(11/18 밤)", (".ppl", "letter-spacing"): "처리방침 위 띠 표장 — 헤더 표장과 같은 Didot 자간 0.2em · 휴대폰 0.16em(11/20 동원 버튼 'B 얇은 위 띠')", (".top .logo", "letter-spacing"): "표장 Didot 자간 0.2em — 11/18 밤 동원 버튼 'T2 .2em'(시안 표장자간13 v3)", (".js .top .logo", "letter-spacing"): "휴대폰 표장 자간 0.16 · 0.12em(11/18 밤 Didot) — 폭 따라 줄임", (".js:lang(ja) .top .logo", "letter-spacing"): "일본어판 표장 자간 0.1em — 430 아래", (".js .top .logo", "font-size"): "휴대폰 표장 10px — 390 아래 찾기 단추와 겹침", (".js:lang(ja) .top .logo", "font-size"): "일본어판 표장 9px — 430 아래 겹침",
    # 동의 창(.cz…) — 고야드 창에서 잰 값 그대로(11/1 동원 '좀 정확히 따라해봐' · 단 검사 29곳에 버튼 '고야드 값 그대로 (권장)')
    **{(".cz", p): "동의 창 — 고야드에서 잰 값" for p in ("padding", "margin", "margin-top", "gap", "top", "right", "left", "inset", "font", "letter-spacing")},
}


def scale_check():
    css = re.sub(r"/\*.*?\*/", lambda m: re.sub(r"[^\n]", " ", m.group(0)), (SRC / "style.css").read_text(encoding="utf-8"), flags=re.S)  # 주석은 같은 길이 공백(줄 번호 그대로)
    bad, ok = [], 0
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        sel, head = " ".join(m.group(1).split()), css[:m.start()]
        k = head.rfind("@media")
        media = head[k:head.find("{", k)] if k >= 0 and head.count("{", k) > head.count("}", k) else ""
        for d in re.finditer(r"([\w-]+)\s*:\s*([^;]+)", m.group(2)):
            prop, val = d.group(1), d.group(2).strip()
            off = []
            if re.fullmatch(r"(margin|padding)(-\w+)*|gap|row-gap|column-gap|inset|top|right|bottom|left", prop) and "calc(" not in val:
                off = [n for n in re.findall(r"-?\d*\.?\d+(?=px)", val) if abs(float(n)) not in SCALE_SP | {1, 1.5}]  # 1 · 1.5px는 선 굵기 맞춤
            elif prop in ("font", "font-size"):
                off = [n for n in re.findall(r"(?<![\w.])(\d*\.?\d+)px", val) if float(n) < 16 and float(n) not in SCALE_FS]
                lh = re.search(r"/\s*(\d*\.?\d+)(?![\w%])", val) if prop == "font" else None
                off += [lh.group(1)] if lh and lh.group(1) not in SCALE_LH else []
            elif prop == "line-height" and re.fullmatch(r"\d*\.?\d+", val) and val not in SCALE_LH:
                off = [val]
            elif prop == "letter-spacing" and "calc(" not in val and re.sub(r"^(-?)0\.", r"\1.", val) not in SCALE_LS:
                off = [val]
            if not off:
                continue
            narrow = ".top nav" in sel and "max-width" in media and prop in ("gap", "padding-left")  # 좁은 폭 메뉴 맞춤값(단 머리 주석)
            if narrow or any(sel.startswith(a) and prop == b for a, b in SCALE_ALLOW):
                ok += 1
            else:
                bad.append(f"L{css[:m.start(2) + d.start()].count(chr(10)) + 1} {sel[:40]} {prop} {' '.join(off)}")
    # 어긋나면 '알림'으로 시작 — 관리 화면이 빌드 끝 60줄의 '알림' 줄을 빌드 뒤 알림으로 보여 줌(10/28 관리 화면 세션). 빌드는 멈추지 않음
    print(("알림 — " if bad else "") + f"단 검사: 단 밖 {len(bad)}곳 (허용 {ok}곳)" + (" — " + " · ".join(bad[:6]) if bad else ""))


JA_SKIP = {"palette.json", "photo_pick.json", "guestbook.json", "seasons.json", "poem_notes.json"}  # 옮길 칸이 없는 원고(글자 표 · 고른 게시물 · 방문자 글 원문 · 절기 이름은 names_ja)  · 11/19 poem_notes.json(번역판 각주 — 일본어판은 朱肉이 익숙한 낱말이라 일부러 없음)


def ja_gaps():
    # 일본어 빈 칸(11/1 칸 정의서 3절 '빈 칸이면 빌드가 알림 · 올리기 전에 0으로'): 영어가 적힌 자리(빈 글이 아닌 en 값)마다 같은 자리에 일본어(ja)가 있는지.
    # 자리는 '원고/JSON Pointer'(번역 초안 ja.json의 포인터와 같은 꼴) · 시는 content/poem_ja.txt
    out = []

    def cmp(en, ja, path):
        if isinstance(en, dict):
            for k, v in en.items():
                cmp(v, ja.get(k) if isinstance(ja, dict) else None, f"{path}/{k}")
        elif isinstance(en, list):
            if en and all(isinstance(x, str) for x in en):  # 글 목록(행 · 사실 · 메뉴)은 통째로 — 비었으면 한 곳
                if not (isinstance(ja, list) and any(str(x).strip() for x in ja)):
                    out.append(path)
            else:
                for i, v in enumerate(en):
                    cmp(v, ja[i] if isinstance(ja, list) and i < len(ja) else None, f"{path}/{i}")
        elif isinstance(en, str) and en.strip() and not (isinstance(ja, str) and ja.strip()):
            out.append(path)

    def walk(o, path):
        if isinstance(o, dict):
            if "en" in o:
                cmp(o["en"], o.get("ja"), path)
            for k, v in o.items():
                if k not in TR:
                    walk(v, f"{path}/{k}")
        elif isinstance(o, list):
            for i, v in enumerate(o):
                walk(v, f"{path}/{i}")

    for f in sorted(CONTENT.glob("*.json")):
        if unicodedata.normalize("NFC", f.name) not in JA_SKIP:
            walk(json.loads(f.read_text(encoding="utf-8")), f.name)
    if not (CONTENT / "poem_ja.txt").exists():
        out.append("poem_ja.txt")
    return out


def feeds(site, base):
    # RSS 2.0 피드 세 판(11/3 동원 버튼 "RSS 피드 (권장)" — 기준/웹사이트 RSS 피드 칸 정의_v1.md): 시집 소식(날짜가 지난 것 · 최근 20) → /feed.xml · /en/feed.xml · /ja/feed.xml.
    # guid는 한국어 글의 지문이라 세 판이 같은 항목을 같은 이름으로 셈 · lastBuildDate는 가장 새 항목의 날(내용이 같으면 파일도 같게). 유튜브 편 · 기록 색인은 생기면 v2
    from email.utils import format_datetime
    ui, day, rows = load("ui.json"), build_day(), tables(site)["news"]["items"]
    ko = {id(r): r["text"] for r in rows}
    out = {}
    for lang in LANGS:
        S, pre = localize(site, lang), (f"/{lang}" if lang in TR else "")
        items = sorted(((r, row_lang(r, lang)) for r in rows if r.get("text")), key=lambda z: z[0]["date"], reverse=True)
        items = [(r, x) for r, x in items if x.get("text") and date.fromisoformat(r["date"]) <= day][:20]
        when = lambda d: format_datetime(datetime.fromisoformat(d + "T09:00:00").replace(tzinfo=ZoneInfo("Asia/Seoul")))
        # 11/19 어드민 칸 보강(칸 정의 v1 7절 3): link = news.url(없으면 시집 페이지) · category = news.kind 이름(말판마다 · 없으면 '시집 소식') · guid는 그대로
        def feed_link(v):
            v = str(v or "").strip()
            if v == "buy":
                return S["book"]["buy_url"]
            if v.startswith("#"):
                pg = page_of(v[1:])
                return f"{base}{pre}/" + (f"{pg}/" if pg else "") + ("" if PAGES.get(pg, [None])[0] == v[1:] else v)
            return v if re.match(r"https?://", v) else f"{base}{pre}/book/"
        kinds_ = (ui.get("news_kinds") or {}).get(lang) or {}
        body = "".join(f'<item><title>{e(x["text"])}</title><link>{e(feed_link(r.get("url")))}</link>'
                       f'<guid isPermaLink="false">{e(urlparse(base).netloc)}/news/{r["date"]}-{hashlib.sha1(ko[id(r)].encode()).hexdigest()[:8]}</guid>'
                       f'<pubDate>{when(r["date"])}</pubDate><category>{e(kinds_.get(r.get("kind") or "") or ui["news"][lang])}</category></item>' for r, x in items)
        last = f"<lastBuildDate>{when(items[0][0]['date'])}</lastBuildDate>" if items else ""
        out[lang] = ('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
                     f'<title>{e(S["name"])}</title><link>{e(base)}{pre}/</link><description>{e(S["description"])}</description><language>{lang}</language>'
                     f'<atom:link href="{e(base)}{pre}/feed.xml" rel="self" type="application/rss+xml"/>{last}{body}</channel></rss>\n')
    return out


def print_build_tools():
    """실제 생성에 쓰는 도구와 지문을 빌드 로그에 남긴다."""
    from importlib.metadata import PackageNotFoundError, distribution
    import platform
    import fontTools
    import PIL
    from fontTools.ttLib import woff2
    from PIL import features

    def record_digest(package):
        try:
            record = distribution(package).read_text("RECORD")
        except PackageNotFoundError:
            return None
        return hashlib.sha256(record.encode("utf-8")).hexdigest() if record is not None else None

    backend = getattr(woff2, "brotli", None)
    backend_name = backend.__name__ if backend is not None else None
    executable = Path(sys.executable)
    info = {
        "python": {
            "version": platform.python_version(),
            "system": platform.system(),
            "architecture": platform.machine(),
            "executable_sha256": hashlib.sha256(executable.read_bytes()).hexdigest(),
        },
        "pillow": {
            "version": PIL.__version__,
            "record_sha256": record_digest("Pillow"),
            "jpeg": features.version("jpg"),
            "webp": features.version("webp"),
            "freetype": features.version("freetype2"),
        },
        "fonttools": {"version": fontTools.__version__, "record_sha256": record_digest("fonttools")},
        "woff2_backend": {
            "name": backend_name,
            "version": getattr(backend, "__version__", None),
            "record_sha256": record_digest(backend_name) if backend_name is not None else None,
        },
    }
    print("BUILD_TOOLS " + json.dumps(info, sort_keys=True), flush=True)


def main():
    print_build_tools()
    site, videos, photos = load("site.json"), load("videos.json"), load("photos.json")
    worker = guestbook_worker(site)
    CSP_CFG["clarity"], CSP_CFG["gform"], CSP_CFG["cfwa"] = bool(clarity(site)), bool(gform(site)), bool(cf_beacon(site))  # 12/18 보안 허용 목록(CSP)에 켜진 서비스만(csp_meta가 읽음)
    poem = (CONTENT / site["poem"]["file"]).read_text(encoding="utf-8")
    base = site["base_url"].rstrip("/")

    # docs/를 새로 만든다(옛 결과는 지운다 — docs는 빌드 결과라 원본이 아님). 줄인 글꼴·미리보기 그림은 원본을 못 찾을 때를 위해 먼저 옮겨 둔다
    keep = {}
    for f in [*(ASSETS / "fonts").glob("*.woff2"), *(ASSETS / f"og{x}.jpg" for x in ("", "-en", "-ja", "-ru", "-book", "-book-en", "-book-ja", "-book-ru")), *ASSETS.glob("og-photo*.jpg"), *ASSETS.glob("og-home*.jpg"), *ASSETS.glob("og-video*.jpg"), *ASSETS.glob("og-guestbook*.jpg"), ASSETS / "img" / "takbon.jpg"]:
        if f.exists():
            keep[f.name] = f.read_bytes()
    if DOCS.exists():
        shutil.rmtree(DOCS)
    (ASSETS / "img/photos").mkdir(parents=True)
    (ASSETS / "fonts").mkdir(parents=True)

    # 쪽을 먼저 만들어 쓰인 글자를 모은 뒤, 그 글자만 남겨 글꼴을 줄임
    pages = {lg: render(site, poem, videos, photos, lg) for lg in LANGS}  # 판마다 쪽 다섯(10/31 쪽 나누기 — PAGES) · 11/1 일본어판
    page404 = page_404(site)
    priv = {lg: page_privacy(site, lg) for lg in LANGS}  # 처리방침 쪽(없으면 None)
    # 처리방침 지난 판(11/20 'A 토스식') — 진짜 빌드면 먼저 지금 원고를 그 시행일 판으로 남김(견본 · 미리 보기 빌드는 쓰지 않음 · lastmod.json과 같은 가름) → 지금 판을 뺀 판마다 /privacy/<시행일>/
    if (CONTENT / "privacy.json").exists() and not any(os.environ.get(k) for k in ("IG_TOKEN_FILE", "IG_CACHE", "SITE_TODAY")):
        _pv = CONTENT / "privacy_versions"; _pv.mkdir(exist_ok=True)
        _now = (CONTENT / "privacy.json").read_text(encoding="utf-8")
        _f = _pv / (json.loads(_now)["updated"] + ".json")
        if not _f.exists() or _f.read_text(encoding="utf-8") != _now:
            _f.write_text(_now, encoding="utf-8")
    _pcur = load("privacy.json")["updated"] if (CONTENT / "privacy.json").exists() else None
    priv_old = {lg: {v: h for v in privacy_versions() if v != _pcur for h in [page_privacy(site, lg, v)] if h} for lg in LANGS} if _pcur else {}
    gaps = ja_gaps()  # 일본어 빈 칸(11/1 칸 정의서 3절 — 올리기 전에 0으로)
    if gaps:
        print(f"알림: 일본어 빈 칸 {len(gaps)}곳 — {' · '.join(gaps[:6])}" + (" …" if len(gaps) > 6 else "") + " — 영어가 빌 때와 같은 규칙으로 그림(이름 칸 · 화면 낱말 · 처리방침은 한국어, 문장 칸은 숨김)")
    no_pal = lambda h: re.sub(r'<p class="pal"[^>]*>.*?</p>', "", h, flags=re.S)  # noqa: E731 — 글자 팔레트 칸의 글자는 본명조 보통 판에만(PAL_FONT)
    # 한국어 · 영어판 글꼴은 그 두 판의 글자만(11/1 — 일본어 글자를 섞지 않아 한국어판 손님이 받는 무게가 전과 같음): 두 판 쪽에 생긴 '日本語' 링크 글자는 빼고(그 세 글자는 기기 글꼴로),
    # 404는 일본어 두 줄을 뺀 판으로
    no_ja = lambda h: re.sub(r'<a class="(?:lang|oth)"[^>]*\blang="ja"[^>]*>[^<]*</a>', "", h)  # noqa: E731
    page404_koen = page_404(site, ja=False)
    text = used_text([*(no_ja(no_pal(h)) for lg in ("ko", "en", "es", "fr") for h in pages[lg].values()), page404_koen, *(no_ja(priv[lg]) for lg in ("ko", "en", "es", "fr") if priv.get(lg)), *(no_ja(h) for lg in ("ko", "en", "es", "fr") for h in priv_old.get(lg, {}).values())])  # 스페인어 · 프랑스어판(11/10)도 같은 글꼴
    pal_text = load("palette.json")["glyphs"]  # 시 본문 글자 — 쪽 HTML에 없는 글자가 있어 PAL_FONT에 따로 담음(12/9 지워 보니 본명조에서 109자 빠져 되돌림)
    srcs = {}
    title_text = unicodedata.normalize("NFC", "".join(site["book"]["display"]["big"]) + " " + ALWAYS[95:])  # 굵기 300 판에 담을 글자(큰 제목 + 빈칸 · 부호 — 영문 · 숫자는 빼고 가볍게)
    for name, root, must, out, rename in FONTS:
        src = find(root, name, must)
        if src:
            srcs[name] = src
            subset_font(src, ASSETS / "fonts" / out, title_text if out == LIGHT_ONLY else text + pal_text if out == PAL_FONT else text, rename)
        elif out in keep:
            (ASSETS / "fonts" / out).write_bytes(keep[out])
            print(f"알림: 원본 {name}을 찾지 못해 지난 줄인 판을 씀 — 새로 생긴 글자는 빠질 수 있음")
        else:
            raise SystemExit(f"글꼴을 찾지 못함: {name}")
    ft = first_text(pages["ko"]["book"])  # 첫 화면 작은 판(10/27 B) — 통째 판과 같은 원본에서 첫 화면 글자만(10/31 문 · 첫 화면 책은 시집 쪽)
    for out, (whole, kind) in FIRST.items():  # (base는 아래 사이트 주소가 쓰는 이름이라 피함)
        name, rename = next((n, r) for n, _, _, o, r in FONTS if o == whole)
        if name in srcs:
            subset_font(srcs[name], ASSETS / "fonts" / out, ft[kind], rename)
        elif out in keep:
            (ASSETS / "fonts" / out).write_bytes(keep[out])
        else:
            raise SystemExit(f"첫 화면 작은 판을 만들 원본을 찾지 못함: {name}")
    print(f"글꼴에 남긴 글자 {len(set(text))}자")
    # 영어판 글꼴(10/24 ⑤ B) — Newsreader 바로 · 기울임을 영어판의 글자만 남겨 줄임(가변 축 그대로, 예약된 이름 없어 이름 그대로)
    text_en = used_text([*(no_ja(h) for lg in ("en", "es", "fr") for h in pages[lg].values()), page404_koen])  # 스페인어 · 프랑스어판(11/10)도 Newsreader  # 404의 영어 두 줄도 Newsreader로(10/28)
    fte = first_text(pages["en"]["book"])
    fte["serif"] += first_text(pages["es"]["book"])["serif"] + first_text(pages["fr"]["book"])["serif"]  # 스페인어판 첫 화면 글자(á · ñ …)도 같은 작은 판에(11/10)  # 영어판 첫 화면 작은 판에 담을 글자(문 글자 · 첫 화면 — 시집 쪽)
    for name, out in EN_FONTS:
        src = find(PTD_DIR, name, "Newsreader")
        if src:
            srcs["NR" if "Italic" not in name else "NRI"] = src
            subset_font(src, ASSETS / "fonts" / out, text_en, False)
        elif out in keep:
            (ASSETS / "fonts" / out).write_bytes(keep[out])
            print(f"알림: 원본 {name}을 찾지 못해 지난 줄인 판을 씀")
        else:
            raise SystemExit(f"글꼴을 찾지 못함: {name}")
    if "NR" in srcs:
        subset_font(srcs["NR"], ASSETS / "fonts" / EN_FIRST, fte["serif"] + load("ui.json")["tk_word"]["ko"] + load("ui.json")["tk_big"]["ko"], False)  # 소개 첫 화면 큰 이름(11/1 밤 영어)도 작은 판에 — 첫 글자가 늦지 않게
    elif EN_FIRST in keep:
        (ASSETS / "fonts" / EN_FIRST).write_bytes(keep[EN_FIRST])
    else:
        raise SystemExit(f"영어판 첫 화면 작은 판({EN_FIRST})을 만들 원본(Newsreader)을 찾지 못함")
    # 일본어판 글꼴(11/1 — JA_FONTS): 일본어판 쪽 · 처리방침 · 404 일본어 두 줄의 글자만. 한글은 뺌(Source Han Serif JP에는 한글이 없고, 일본어판의 한국어는 본명조 · Pretendard 판이 그림 —
    # 같은 한국어가 영어판에도 있어 그 판에 이미 담김). 이름은 NDW Serif JP · NDW Sans JP로(rename_font)
    # + '年月日' — 탁본 한 장의 뜬 날(main.js가 기기 날짜로 2026年11月1日을 그림)
    text_ja = HANGUL.sub("", used_text([*(no_pal(h) for h in pages["ja"].values()), page404, *([priv["ja"]] if priv["ja"] else []), *priv_old.get("ja", {}).values()]) + "年月日")
    ko_more = sorted(set(HANGUL.findall("".join(no_pal(h) for h in pages["ja"].values()))) - set(text) - set(pal_text))
    if ko_more:  # 일본어판에만 있는 한글 — 본명조 · Pretendard 판에 없어 기기 글꼴로 그려짐
        print(f"알림: 일본어판에만 있는 한글 {len(ko_more)}자({''.join(ko_more[:12])}) — 한국어 · 영어판에 같은 글이 없어 기기 글꼴로 보임")
    sj = localize(site, "ja")
    title_ja = HANGUL.sub("", unicodedata.normalize("NFC", "".join(sj["book"]["display"]["big"]) + " " + ALWAYS[95:]))  # 굵기 300 판(큰 제목 글자만)
    for name, out in JA_FONTS:
        src = find(JA_DIR, name)
        if src:
            srcs[name] = src
            subset_font(src, ASSETS / "fonts" / out, title_ja if out == JA_LIGHT_ONLY else text_ja, True)
        elif out in keep:
            (ASSETS / "fonts" / out).write_bytes(keep[out])
            print(f"알림: 일본어판 원본 {name}을 찾지 못해 지난 줄인 판을 씀 — 새로 생긴 글자는 빠질 수 있음")
        else:
            raise SystemExit(f"일본어판 글꼴을 찾지 못함: {name} (기준/폰트/일본어/)")
    name = "PretendardJP-Light.otf"
    if name in srcs:
        subset_font(srcs[name], ASSETS / "fonts" / JA_NAME, LANG_NAME["ja"], True)
    elif JA_NAME in keep:
        (ASSETS / "fonts" / JA_NAME).write_bytes(keep[JA_NAME])
    else:
        raise SystemExit(f"'日本語' 작은 판을 만들 원본을 찾지 못함: {name}")
    # 화살표 작은 판(11/7 밤 — 본명조에 ↗가 없어 찾기 결과의 ↗만 기기 글꼴로 그려지던 것 · 동원 버튼 "같은 꼴로 맞추기 (권장)"):
    # 源ノ明朝 Regular에서 — 본명조와 같은 Adobe Source Han 계열이라 ← → 꼴이 윤곽까지 같고(실측) ↗도 있음. 예약 이름 'Source'를 쓰지 않게 이름 바꿈
    name = "SourceHanSerifJP-Regular.otf"
    if name in srcs:
        subset_font(srcs[name], ASSETS / "fonts" / ARROW[0], ARROW[1], True)
    elif ARROW[0] in keep:
        (ASSETS / "fonts" / ARROW[0]).write_bytes(keep[ARROW[0]])
    else:
        raise SystemExit(f"화살표 작은 판을 만들 원본을 찾지 못함: {name}")
    lsrc = PTD_DIR / LOGO_FONT[2]  # 표장(11/19 0시 Bodoni Moda 500 · opsz 6) — 가변 축을 한 값으로 고정한 판을 .cache에 한 번 만들고 표장 글자만 · 원본이 없으면(시험 사본) 지난 판
    if lsrc.exists():
        from fontTools.varLib import instancer
        from fontTools.ttLib import TTFont
        st_ = lsrc.stat(); fixed = HERE / ".cache" / f"logo-{st_.st_size}-{st_.st_mtime_ns}-{'-'.join(f'{k}{v}' for k, v in LOGO_FONT[3].items())}.ttf"
        if not fixed.exists():
            fixed.parent.mkdir(parents=True, exist_ok=True)
            instancer.instantiateVariableFont(TTFont(str(lsrc)), LOGO_FONT[3]).save(str(fixed))
        subset_font(fixed, ASSETS / "fonts" / LOGO_FONT[0], LOGO_FONT[1], False)
    elif LOGO_FONT[0] in keep:
        (ASSETS / "fonts" / LOGO_FONT[0]).write_bytes(keep[LOGO_FONT[0]])
    else:
        raise SystemExit(f"표장 작은 판을 만들 원본을 찾지 못함: {lsrc}")
    ftj = first_text(pages["ja"]["book"])  # 일본어판 첫 화면 작은 판(JA_FIRST)
    for out, (whole, kind) in JA_FIRST.items():
        name = next(n for n, o in JA_FONTS if o == whole)
        if name in srcs:
            subset_font(srcs[name], ASSETS / "fonts" / out, HANGUL.sub("", ftj[kind]), True)
        elif out in keep:
            (ASSETS / "fonts" / out).write_bytes(keep[out])
        else:
            raise SystemExit(f"일본어판 첫 화면 작은 판을 만들 원본을 찾지 못함: {name}")
    print(f"일본어판 글꼴에 남긴 글자 {len(set(text_ja))}자")
    # 러시아어판 글꼴(11/6 — RU_FONTS): 러시아어판 쪽 · 처리방침의 글자만(한글은 뺌 — 러시아어판의 한국어는 본명조 · Pretendard 한국어 판이 그림)
    text_ru = HANGUL.sub("", used_text([*(no_pal(h) for h in pages["ru"].values()), *([priv["ru"]] if priv.get("ru") else []), *priv_old.get("ru", {}).values()]))
    for name, out in RU_FONTS:
        src = srcs.get(name) or find(JA_DIR if name.startswith("Source") else PTD_DIR, name)
        if src:
            subset_font(src, ASSETS / "fonts" / out, text_ru, True)
        elif out in keep:
            (ASSETS / "fonts" / out).write_bytes(keep[out])
            print(f"알림: 러시아어판 원본 {name}을 찾지 못해 지난 줄인 판을 씀")
        else:
            raise SystemExit(f"러시아어판 글꼴을 찾지 못함: {name}")
    print(f"러시아어판 글꼴에 남긴 글자 {len(set(text_ru))}자")


    if (CONTENT / "img/rococo-icon.png").exists():  # 로코코 앱 아이콘(11/15 — 메뉴 펼침 칸 · 원본 ~/작업/로코코/artrococo/brand · content/img/rococo-출처.txt)
        (ASSETS / "img").mkdir(parents=True, exist_ok=True); shutil.copy2(CONTENT / "img/rococo-icon.png", ASSETS / "img/rococo-icon.png")
    (ASSETS / "img").mkdir(parents=True, exist_ok=True); shutil.copy2(CONTENT / "img/rococo-mark.svg", ASSETS / "img/rococo-mark.svg")  # 12/14 새 심볼
    shutil.copy2(CONTENT / "img/rococo-app.png", ASSETS / "img/rococo-app.png")  # 12/14 새 앱 아이콘(로코코 페이지)
    for src_, dst_ in ((CONTENT / "music", ASSETS / "music"), (CONTENT / "img/music", ASSETS / "img/music")):  # 음악(11/17) — 소리 파일 · 표지
        if src_.is_dir():
            shutil.copytree(src_, dst_, dirs_exist_ok=True)
    if (CONTENT / "img/rococo").is_dir():  # 로코코 화면 캡처(rococo.json features[].shot — 생기면)
        shutil.copytree(CONTENT / "img/rococo", ASSETS / "img/rococo", dirs_exist_ok=True)
    # 글꼴 라이선스 전문은 글꼴 옆에 함께 둔다(OFL·GPL 조건)
    for lic in sorted((CONTENT / "licenses").glob("*.txt")):
        shutil.copy2(lic, ASSETS / "fonts" / lic.name)

    # 파일 지문(11/2 — 올린 직후 10분 동안 새 쪽에 옛 style.css가 붙어 휴대폰 '메뉴' 단추가 컴퓨터에 뜨던 일): GitHub Pages는 모든 파일에 max-age=600(10분)을 붙여
    # 브라우저가 저장해 둔 옛 파일을 그대로 씀 → 스타일 · 스크립트 · 글꼴 주소 끝에 내용 지문(?v=)을 붙여 내용이 바뀌면 주소가 바뀌게(실무 말: 캐시 버스팅 · 파일 지문).
    # 글꼴 지문은 style.css의 url()과 시집 쪽 미리 받기(preload)가 같은 꼴 — 둘이 같아야 미리 받은 글꼴을 다시 받지 않음 · 쪽(HTML)은 맨 끝에 stamp()로
    ver = {f"fonts/{f.name}": fp(f.read_bytes()) for f in (ASSETS / "fonts").glob("*.woff2")}
    css = fs_css(motion_css((SRC / "style.css").read_text(encoding="utf-8")))  # 움직임 줄이기 스위치(11/1 밤) — motion_css · 글자 크기(11/3) — fs_css
    css = re.sub(r'url\("(fonts/[\w.-]+\.woff2)"\)', lambda m: f'url("{m.group(1)}' + (f'?v={ver[m.group(1)]}' if m.group(1) in ver else "") + '")', css)
    if worker:
        css += "\n" + (SRC / "guestbook-book.css").read_text(encoding="utf-8")
        scripts = (SRC / "guestbook-book.js").read_text(encoding="utf-8") + "\n" + (SRC / "main.js").read_text(encoding="utf-8")
        (ASSETS / "main.js").write_text(scripts, encoding="utf-8")
    else:
        shutil.copy2(SRC / "main.js", ASSETS / "main.js")
    (ASSETS / "style.css").write_text(css, encoding="utf-8")
    shutil.copy2(SRC / "cursor.js", ASSETS / "cursor.js")
    shutil.copy2(SRC / "turbo.js", ASSETS / "turbo.js")  # Hotwire Turbo 8.0.23(MIT · npm @hotwired/turbo 그대로 — 11/21 페이지 이어 받기 · 라이선스 content/licenses/turbo-LICENSE.txt)  # 커서 점 · 누르면 파동(11/9 'A 점만') — 모든 쪽(처리방침 · 404 포함)
    if ga4(site):
        shutil.copy2(SRC / "consent.js", ASSETS / "consent.js")  # 동의 창 움직임(11/1) — GA4를 켰을 때만(끄면 사이트 파일이 전과 같음)
    ver.update({x: fp((ASSETS / x).read_bytes()) for x in ("style.css", "main.js", "consent.js", "cursor.js", "turbo.js") if (ASSETS / x).exists()})
    tb_v = hashlib.sha256("|".join(ver.get(x, "") for x in ("main.js", "consent.js", "cursor.js", "turbo.js")).encode()).hexdigest()[:10]  # 페이지 이어 받기 스크립트 지문(ndw-build)

    ogv = {}

    def og_fp(name):  # 공유 카드 그림 지문(11/7 관리 화면 '공유 카드' 점검 — og:image 24장에 판 표시가 없어 그림을 바꿔도 카톡 · 페이스북에 옛 그림이 남음) — 쪽을 쓸 때 그림은 이미 만들어져 있음
        if name not in ogv:
            f = ASSETS / name
            ogv[name] = fp(f.read_bytes()) if f.exists() else ""
        return ogv[name]

    NEW_TAB = {x: v["new_tab"] for x, v in load("ui.json")["js"].items() if v.get("new_tab")}
    def stamp(h, join=False, raw=False):  # 쪽 안의 assets/style.css · main.js · consent.js · fonts/….woff2 주소 끝에 그 파일의 지문 · 공유 카드 og-….jpg도
        h = h.replace("~TB~", tb_v, 1)
        h = re.sub(r'(assets/(style\.css|main\.js|consent\.js|cursor\.js|turbo\.js|fonts/[\w.-]+\.woff2))(?=")', lambda m: m.group(1) + (f"?v={ver[m.group(2)]}" if m.group(2) in ver else ""), h)
        h = re.sub(r'(assets/(og[\w.-]*\.(?:jpg|png)))(?=")', lambda m: m.group(1) + (f"?v={og_fp(m.group(2))}" if og_fp(m.group(2)) else ""), h)
        h = new_tab_mark(h, NEW_TAB)  # 새 창 숨은 안내(11/19 UX 7차 ③)
        return h if raw else with_csp(h, join, worker)  # 보안 덧막이 CSP(11/16) — 주소 지문을 붙인 뒤의 마지막 글로 잼 · raw: 합친 해시를 먼저 모을 때

    cover = CONTENT / site["book"]["cover"]
    save_jpg(cover, ASSETS / "img/cover.jpg", 600, quality=84)
    # 첫 화면 서 있는 책(10/24)의 뒤표지·책등 — 교보 최종 표지 파일에서 자른 그림. 앞표지와 같은 폭 600px, 책등은 9mm 비율(600×9/128 ≈ 42px)
    save_jpg(CONTENT / site["book"]["back"], ASSETS / "img/back.jpg", 600, quality=84)
    save_jpg(CONTENT / site["book"]["spine"], ASSETS / "img/spine.jpg", 42, quality=88)
    # 소개 첫 화면의 사람(11/1) — 투명 바탕 그대로 WebP(원고 PNG 300KB → 52KB). 원본 사진 · 사람만 남기기는 기준/브랜드 시안/첫화면_TOKA시안_v1/
    if ME_IMG.exists():  # 디스크 저장(11/4 점심 QA — 이 한 장에 1.8초 · 원본 지문이 같으면 .cache/me의 지난 결과)
        hit = HERE / ".cache/me" / (hashlib.sha1(ME_IMG.read_bytes() + b"|me82-v1").hexdigest()[:20] + ".webp")
        if not hit.exists():
            with Image.open(ME_IMG) as im:
                b = io.BytesIO()
                im.convert("RGBA").save(b, "WEBP", quality=82, method=6)
            hit.parent.mkdir(parents=True, exist_ok=True)
            hit.write_bytes(b.getvalue())
        (ASSETS / "img/me.webp").write_bytes(hit.read_bytes())
    # 첫 편 준비 중(10/24)의 썸네일 시안 — 800px(휴대폰 2배·컴퓨터 칸 폭에 넉넉). 흑백은 CSS가 함
    up = videos.get("upcoming") or {}
    if not videos["items"] and up.get("thumb"):
        save_jpg(CONTENT / up["thumb"], ASSETS / "img/next.jpg", 1280, quality=80)  # 원본 1280px 그대로(10/28 모양 점검 ⑨ — 800px를 컴퓨터 칸에 1.55배로 늘여 제목 글자가 흐렸음)
    # 썸네일 스틸 넘김 · 소개 첫 화면 문장의 영화 장면(11/1 ⑦ · ①) — 보도 자료 스틸을 16:9 1280px로(content/img/stills, 원본은 편 폴더)
    for i, s in enumerate(up.get("stills", []), 1):
        save_jpg(CONTENT / s, ASSETS / "img/stills" / f"{i}.jpg", 1280, quality=80)
        if i == 1:
            with Image.open(CONTENT / s) as original:
                still = ImageOps.exif_transpose(original).convert("RGB")
            still.thumbnail((768, still.height), Image.LANCZOS)
            still.save(ASSETS / "img/stills/1-768.webp", "WEBP", quality=80, method=6)
    for p in photos["items"]:
        x, data = photo_pick(psrc(p))  # 큰 사진 — WebP 80 또는 JPEG 가운데 작은 쪽(11/2)
        (ASSETS / "img/photos" / f'{Path(p["file"]).stem}.{x}').write_bytes(data)
        save_jpg(psrc(p), ASSETS / "img/photos/thumb" / (Path(p["file"]).stem + ".jpg"), 240, quality=72)
        for f in (psrc(p), *p.get("kids", [])):  # 흐르는 벽 작은 판 — 11/4 동원 '① 하기 (권장)': WebP 72 두 벌(480 · 휴대폰 360) — 전엔 480px JPEG 72(73장 3.0MB)
            # 디스크 저장(11/4 점심 QA — 빌드마다 147장을 새로 구워 5.5초 · 관리 화면 미리 보기가 3초 → 14.5초): 원본 지문으로 .cache/wall에 두고 같으면 그대로(photo_pick과 같은 꼴)
            (ASSETS / "img/photos/wall").mkdir(parents=True, exist_ok=True)
            wc, im = HERE / ".cache/wall", None
            key = hashlib.sha1(Path(f).read_bytes() + b"|wall72-v1").hexdigest()[:20]
            for w, sfx in ((480, ""), (360, "-360")):
                out, hit = ASSETS / "img/photos/wall" / f"{Path(f).stem}{sfx}.webp", wc / f"{key}-{w}.webp"
                if hit.exists():
                    out.write_bytes(hit.read_bytes())
                    continue
                if im is None:
                    im = ImageOps.exif_transpose(Image.open(f)).convert("RGB")  # 사진 속 정보(위치 등)는 남기지 않음
                im2 = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS) if im.width > w else im
                b = io.BytesIO()
                im2.save(b, "WEBP", quality=72, method=6)
                wc.mkdir(parents=True, exist_ok=True)
                hit.write_bytes(b.getvalue())
                out.write_bytes(b.getvalue())
        for k in p.get("kids", []):  # 한 칸에 여러 장(10/25 ⑤ A)
            (ASSETS / "img/photos/post").mkdir(parents=True, exist_ok=True)
            x, data = photo_pick(k)
            (ASSETS / "img/photos/post" / f"{Path(k).stem}.{x}").write_bytes(data)

    if all(k in srcs for k in ("BonMyeongjoKR-Bold.ttf", "BonMyeongjoKR-Regular.ttf", "Pretendard-Light.otf")):
        make_og(site, cover, srcs)
    elif "og.jpg" in keep:
        (ASSETS / "og.jpg").write_bytes(keep["og.jpg"])
    for lg in ("en", "es", "fr"):  # 스페인어 · 프랑스어판(11/10)도 영어 카드 짜임
        if all(k in srcs for k in ("NR", "Pretendard-Light.otf")):
            make_og(localize(site, lg), cover, srcs, lg)
        elif f"og-{lg}.jpg" in keep:
            (ASSETS / f"og-{lg}.jpg").write_bytes(keep[f"og-{lg}.jpg"])
    if all(k in srcs for k in ("SourceHanSerifJP-Bold.otf", "SourceHanSerifJP-Regular.otf", "PretendardJP-Light.otf")):  # 일본어판 이름 카드(11/1)
        make_og(localize(site, "ja"), cover, srcs, "ja")
    elif "og-ja.jpg" in keep:
        (ASSETS / "og-ja.jpg").write_bytes(keep["og-ja.jpg"])
    if all(k in srcs for k in ("SourceHanSerifJP-Bold.otf", "SourceHanSerifJP-Regular.otf", "Pretendard-Light.otf")):  # 러시아어판 이름 카드(11/6)
        make_og(localize(site, "ru"), cover, srcs, "ru")
    elif "og-ru.jpg" in keep:
        (ASSETS / "og-ru.jpg").write_bytes(keep["og-ru.jpg"])
    make_og_pages(site, photos, srcs, keep)  # 쪽마다 공유 카드(11/4)
    for lg in LANGS:  # 첫 화면 공유 카드 — 11/21 동원 "공유 카드 이런식으로 보여주는 게 더 멋있을 거 같아 딱 이런 느낌"(진짜 첫 화면 캡처): og_shot.py가 찍어 둔
        # content/og/og-home(-<말>).jpg를 그대로 옮김(빌드는 크롬을 띄우지 않음 · 첫 화면 모습이 바뀌면 og_shot.py를 다시 돌려 커밋) · 없으면 지난 그림 · 그것도 없으면 이름 카드
        out = f"og-home-{lg}.jpg" if lg in TR else "og-home.jpg"
        shot = CONTENT / "og" / out
        if shot.exists():
            (ASSETS / out).write_bytes(shot.read_bytes())
        elif out in keep:
            (ASSETS / out).write_bytes(keep[out])
        else:
            shutil.copyfile(ASSETS / (f"og-{lg}.jpg" if lg in TR else "og.jpg"), ASSETS / out)
            print(f"알림: content/og/{out}가 없어 이름 카드로 대신함 — 빌드 뒤 og_shot.py로 찍으세요")
    if book_card(site):  # 출간일 책 카드 기간(10/27 B) — 쪽의 og 태그도 이 그림 · 책 제목을 가리킴(render)
        ui = load("ui.json")
        ptd = ("Pretendard-Light.otf", "Pretendard-SemiBold.otf")
        for lg, sl, out, need in (("ko", site, "og-book.jpg", ("BonMyeongjoKR-Light.ttf", "BonMyeongjoKR-Bold.ttf", *ptd)),
                                  ("en", localize(site, "en"), "og-book-en.jpg", ("NR", *ptd)),
                                  ("ja", localize(site, "ja"), "og-book-ja.jpg", ("SourceHanSerifJP-Light.otf", "SourceHanSerifJP-Bold.otf", "PretendardJP-Light.otf", "PretendardJP-SemiBold.otf")),
                                  ("ru", localize(site, "ru"), "og-book-ru.jpg", ("SourceHanSerifJP-Light.otf", "SourceHanSerifJP-Bold.otf", *ptd)),
                                  ("es", localize(site, "es"), "og-book-es.jpg", ("NR", *ptd)),
                                  ("fr", localize(site, "fr"), "og-book-fr.jpg", ("NR", *ptd))):  # 프랑스어판(11/10)  # 스페인어판(11/10)
            if all(k in srcs for k in need):
                uw = ui_lang(ui, lg)  # 일본어 낱말이 아직 없으면 한국어(빈 칸 알림)
                make_og(sl, cover, srcs, lg, {"kick": uw["og_book_kick"], "on": uw["book_on"]})
            elif out in keep:
                (ASSETS / out).write_bytes(keep[out])
            else:
                raise SystemExit(f"출간일 책 카드({out})를 그릴 원본 글꼴을 찾지 못함")
    # 12/14 「탁본」 9:16 그림(assets/img/takbon.jpg — 시 전문)은 만들지 않음(make_takbon은 남겨 둠)
    make_icons()
    bind_ = lambda lg, h: ru_bind(h) if lg == "ru" else fr_bind(h) if lg == "fr" else h  # noqa: E731
    join_src = [bind_(lg, h) for lg, pg in pages.items() for k, h in pg.items() if k in TURBO_PG] + [page404]  # 갈아 끼우는 곳(메뉴 페이지 · 처리방침 · 404, 여섯 판)의 쪽 안 스크립트 해시를 먼저 모음 — 같은 CSP 한 벌
    join_src += [bind_(lg, h) for lg, h in priv.items() if h] + [bind_(lg, h) for lg, olds in priv_old.items() for h in olds.values()]
    for h_ in join_src:
        sc_, hd_ = csp_hashes(stamp(h_, raw=True))
        CSP_JOIN[0].update(sc_); CSP_JOIN[1].update(hd_)
    for lg, pg in pages.items():  # docs/index.html · docs/book/index.html … · 영어판은 docs/en/ · 일본어판은 docs/ja/ 아래 같은 꼴
        for k, h in pg.items():
            d = DOCS.joinpath(*(x for x in (lg if lg in TR else "", k) if x))
            d.mkdir(parents=True, exist_ok=True)
            (d / "index.html").write_text(stamp(ru_bind(h) if lg == "ru" else fr_bind(h) if lg == "fr" else h, join=k in TURBO_PG), encoding="utf-8")
    (DOCS / "404.html").write_text(stamp(page404, join=True), encoding="utf-8")
    if (CONTENT / "redirects.json").exists():  # 넘겨주는 작은 쪽(11/7) — 쪽들을 다 쓴 뒤라 '우리 쪽과 겹침'을 알 수 있음
        made, skipped = redirect_pages(load("redirects.json").get("items", []), base, DOCS)
        print(f"넘겨주기 {len(made)}쪽" + (f" · 찍지 않음 {len(skipped)}: {', '.join(skipped)}" if skipped else ""))
    for lg, html in priv.items():
        if html:
            d = DOCS / (f"{lg}/privacy" if lg in TR else "privacy")
            d.mkdir(parents=True, exist_ok=True)
            (d / "index.html").write_text(stamp(ru_bind(html) if lg == "ru" else fr_bind(html) if lg == "fr" else html, join=True), encoding="utf-8")
    for lg, olds in priv_old.items():
        for v, html in olds.items():
            d = DOCS / (f"{lg}/privacy" if lg in TR else "privacy") / v
            d.mkdir(parents=True, exist_ok=True)
            (d / "index.html").write_text(stamp(ru_bind(html) if lg == "ru" else fr_bind(html) if lg == "fr" else html, join=True), encoding="utf-8")
    (DOCS / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {base}/sitemap.xml\n", encoding="utf-8")
    # 사이트맵 lastmod = 쪽별 실제 수정일(11/19 어드민 세션 전달 · 동원 카드 '표 데이터에서 더 받을 칸' — 구글은 lastmod가 '꾸준히, 검증 가능하게' 정확할 때만 씀
    # https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap · 전엔 36주소 모두 빌드한 날). 쪽 본문(<main>)의 지문이 바뀐 날만 새 날짜:
    # 지문은 스크립트 · 스타일 · 주소 끝 ?v= 지문을 뺀 <main> 글 — 꾸밈 파일만 바뀐 날은 그대로. 기록은 lastmod.json(저장소에 둠 — 다른 작업 사본 · 다음 빌드가 이어 받음)
    # 견본 · 미리 보기 빌드(IG_TOKEN_FILE · IG_CACHE · SITE_TODAY를 준 빌드 — QA 견본 · 관리 화면 미리 보기)는 읽기만 하고 쓰지 않음(진짜 날짜를 견본 글로 덮지 않게)
    lm_path, today = HERE / "lastmod.json", build_day().isoformat()
    try:
        lm_old = json.loads(lm_path.read_text(encoding="utf-8")).get("pages", {})
    except (OSError, ValueError):
        lm_old = {}
    lm_new = {}
    for lg, pg in pages.items():
        for k, h in pg.items():
            m = re.search(r"<main\b.*?</main>", h, re.S)
            body = re.sub(r"<(script|style)\b.*?</\1>", "", m.group(0) if m else h, flags=re.S)
            mfp = hashlib.sha256(re.sub(r"\?v=[\w.-]+", "", body).encode("utf-8")).hexdigest()[:16]
            url = ("" if lg == "ko" else f"/{lg}") + "/" + (f"{k}/" if k else "")
            was = lm_old.get(url) or {}
            lm_new[url] = {"fp": mfp, "date": was["date"] if was.get("fp") == mfp and was.get("date") else today}
    if not any(os.environ.get(x) for x in ("IG_TOKEN_FILE", "IG_CACHE", "SITE_TODAY")) and lm_new != lm_old:
        lm_path.write_text(json.dumps({"_설명": "사이트맵 lastmod 기록(build.py가 씀 — 쪽 본문 지문이 바뀐 날). 손으로 고치지 않음", "pages": lm_new}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    lm_day = lambda pre, kp: (lm_new.get(f"{pre}/{kp}") or {}).get("date", today)  # noqa: E731
    (DOCS / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'
        + "".join(f'<url><loc>{e(base)}{pre}/{kp}</loc><lastmod>{lm_day(pre, kp)}</lastmod><xhtml:link rel="alternate" hreflang="ko" href="{e(base)}/{kp}"/>'
                  f'<xhtml:link rel="alternate" hreflang="en" href="{e(base)}/en/{kp}"/><xhtml:link rel="alternate" hreflang="ja" href="{e(base)}/ja/{kp}"/><xhtml:link rel="alternate" hreflang="ru" href="{e(base)}/ru/{kp}"/><xhtml:link rel="alternate" hreflang="es" href="{e(base)}/es/{kp}"/><xhtml:link rel="alternate" hreflang="fr" href="{e(base)}/fr/{kp}"/>'
                  f'<xhtml:link rel="alternate" hreflang="x-default" href="{e(base)}/{kp}"/></url>'
                  for pre in ("", "/en", "/ja", "/ru", "/es", "/fr") for kp in (f"{k}/" if k else "" for k in PAGES))  # lastmod는 빌드한 날 · x-default는 머리말과 같게(10/27 가5) · 쪽마다(10/31) · 일본어판(11/1)
        + "</urlset>\n", encoding="utf-8")
    for lg in LANGS:  # 웹 앱 매니페스트(11/3 동원 버튼 "B NAM DONGWON" — 목업 기준/브랜드 시안/홈화면이름시안_v1): 홈 화면 이름은 맨 위 띠 표장과 같은 말 · 세 판 같음,
        # 판마다 시작 주소만 그 판 · display는 browser(주소창 · 공유가 그대로인 바로가기 — 앱처럼 감싸지 않음, 담백하게) · 바탕 · 띠 색은 흰 바탕
        pre = f"/{lg}/" if lg in TR else "/"
        man = {"name": "NAM DONGWON", "short_name": "NAM DONGWON", "lang": lg, "dir": "ltr", "id": pre, "start_url": pre, "scope": "/",
               "display": "browser", "background_color": "#ffffff", "theme_color": "#ffffff",
               "icons": [{"src": f"/icon-{s}.png", "sizes": f"{s}x{s}", "type": "image/png", "purpose": "any maskable"} for s in (192, 512)]}
        (DOCS / (f"{lg}/manifest.webmanifest" if lg in TR else "manifest.webmanifest")).write_text(json.dumps(man, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for lg, xml in feeds(site, base).items():  # RSS(11/3) — 판마다 그 판 맨 위에
        (DOCS / (f"{lg}/feed.xml" if lg in TR else "feed.xml")).write_text(xml, encoding="utf-8")
    (DOCS / ".nojekyll").write_text("", encoding="utf-8")  # GitHub Pages가 파일을 다시 가공하지 않게
    # 연결 끊김 한 장(11/5 'A') — 서비스 워커는 사이트 맨 위(/sw.js)라야 세 판 모두를 지킴 · 글은 ui.json offline
    (DOCS / "sw.js").write_text((SRC / "sw.js").read_text(encoding="utf-8").replace("__TEXT__", json.dumps(load("ui.json")["offline"], ensure_ascii=False)), encoding="utf-8")
    if (CONTENT / "CNAME").exists():  # 도메인을 산 뒤에만 둔다 — docs는 매번 새로 만들어지므로 여기서 옮겨 넣음
        shutil.copy2(CONTENT / "CNAME", DOCS / "CNAME")

    gap_check()
    brace_check()
    scale_check()  # 맨 끝 '합계' 줄 앞에(시험 묶음이 끝 줄을 읽음)

    # 무게 보고
    total = 0
    rows = []
    for f in sorted(DOCS.rglob("*")):
        if f.is_file():
            total += f.stat().st_size
            rows.append((f.stat().st_size, f.relative_to(DOCS)))
    for size, rel in sorted(rows, reverse=True)[:8]:
        print(f"{size/1024:9.0f} KB  {rel}")
    print(f"합계 {total/1024/1024:.1f} MB · 파일 {len(rows)}개 → {DOCS}")


if __name__ == "__main__":
    if sys.argv[1:] == ["--tool-versions"]:
        print_build_tools()
    else:
        main()
