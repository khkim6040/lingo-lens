# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 개요

Chrome MV3 익스텐션. 페이지를 학습 언어로 번역하고, 번역된 단어에 호버하면 모국어 뜻 카드를 띄운다.
번역은 Chrome 내장 Translator / LanguageDetector API(온디바이스)만 쓴다. 빌드 단계·번들러·린터가 없다 — 소스 파일이 그대로 로드된다. 런타임 의존성은 한자 읽기용으로 `src/vendor/`에 복사해 둔 두 라이브러리(kuromoji, pinyin-pro)와 한자 자료(`vendor/kanji/kanji.json`)뿐이다(npm 의존성 아님).

## 명령

```bash
npm i && npx playwright install chromium   # 최초 1회
npm test                                     # = node test/aligner.cjs && node test/e2e.cjs
node test/aligner.cjs                        # 원문 짝 찾기만. 브라우저 없이 몇 초면 끝난다
npm run pack                                 # 웹 스토어 업로드용 lingo-lens.zip (런타임 파일만)
npm run store:shots                          # 스토어 스크린샷·프로모션 타일 → store/out/{ko,en}/ (mock + store/demo/dict.js)
```

- PR을 올리면 GitHub Actions(`.github/workflows/test.yml`)가 `npm test`를 돌리고, 스크린샷을 `screenshots` 아티팩트로 남긴다.
- 결과는 `PASS/FAIL <시나리오명>` 목록과 `n/m passed`로 출력되고, 스크린샷은 `test/out/`(gitignore)에 남는다.
- **E2E에 단일 테스트 실행 기능은 없다.** `test/e2e.cjs`의 `check(...)` 블록들은 하나의 브라우저·페이지 상태(번역 on/off, 단어장 내용, 언어쌍 생성 여부)를 순서대로 공유하므로, 하나만 떼어 돌리면 앞 단계 상태가 없어 실패한다. 범위를 줄이려면 뒤쪽 블록을 임시로 주석 처리한다.
- 수동 확인: `chrome://extensions` → 개발자 모드 → 이 폴더를 "압축해제된 확장 프로그램 로드". Chrome 138+ & HTTPS 페이지 필요.

## 아키텍처

### 모듈 시스템: `globalThis.LL` 네임스페이스
ES 모듈이 아니다. 각 파일은 IIFE이고 `globalThis.LL`에 붙는다. content script들은 같은 isolated world를 공유하므로 **`manifest.json`의 `content_scripts[0].js` 순서가 곧 의존성 순서**다 (`settings → ja-numbers → engine → aligner → ui → page-translator → lookup → main`). 파일을 추가하면 manifest에 올바른 위치로 넣어야 한다. `src/shared/settings.js`는 popup(`popup.html`의 `<script>`)에서도 같은 방식으로 쓴다.

### UI 문구: `_locales`
사용자에게 보이는 문구는 모두 `_locales/{ko,en}/messages.json`에 있고 `LL.t(key, ...subs)`(= `chrome.i18n.getMessage`)로 꺼낸다. popup HTML은 `data-i18n` 속성으로 채운다. 키를 추가하면 ko·en 둘 다 넣어야 한다(E2E가 키 일치를 검사). 기본 로케일은 `en`.

### 실행 흐름
- `content/main.js` — 상태 머신 `idle → starting → active`. FAB 클릭·단축키 keydown(설정 `hotkey`, 기본 `Alt+Shift+KeyT`. `LL.hotkeyFromEvent(e)` 문자열과 비교)·popup 메시지(`LL_TOGGLE`, `LL_GET_STATUS`)가 모두 `toggle()`로 모인다. 상태 변경 시 `LL_STATUS`를 background로 보내 툴바 배지를 단다.
- `start()`가 `Engine`을 만들고, 원문 언어 == 학습 언어면 **읽기 모드**(`PageTranslator` 없이 `WordLookup`만, `isTarget = LL.isReadableText`), 아니면 번역 모드(`isTarget = page.isTranslated`).
- `content/engine.js` — Translator 2개: `forward`(원문→학습어, 페이지 번역), `backward`(학습어→모국어, 뜻 조회). 교체 가능한 인터페이스는 `init / translate / lookup / destroy`.
- `content/page-translator.js` — 텍스트 노드의 `nodeValue`만 교체(DOM 구조 불변). `originals: Map<Text,string>` + `applied: WeakMap`으로 "우리가 쓴 값인지"를 판별해 페이지 자체 변경과 구분하고 복원한다. IntersectionObserver로 지연 번역, MutationObserver로 동적 콘텐츠 처리, 단일 순차 큐(`pump`). 원문이 비라틴 문자 언어면 그 문자가 없는 텍스트 노드는 건너뛴다(`SOURCE_SCRIPT`).
- `content/lookup.js` — DOM을 쪼개지 않는다: `caretPositionFromPoint` → `Intl.Segmenter(word).containing()`으로 단어 탐색, 하이라이트는 CSS Custom Highlight API(`lingo-lens-hover`). 일본어는 `4|時`처럼 떨어진 숫자와 단위를 `LL.jaNumbers.wordAt()`으로 한 단어로 묶는다.
- `shared/ja-numbers.js` — 숫자가 붙은 일본어 단어의 읽기(一人 → ひとり, 4時 → よじ, 10分 → じゅっぷん). kuromoji의 사전은 숫자와 단위를 따로 읽으므로 background의 `tokensOf()`가 이 값으로 덮어쓴다. 사전 파일(`vendor/`)은 고치지 않는다. 표에 없는 단위(羽, 組 등)는 사전 그대로 두고, 새 단위는 소리가 바뀌는 묶음에 한 줄 더한다. 日本처럼 단어 하나를 고칠 때는 background의 `READINGS`에 더한다.
- `shared/ja-homographs.js` — 글자는 같고 읽기가 갈리는 일본어 단어(金 かね/きん, 角 かど/つの, 開いている あいて). background의 `tokensOf()`만 쓴다(content script 목록에는 없다). 홀로 쓰이면 늘 같은 읽기인 명사는 `ALONE`에 한 줄, 이웃한 말로 가려야 하면 `RULES`(명사)나 `STEMS`(용언)에 더한다. 단서가 없으면 `undefined`를 돌려 사전 읽기를 둔다. 고칠 때는 `test/aligner.cjs`의 표에 문장을 더하고, 土曜日·税金·5年後처럼 다른 명사에 붙은 말이 그대로인지 함께 본다.
- 카드 안 문장 — `lookup.js`의 `showWords()`가 문장을 단어(unit)로 나눠 `<span class="w">`로 그린다(카드는 우리 Shadow DOM이라 쪼개도 된다). 단어에 호버하면 풀이(`.tip`)를 띄우고 원문 짝을 표시한다. 일본어는 background에 `LL_UNITS {text}`를 보내 문장째 형태소 분석한 결과를 쓰고(`歩いて`가 한 단어, 읽기도 문맥대로), 나머지 언어나 실패 때는 `Intl.Segmenter`를 쓴다. 페이지 쪽 호버는 여전히 `Intl.Segmenter`라 `歩`만 잡히므로, 겹치는 unit의 짝을 표시한다.
- 카드 제목의 한자 — 한 글자씩 `<span class="k">`이고, 호버하면 `LL_KANJI {word, at, lang}`으로 음독·훈독·훈음을 받아 같은 `.tip`에 띄운다. 단어 안에서의 소리(紅葉의 紅 → こう)는 `LL_UNITS`가 문장을 나눌 때 함께 준 `chars`에서 꺼낸다. `splitReading()`이 사전 읽기에 연탁·촉음을 더해 맞춰 보고, 맞지 않으면(今日) 비워 둔다. 뜻은 모국어가 한국어일 때만 훈음, 그 밖에는 backward 번역기다.
- `vendor/kanji/kanji.json` — `{한자: [음독, 훈독, 훈음]}`. KANJIDIC(CC BY-SA 4.0)과 libhangul(BSD)에서 `scripts/build-kanji.cjs`로 만든다. 손으로 고치지 말고, 훈음이 이상한 글자는 `scripts/hunum-fixes.txt`에 대표 훈음을 적어 다시 만든다(음이 자료에 없으면 스크립트가 멈춘다). KANJIDIC 라이선스 때문에 팝업 아래의 출처 표시와 `NOTICE.md`를 지우면 안 된다.
- `content/aligner.js` — 번역문 단어 ↔ 원문 어절 짝(`LL.SentencePair`). Translator API가 대응 정보를 주지 않아 ① 단어 뜻이 원문 어절에 보이는지(모국어 == 원문 언어일 때) ② 어절을 하나씩 forward로 번역한 결과가 번역문의 그 자리와 겹치는지 ③ 한국어↔일본어면 양옆 짝 사이에 어절이 하나만 남았는지 순으로 본다. 위치만으로는 짝짓지 않고, 애매하면 빈 배열을 돌려준다(틀린 표시가 없는 표시보다 나쁘다). ②는 페이지 번역과 같은 인스턴스를 쓰므로 한 번에 하나씩 요청하고 카드가 닫히면(`close()`) 멈춘다.
- `background.js` — 툴바 배지와 **한자 읽기**, 일본어 문장 나누기(`LL_UNITS`), 한자 풀이(`LL_KANJI`). `lookup.js`가 학습 언어가 `ja`·`zh`·`zh-Hant`이고 단어에 한자가 있을 때 `LL_READING {word, lang, text, at}`을 보내면 히라가나(kuromoji) 또는 병음(pinyin-pro)을 돌려준다. `text`·`at`은 단어가 든 문장과 자리로, 数日後의 後처럼 더 큰 단어의 일부면 그 안에서 나는 소리(ご)를 돌려주고, 一月一日의 一日(ついたち)처럼 문맥에 따라 갈리는 읽기를 카드 안 문장과 맞춘다. 라이브러리는 최상위 `importScripts`로 불러오고(MV3는 설치 후 지연 import 불가), kuromoji 사전(17MB)은 첫 요청 때 로드한다. worker가 유휴 종료되면 다음 요청에서 다시 로드된다. `dicPath`는 상대 경로여야 한다(로더가 `//`를 합쳐 절대 URL을 깨뜨림).
- `content/ui.js` — `<lingo-lens-root>` Shadow DOM 안의 FAB·토스트·카드. 테스트는 `lingo-lens-root .fab` 같은 셀렉터로 접근한다.
- `popup/popup.js` — 설정은 `chrome.storage.sync`, 단어장은 `chrome.storage.local`(`wordbook` 키). content script는 `storage.onChanged`로 설정을 반영하고, 언어 설정이 바뀌면 번역을 끈다. 이미 열려 있던 탭에 content script가 없으면 popup이 manifest의 파일 목록으로 `scripting.executeScript`/`insertCSS` 주입 후 재전송한다.

### 핵심 제약: 사용자 활성화(user activation)
`Translator.create()`는 모델이 `downloadable`이면 사용자 활성화가 필요하고, Chrome은 사이트가 그 언어쌍으로 한 번 create()하기 전까지 항상 `downloadable`로 보고한다. popup 클릭은 페이지 활성화가 아니므로 **사이트별 첫 실행은 페이지 내 FAB 클릭이나 keydown으로만 가능**하다. 그래서:
- 단축키를 `chrome.commands`가 아닌 페이지 `keydown` 리스너로 구현했다.
- `Engine.init()`은 두 `create()`를 같은 틱에 시작한다(활성화 유효 시간 내).
- `NotAllowedError`는 `LL.NeedUserGesture`로 변환되어 안내 토스트로 이어진다.
이 흐름을 바꾸는 수정은 이 제약을 깨지 않는지 확인해야 한다.

## 테스트 구조

- `test/aligner.cjs`는 `aligner.js`와 `background.js`를 Node vm에 올려 `test/align-cases.cjs`의 연습 문장으로 짝이 맞는지 본다. 번역값은 지어낸 것이라 규칙이 망가졌는지만 알려 준다. 실제 번역에서 틀린 짝을 보면 그 문장을 여기에 더하고 고친다.
- `test/e2e.cjs`가 익스텐션을 임시 폴더로 복사하고 manifest의 content script 맨 앞에 `test/mock-ai.js`를 끼워 넣은 뒤 실제 Chromium에 로드한다. 실제 Chrome AI 대신 mock만 쓰며, mock도 "미생성 언어쌍 + 활성화 없음 → NotAllowedError"를 재현하고, 생성한 언어쌍은 origin별 localStorage에 남겨 새로고침 후에도 유지한다. 처음 보는 사이트가 필요하면 `localhost` 대신 `127.0.0.1`로 연다.
- UI 언어는 OS 설정을 따르므로, 테스트 사본은 `_locales/en`을 ko 문구로 덮어 한국어 UI로 고정한다(기대값이 한국어).
- mock 번역은 사전(`KO_JA`, `JA_KO`) 기반이다. `test/site/*.html`에 문장을 추가하면 mock 사전에도 대응 항목을 넣어야 기대값이 맞는다(없으면 `[ja]원문` / `뜻:원문`).
- 테스트 사이트는 `127.0.0.1` 로컬 서버(localhost는 secure context)로 제공된다.
- Playwright의 `evaluate`/클릭은 ~5초간 일시적 활성화를 남기므로, "활성화 없는 popup 토글"은 `sendToggle()`이 5.5초 기다린 뒤 service worker에서 `setTimeout`으로 메시지를 보낸다.
- 마지막 체크는 콘솔/페이지 에러가 하나도 없어야 통과한다.

## 알려진 한계 (의도된 현 상태)

인라인 태그로 끊긴 문장은 조각별 번역(원문 짝도 그 조각 안에서만 찾음), 뜻은 단어 단독 처리(문맥 없음), 페이지에서 호버한 단어의 읽기도 단독 처리(기본형 없음, 다음자·동형이음어는 대표 읽기. 카드 안 일본어 단어는 문장째 분석), 원문 짝은 추정이라 의역된 단어는 비어 있을 수 있음, 번역·뜻 조회가 인스턴스별 순차 실행, SRS 없음(CSV → Anki), 최상위 프레임만 지원·속성(placeholder/alt) 미번역.
