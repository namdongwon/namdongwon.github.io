# 웹사이트 빌드 도구

`build.py`는 실행한 Python과 Pillow, fontTools, WOFF2가 사용하는 Brotli 백엔드의 버전을 첫 줄 `BUILD_TOOLS`에 JSON으로 남겨요. Pillow가 사용하는 JPEG·WebP·FreeType 버전과 Python 실행 파일, 설치 메타데이터 `RECORD`의 SHA-256도 함께 남겨요. 설치 메타데이터가 없는 패키지의 해시는 `null`이에요. 릴리스 기록에 이 한 줄과 소스 커밋을 함께 보관해요.

생성 없이 확인하려면 실제로 빌드할 Python으로 실행해요.

```sh
python3 build.py --tool-versions
```

## 2026-12-16 확인

| 실행 환경 | Python | Pillow | fontTools | Brotli |
|---|---|---|---|---|
| 통합 모바일 검수에 사용한 `tools/.venv` | 3.9.6 | 11.3.0 | 4.60.2 | 1.2.1 |
| 어드민 빌드에 설정된 `tools/.venv-admin` | 3.14.10 | 11.3.0 | 4.60.2 | 1.2.1 |

공개 중인 생성물을 만들 때 실제로 기록된 도구 버전과 해시는 확인하지 못했어요. Python 3.9는 업스트림 지원이 종료됐어요. [Python 3.9 릴리스 일정](https://peps.python.org/pep-0596/)

| 도구 | 격리 환경에서 비교할 후보 | 공식 자료 |
|---|---|---|
| Python | 3.14.11. 3.14.10의 해시 관련 권고는 OpenSSL FIPS 모드에 적용돼요. | [수정판](https://www.python.org/downloads/release/python-31411/) · [보안 공지](https://mail.python.org/archives/list/security-announce%40python.org/message/PXVTTOBPUMFJSSUXN6XCS7FC5DZOSZXK/) |
| Pillow | 13.0.0. JPEG·EXIF 보안 수정이 있고 macOS 휠의 FreeType 등 네이티브 구성도 바뀌어요. | [유지보수자 변경 기록](https://pillow.readthedocs.io/en/stable/releasenotes/13.0.0.html) |
| fontTools | 4.69.1. WOFF·WOFF2 압축 해제 제한을 도입한 4.69.0의 재배포판이에요. | [4.69.0](https://github.com/fonttools/fonttools/releases/tag/4.69.0) · [4.69.1](https://github.com/fonttools/fonttools/releases/tag/4.69.1) |
| Brotli | 현재 백엔드 기준 1.2.1. BrotliCFFI를 쓰는 환경에서는 1.2.1.0이 대응 수정판이에요. | [공급자 릴리스](https://github.com/google/brotli/releases/tag/v1.2.1) · [패키지별 수정 범위](https://github.com/advisories/GHSA-9v8h-qqgm-4m35) |

도구 교체는 후보 승인 후 진행해요. 같은 소스 커밋·같은 원본 글꼴·사진으로 격리된 폴더에 각각 빌드하고, 출력 파일 목록과 지문, 사진 픽셀·크롭, 글꼴 문자 목록과 대표 화면을 비교해요.
