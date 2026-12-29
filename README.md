# namdongwon.com

> **움직이기만 하는 것들 사이에서, 숨 쉬는 것을 오래 보게 하는 곳.**

남동원의 개인 사이트입니다. 첫 시집 『문을 열고 나오면 살아 있는 것들로 가득 차 있다』, 영화·책·전시 리뷰 채널 ‘아름다울 남’, 직접 찍은 사진을 한곳에 모읍니다. 한국어 · 영어 · 일본어 · 러시아어 · 스페인어 · 프랑스어 여섯 판입니다.

## 폴더

| 자리 | 무엇 |
|---|---|
| `content/` | 내용 — 글(`site.json` · `ui.json` · `seo.json`) · 「탁본」 원고(`poem*.txt`) · 영상 목록(`videos.json`) · 사진 목록(`photos.json` · `photo_art.json`) · 표지와 사진 원본 · 글꼴 라이선스 |
| `src/` | 모양(`style.css`)과 움직임(`main.js` 외) |
| `build.py` | `content/`와 `src/`를 읽어 `docs/`를 새로 만듭니다 |
| `docs/` | 결과물 — GitHub Pages가 이 폴더를 그대로 보여 줍니다. 직접 고치지 않습니다(다시 만들면 덮어씀) |

## 만들어 보기

Python 3와 Pillow, fontTools · brotli(글꼴을 쓰는 글자만 남겨 woff2로 줄임)가 필요합니다. 방문자가 받는 스크립트의 주석 · 빈칸은 esbuild로 뺍니다 — 저장소 옆 `build_tools/`에 `npm install --prefix ../build_tools esbuild@0.28.2 --save-exact`(없으면 그대로 옮기고 알려 줍니다).

```bash
python3 build.py
```

`docs/index.html`을 브라우저로 열거나 `docs/`를 정적 서버로 띄워 휴대폰 · 컴퓨터 크기로 확인합니다. 토큰 · 열쇠 같은 비밀은 저장소에 두지 않습니다(`.gitignore`가 흔한 꼴을 막아 둡니다).

## 짜임 한눈에

- 글은 `content/`의 JSON · 텍스트가 원본이고, 빌드가 쪽 여섯(소개 · 시집 · 인스타그램 · 유튜브 · 방명록 · 연락) × 판 여섯과 처리방침 · 404 · 사이트맵 · 피드를 `docs/`에 만듭니다.
- 판(언어)마다 글은 `ui.json` · `site.json`의 같은 칸에 말별로 둡니다. 번역이 없는 칸은 한국어 그대로 나옵니다.
- 사진 칸은 `content/photos.json`의 목록과 `content/photos/`의 사진을 씁니다(폭 1080 · 사진 속 정보(EXIF · 위치)를 지운 것만 넣습니다). 띠의 색과 차례는 목록의 `bar` · `avg`입니다.
- 쿠키를 쓰는 방문 통계(GA4)는 동의한 방문에서만 불러옵니다. Clarity와 쿠키 없는 방문 셈(Cloudflare 웹 분석)은 지금 꺼져 있습니다.
- 보안 덧막이: GitHub Pages는 응답 머리줄을 바꿀 수 없어 쪽마다 `<meta>` CSP를 넣습니다(스크립트는 해시로만 허락).

## 올리기

이 폴더가 곧 공개 저장소이고, `main` 가지의 `docs/`를 GitHub Pages가 보여 줍니다. 고친 뒤 `build.py`로 다시 만들고 `docs/`까지 함께 커밋 · 푸시합니다.

## 글꼴

사이트에 쓰는 글자만 남겨 woff2로 줄인 판을 씁니다(`build.py`가 만들 때마다 다시 줄임).

- 본명조(BonMyeongjo KR — Noto Serif CJK KR · Adobe) — SIL Open Font License 1.1
- Pretendard — SIL Open Font License 1.1(줄인 판은 ‘NDW Sans’)
- 영어 · 일본어 · 러시아어 판 글꼴 등 나머지의 출처와 라이선스는 `content/licenses/`와 `docs/assets/fonts/`(FONTS.txt)에 글꼴과 함께 둡니다.
