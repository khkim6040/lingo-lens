# Lingo Lens

웹페이지를 공부하는 언어로 번역해서 읽고, 모르는 단어에 마우스를 올리면 바로 뜻을 보여 주는 Chrome 익스텐션입니다.
번역은 Chrome 내장 Translator API가 기기 안에서 처리합니다. API 키도 비용도 필요 없고, 페이지 내용이 외부 서버로 나가지 않습니다.

### 적용 전
<img width="1729" height="960" alt="image" src="https://github.com/user-attachments/assets/3acd2707-240a-4524-9567-7310754949a5" />


### 적용 후
<img width="1764" height="960" alt="image" src="https://github.com/user-attachments/assets/e58aa0a7-d45a-4389-b558-9eaab5d78b2c" />


#### 호버 혹은 드래그 시 문장&단어 뜻풀이
<img width="1742" height="953" alt="image" src="https://github.com/user-attachments/assets/755d4694-1f73-428b-a92d-ff0018299989" />

#### 옵션
- 언어 설정: 학습 언어(페이지를 번역할 언어), 모국어(뜻을 보여 줄 언어), 원문 언어(자동 감지 또는 직접 지정)
  - 지원 언어(39개): 한국어, 영어, 일본어, 중국어(간체·번체), 아랍어, 불가리아어, 벵골어, 체코어, 덴마크어, 독일어, 그리스어, 스페인어, 핀란드어, 프랑스어, 히브리어, 힌디어, 크로아티아어, 헝가리어, 인도네시아어, 이탈리아어, 칸나다어, 리투아니아어, 마라티어, 네덜란드어, 노르웨이어, 폴란드어, 포르투갈어, 루마니아어, 러시아어, 슬로바키아어, 슬로베니아어, 스웨덴어, 타밀어, 텔루구어, 태국어, 튀르키예어, 우크라이나어, 베트남어
- 뜻 보기 방식: 마우스를 올리면 바로 보기, 또는 Alt(⌥)를 누른 채 올릴 때만 보기
- 호버 지연: 마우스를 올린 뒤 카드가 뜨기까지 기다리는 시간(ms)
- 자동 번역: 페이지를 열면 바로 번역합니다. 켜면 `訳` 버튼은 숨겨집니다
- 번역 버튼 표시: 페이지 우측 하단 `訳` 버튼을 보이거나 숨깁니다
- 단어장: 저장한 단어 확인·삭제, CSV 내보내기(Anki 가져오기용)

<img width="396" height="561" alt="image" src="https://github.com/user-attachments/assets/962e4a4d-82ab-4664-841d-0a32c2a46f30" />



## 설치

1. `chrome://extensions`에서 우측 상단의 개발자 모드를 켭니다.
2. "압축해제된 확장 프로그램 로드"를 누르고 이 폴더(`manifest.json`이 있는 위치)를 선택합니다.
3. 데스크톱 Chrome 138 이상이 필요합니다. Translator API는 보안 컨텍스트에서만 열려 있어서 HTTPS 페이지에서만 동작합니다.

## 사용법

| 동작 | 방법 |
| --- | --- |
| 번역 켜기/끄기 | 페이지 우측 하단 `訳` 버튼, `Alt(⌥)+Shift+T`, 툴바 팝업 버튼 |
| 자동 번역 | 팝업 설정의 "페이지를 열면 자동 번역". 켜면 `訳` 버튼은 숨겨지고, 처음 쓰는 사이트에서는 페이지를 처음 클릭하거나 키를 누를 때 시작합니다 |
| 단어 뜻 | 번역된 단어에 마우스 올리기 (설정에서 Alt를 누른 채 올릴 때만 뜨도록 바꿀 수 있음) |
| 구절 뜻 | 80자 이하로 드래그해서 선택 |
| 발음 | 카드의 🔊 (Web Speech API) |
| 단어장 | 카드의 ☆로 저장, 팝업에서 확인·삭제·CSV 내보내기(Anki 가져오기용) |

- 이미 학습 언어로 쓰인 페이지(예: 일본어 뉴스)에서 켜면 번역은 하지 않고 뜻 보기만 켭니다. 이걸 읽기 모드라고 부릅니다.
- 처음 쓰는 사이트에서는 페이지 안의 `訳` 버튼이나 단축키로 켜야 합니다. 팝업 버튼으로는 첫 실행이 되지 않는데, 이유는 아래 설계 메모에 적었습니다.
  첫 실행 때는 언어팩을 내려받는 동안 버튼에 진행률(%)이 표시됩니다.

## 구조

```text
manifest.json
_locales/                    UI 문구 (ko, en)
src/
  shared/settings.js         설정(storage.sync)·단어장(storage.local), content script와 popup 공용
  content/engine.js          Translator/LanguageDetector 래퍼 (forward: 원문→학습어, backward: 학습어→모국어)
  content/page-translator.js 텍스트 노드 단위 번역, 지연 번역(IntersectionObserver), SPA 대응(MutationObserver), 원문 복원
  content/lookup.js          마우스 좌표 → 단어 히트테스트 → 뜻 카드, 드래그 선택, 저장·발음
  content/ui.js              Shadow DOM UI (FAB·토스트·단어 카드)
  content/main.js            상태 머신(idle/starting/active), 단축키, 팝업 메시지 처리
  content/content.css        ::highlight() 스타일
  popup/                     설정·단어장
  background.js              탭별 ON 배지
test/                        Playwright E2E (Translator API만 mock, 실제 Chromium에 익스텐션 로드)
```

## 설계 메모

### 번역 엔진

Chrome 내장 Translator API를 씁니다. 무료이고 로컬에서 돌아가니 개인 학습용으로 부담 없이 쓸 수 있습니다.
`engine.js`의 인터페이스(`init / translate / lookup / destroy`)만 맞추면 DeepL 같은 클라우드 엔진으로 바꿀 수 있습니다.

### 사용자 활성화 제약

모델 상태가 `downloadable`이면 `Translator.create()`를 부를 때 사용자 활성화(클릭이나 키 입력)가 있어야 합니다.
문제는 Chrome이 프라이버시 보호를 위해, 사이트가 그 언어쌍으로 `create()`를 한 번 부르기 전까지 항상 `downloadable`로 보고한다는 점입니다.
팝업 클릭은 페이지에 활성화를 남기지 않습니다. 그래서 사이트별 첫 실행은 페이지 안의 버튼이나 단축키(keydown)로 받습니다.
한 번 만들고 나면 그다음부터는 팝업에서 켜도 됩니다.
단축키를 `chrome.commands`로 등록하지 않은 것도 같은 이유입니다. `chrome.commands`로는 활성화가 생기지 않습니다.

### 단어 찾기

DOM을 쪼개지 않습니다. `caretPositionFromPoint`로 커서 아래의 텍스트 오프셋을 얻고, `Intl.Segmenter(lang, { granularity: 'word' })`의 `containing()`으로 그 자리의 단어를 찾습니다.
일본어나 중국어처럼 띄어쓰기가 없는 언어도 ICU 사전으로 나뉩니다.
하이라이트는 CSS Custom Highlight API로 그리기 때문에 페이지의 DOM과 레이아웃은 바뀌지 않습니다.

### 페이지 번역

텍스트 노드의 `nodeValue`만 바꿉니다. 덕분에 링크와 이벤트 핸들러, 레이아웃이 그대로 남습니다.
원문은 `Map<Text, string>`에 담아 두었다가 복원할 때와 카드에 원문을 보여 줄 때 씁니다.
원문이 한국어·일본어·중국어·러시아어·태국어처럼 고유 문자를 쓰는 언어면, 그 문자가 없는 조각(파일명, 영어 메뉴, 사람 이름 등)은 번역하지 않습니다. 짧은 조각을 억지로 번역해 생기는 오역(`lingo-lens` → リンゴレンズ)을 막기 위해서입니다. 라틴 문자 언어는 이렇게 구분할 수 없어 모두 번역합니다.

## 알려진 한계와 다음에 할 만한 것

1. 인라인 태그로 끊긴 문장은 조각마다 따로 번역됩니다. `자세한 내용은 <a>여기</a>를 확인하세요`는 세 조각으로 나뉘어 번역됩니다.
   블록 단위로 합쳐 placeholder를 넣고 번역한 뒤 다시 나누는 게 정석이지만, 구현이 꽤 복잡해집니다.
2. 뜻은 단어만 떼어 번역한 결과라 문맥을 잘 반영하지 못하고, 기본형이나 읽기도 나오지 않습니다.
   일본어는 kuromoji.js나 Sudachi로 기본형(食べました → 食べる)과 후리가나를 붙일 수 있습니다.
   Prompt API(Gemini Nano)로 문맥에 맞는 뜻을 보강하는 방법도 있지만, 지원 언어와 하드웨어 조건부터 확인해야 합니다.
3. 번역은 인스턴스마다 순서대로 실행됩니다. 긴 페이지를 번역하는 동안에는 뜻 조회가 늦게 뜰 수 있습니다.
4. 단어장 복습(SRS) 기능은 없습니다. 지금은 CSV로 내보내서 Anki로 복습합니다.
5. 최상위 프레임만 지원하고 iframe은 지원하지 않습니다. 입력창의 placeholder나 alt 같은 속성도 번역하지 않습니다.

## 테스트

Playwright로 실제 Chromium에 익스텐션을 올려서 돌립니다. Translator API만 mock으로 바꿉니다.
시나리오는 20개이고 활성화 제약, 번역과 복원, 지연·동적 번역, 호버·선택 카드, 단어장, 읽기 모드, 팝업을 확인합니다.

```bash
npm i
npx playwright install chromium
npm test
```
