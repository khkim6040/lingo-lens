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
- 번역 단축키: 기본값은 `Alt(⌥)+Shift+T`입니다. 입력칸을 누르고 원하는 키 조합을 누르면 바뀝니다(Ctrl·Alt·⌘ 중 하나 포함)
- 단어장: 저장한 단어 확인·삭제, CSV 내보내기(Anki 가져오기용)

<img width="396" height="561" alt="image" src="https://github.com/user-attachments/assets/962e4a4d-82ab-4664-841d-0a32c2a46f30" />



## 설치

1. `chrome://extensions`에서 우측 상단의 개발자 모드를 켭니다.
2. "압축해제된 확장 프로그램 로드"를 누르고 이 폴더(`manifest.json`이 있는 위치)를 선택합니다.
3. 데스크톱 Chrome 138 이상이 필요합니다. Translator API는 보안 컨텍스트에서만 열려 있어서 HTTPS 페이지에서만 동작합니다.

## 사용법

| 동작 | 방법 |
| --- | --- |
| 번역 켜기/끄기 | 페이지 우측 하단 `訳` 버튼, 단축키(기본 `Alt(⌥)+Shift+T`, 설정에서 변경), 툴바 팝업 버튼 |
| 자동 번역 | 팝업 설정의 "페이지를 열면 자동 번역". 켜면 `訳` 버튼은 숨겨지고, 처음 쓰는 사이트에서는 페이지를 처음 클릭하거나 키를 누를 때 시작합니다 |
| 단어 뜻 | 번역된 단어에 마우스 올리기 (설정에서 Alt를 누른 채 올릴 때만 뜨도록 바꿀 수 있음) |
| 구절 뜻 | 80자 이하로 드래그해서 선택 |
| 문장 속 다른 단어 | 카드의 "문장"에서 단어에 마우스 올리기: 그 단어의 읽기와 뜻이 뜸. 누르면 발음 |
| 한자 한 글자 | 카드 맨 위 단어의 한자에 마우스 올리기: 그 글자의 뜻(훈음)과 읽는 법. 紅葉이면 紅 → こう·붉을 홍, 葉 → よう·잎 엽. 누르면 발음 |
| 원문에서의 자리 | 호버한 단어에 해당하는 부분을 카드의 "원문"에 블록으로 표시. 짝이 확실하지 않으면 표시하지 않음 |
| 한자 읽기 | 학습 언어가 일본어·중국어면 카드의 단어 오른쪽에 히라가나·병음 표시 (단어장·CSV에도 저장) |
| 발음 | 카드의 🔊 (Web Speech API) |
| 단어장 | 카드의 ☆로 저장, 팝업에서 확인·삭제·CSV 내보내기(Anki 가져오기용) |

- 이미 학습 언어로 쓰인 페이지(예: 일본어 뉴스)에서 켜면 번역은 하지 않고 뜻 보기만 켭니다. 이걸 읽기 모드라고 부릅니다.
- 처음 쓰는 사이트에서는 페이지 안의 `訳` 버튼이나 단축키로 켜야 합니다. Chrome이 사이트별 첫 번역에 페이지 안의 클릭이나 키 입력을 요구해서, 팝업 버튼으로는 첫 실행이 되지 않습니다.
  첫 실행 때는 언어팩을 내려받는 동안 버튼에 진행률(%)이 표시됩니다.
- 원문이 여러 문장이면 카드에는 해당하는 문장만 보입니다. "원문"을 누르면 전체가 펼쳐집니다.
- 한자의 뜻은 모국어가 한국어면 훈음(붉을 홍)으로, 아니면 Chrome 번역 결과로 보입니다. 음이 여럿이면 두 개까지 나옵니다(金 → 쇠 금, 성 김). 今日(きょう)처럼 글자로 나눌 수 없는 읽기는 나누지 않고 음독·훈독만 보여 줍니다.
- 4時, 3日처럼 숫자가 붙은 일본어는 한 단어로 묶어 よじ, みっか로 읽습니다.
- 金(かね·きん), 角(かど·つの)처럼 글자는 같고 읽기가 갈리는 말은 이웃한 말을 보고 고릅니다. 가릴 단서가 없으면 흔한 읽기가 나옵니다.
- Chrome 번역 API는 어느 단어가 원문의 어디서 왔는지 알려 주지 않습니다. 그래서 단어의 뜻과 원문 어절의 번역을 맞춰 보고 추정합니다. 어순이 같은 한국어↔일본어에서는 이웃 단어의 짝도 단서로 씁니다.

## 구조

```text
manifest.json
_locales/                    UI 문구 (ko, en)
src/
  shared/settings.js         설정(storage.sync)·단어장(storage.local), content script와 popup 공용
  shared/ja-numbers.js       숫자가 붙은 일본어 단어(一人, 4時, 10分)를 한 단어로 묶고 바뀐 소리로 읽기
  shared/ja-homographs.js    읽기가 갈리는 일본어 단어(金, 角, 後, 開く)를 이웃한 말로 고르기 (background 전용)
  content/engine.js          Translator/LanguageDetector 래퍼 (forward: 원문→학습어, backward: 학습어→모국어)
  content/aligner.js         번역문의 단어 ↔ 원문 어절 짝 찾기
  content/page-translator.js 텍스트 노드 단위 번역, 지연 번역(IntersectionObserver), SPA 대응(MutationObserver), 원문 복원
  content/lookup.js          마우스 좌표 → 단어 히트테스트 → 뜻 카드, 드래그 선택, 저장·발음
  content/ui.js              Shadow DOM UI (FAB·토스트·단어 카드)
  content/main.js            상태 머신(idle/starting/active), 단축키, 팝업 메시지 처리
  content/content.css        ::highlight() 스타일
  popup/                     설정·단어장
  background.js              탭별 ON 배지, 한자 읽기(히라가나·병음) 변환, 일본어 문장을 단어로 나누기
  vendor/                    kuromoji(일본어 형태소 분석기+사전), pinyin-pro(병음). 원본 그대로 복사.
                             kanji(한자 음훈·훈음)는 scripts/build-kanji.cjs로 만든 파생 자료
scripts/                     개발용 스크립트 (익스텐션에는 들어가지 않음)
test/                        Playwright E2E (Translator API만 mock, 실제 Chromium에 익스텐션 로드), 원문 짝 찾기 단위 테스트
```

## 한자 자료 출처

한자의 음독·훈독은 [EDRDG](https://www.edrdg.org/)의 KANJIDIC을 [라이선스](https://www.edrdg.org/edrdg/license.html)(CC BY-SA 4.0)에 따라 사용했고, 한국어 훈음은 [libhangul](https://github.com/libhangul/libhangul)의 `hanja.txt`(BSD)에서 가져왔습니다. 자세한 내용은 `src/vendor/kanji/NOTICE.md`에 있습니다.
