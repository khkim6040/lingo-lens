# Lingo Lens

웹페이지를 **공부하는 언어로 번역**해서 읽고, 모르는 단어는 **마우스를 올려 바로 뜻**을 보는 Chrome 익스텐션.
번역은 Chrome 내장 Translator API(온디바이스)로 돌아가서 **API 키·비용·외부 서버 전송이 없다.**

## 설치

1. `chrome://extensions` → 우측 상단 **개발자 모드** 켜기
2. **압축해제된 확장 프로그램 로드** → 이 폴더(`manifest.json`이 있는 위치) 선택
3. 요구사항: **데스크톱 Chrome 138+**, **HTTPS 페이지**(Translator API는 보안 컨텍스트 전용)

## 사용법

| 동작 | 방법 |
| --- | --- |
| 번역 켜기/끄기 | 페이지 우측 하단 `訳` 버튼 · `Alt(⌥)+Shift+T` · 툴바 팝업 버튼 |
| 단어 뜻 | 번역된 단어에 마우스 올리기 (설정에서 `Alt 누른 채`로 변경 가능) |
| 구절 뜻 | 드래그로 선택 (80자 이하) |
| 발음 | 카드의 🔊 (Web Speech API) |
| 단어장 | 카드의 ☆ → 팝업에서 확인·삭제·CSV 내보내기(Anki 가져오기용) |

- 학습 언어로 이미 쓰인 페이지(예: 일본어 뉴스)에서 켜면 **번역 없이 뜻 보기만** 켜진다(읽기 모드).
- **처음 쓰는 사이트에서는 페이지 안의 `訳` 버튼이나 단축키로 켜야 한다.** 이유는 아래 "설계 메모" 참고.
  첫 실행 때 언어팩을 내려받는 동안 버튼에 진행률(%)이 표시된다.

## 구조

```text
manifest.json
src/
  shared/settings.js        설정(storage.sync)·단어장(storage.local) — content script와 popup 공용
  content/engine.js         Translator/LanguageDetector 래퍼 (forward: 원문→학습어, backward: 학습어→모국어)
  content/page-translator.js 텍스트 노드 단위 번역, 지연 번역(IntersectionObserver), SPA 대응(MutationObserver), 원문 복원
  content/lookup.js         마우스 좌표 → 단어 히트테스트 → 뜻 카드, 드래그 선택, 저장·발음
  content/ui.js             Shadow DOM UI (FAB·토스트·단어 카드)
  content/main.js           상태 머신(idle/starting/active), 단축키, 팝업 메시지 처리
  content/content.css       ::highlight() 스타일
  popup/                    설정·단어장
  background.js             탭별 ON 배지
test/                       Playwright E2E (Translator API만 mock, 실제 Chromium에 익스텐션 로드)
```

## 설계 메모

- **번역 엔진 = Chrome 내장 Translator API.** 무료·로컬 실행이라 개인 학습용으로 부담이 없다.
  `engine.js`의 인터페이스(`init / translate / lookup / destroy`)만 맞추면 DeepL 같은 클라우드 엔진으로 교체할 수 있다.
- **사용자 활성화 제약.** 모델이 `downloadable`이면 `Translator.create()`에 사용자 활성화(클릭·키 입력)가 필요하다.
  그런데 Chrome은 프라이버시 보호를 위해 *사이트가 해당 언어쌍으로 한 번 create()하기 전까지* 항상 `downloadable`로 보고한다.
  팝업 클릭은 페이지의 활성화가 아니므로, 사이트별 첫 실행은 페이지 안 버튼/단축키(keydown)로 받는다.
  한 번 만든 뒤에는 팝업에서 켜도 동작한다. (단축키를 `chrome.commands`로 등록하지 않은 이유도 같다 — 활성화가 생기지 않음)
- **단어 찾기는 DOM을 쪼개지 않는다.** `caretPositionFromPoint`로 커서 아래 텍스트 오프셋을 얻고,
  `Intl.Segmenter(lang, { granularity: 'word' })`의 `containing()`으로 그 자리의 단어를 찾는다.
  일본어·중국어처럼 띄어쓰기가 없는 언어도 ICU 사전 기반으로 분할된다.
  하이라이트는 CSS Custom Highlight API라 페이지 DOM·레이아웃에 영향이 없다.
- **페이지 번역은 텍스트 노드의 `nodeValue`만 교체**해서 링크·이벤트 핸들러·레이아웃을 보존한다.
  원문은 `Map<Text, string>`에 보관해 복원과 카드의 '원문' 표시에 쓴다.

## 알려진 한계 → 다음 단계 후보

1. **인라인 태그로 끊긴 문장은 조각별로 번역된다.** (`자세한 내용은 <a>여기</a>를 확인하세요` → 3조각)
   블록 단위로 합쳐 placeholder를 넣어 번역한 뒤 다시 나누는 방식이 정석이지만 복잡도가 크다.
2. **뜻이 '단어 단독 번역'이라 문맥 반영이 약하고 기본형·읽기가 없다.**
   일본어는 kuromoji.js/Sudachi로 기본형(食べました→食べる)·후리가나를 붙이거나,
   Prompt API(Gemini Nano)로 문맥 뜻을 보강할 수 있다(지원 언어·하드웨어 조건 확인 필요).
3. 번역은 인스턴스당 순차 실행이라 긴 페이지 번역 중에는 뜻 조회가 늦어질 수 있다.
4. 단어장 복습(SRS) 기능 없음 → 현재는 CSV로 Anki에 넘기는 흐름.
5. 최상위 프레임만 지원(iframe 미지원), 입력창 placeholder·alt 등 속성은 번역하지 않음.

## 테스트

```bash
npm i
npx playwright install chromium
npm test   # 20개 시나리오: 활성화 제약, 번역/복원, 지연·동적 번역, 호버/선택 카드, 단어장, 읽기 모드, 팝업
```
