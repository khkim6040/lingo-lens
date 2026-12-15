# Chrome Web Store 등록 정보

이름과 요약은 `_locales/*/messages.json`의 `extDescription`에서 자동으로 들어갑니다. 아래 상세 설명은 대시보드의 "스토어 등록정보" 탭에서 언어별로 붙여 넣습니다.

- 카테고리: 교육 (Education)
- 이미지: `npm run store:shots` → `store/out/{ko,en}/`
  - 스크린샷: `1-translate.png`, `2-reading-mode.png`, `3-wordbook.png`, `4-settings.png` (1280×800)
  - 작은 프로모션 타일: `promo-440x280.png`
  - 스토어 아이콘: `icons/icon128.png`
- 개인정보처리방침 URL: https://github.com/khkim6040/lingo-lens/blob/main/PRIVACY.md (main에 푸시한 뒤 열리는지 확인)
- 지원 사이트: https://github.com/khkim6040/lingo-lens/issues

## 한국어 상세 설명

```text
웹페이지를 공부하는 언어로 바꿔 읽고, 모르는 단어는 마우스만 올려 바로 뜻을 확인하세요.

평소에 읽는 뉴스와 블로그가 그대로 외국어 교재가 됩니다. 번역된 단어 위에 마우스를 올리면 모국어 뜻과 그 단어가 쓰인 문장, 번역 전 원문이 카드로 나타납니다.

■ 주요 기능
• 페이지 번역: 페이지를 학습 언어로 번역합니다. 링크와 레이아웃은 그대로 유지됩니다.
• 단어 카드: 단어에 마우스를 올리면 뜻, 문장, 원문을 보여 줍니다. 드래그하면 구절 뜻도 볼 수 있습니다.
• 한자 읽기: 일본어는 히라가나, 중국어는 병음을 단어 옆에 보여 줍니다.
• 읽기 모드: 이미 학습 언어로 쓰인 페이지(예: 일본어 뉴스)에서는 번역 없이 뜻 보기만 켭니다.
• 자동 번역: 설정에서 켜면 페이지를 열 때 바로 번역합니다.
• 발음 듣기: 카드의 🔊 버튼으로 발음을 들을 수 있습니다.
• 단어장: ☆ 버튼으로 저장하고 CSV로 내보내 Anki에서 복습할 수 있습니다.

■ 개인정보
번역은 Chrome에 내장된 번역 기능이 기기 안에서 처리합니다. API 키도 비용도 필요 없고, 페이지 내용을 외부 서버로 보내지 않습니다.

■ 사용 방법
페이지 오른쪽 아래의 訳 버튼을 누르거나 단축키 Alt+Shift+T를 누르세요. 단축키는 설정에서 바꿀 수 있습니다. 처음 쓰는 사이트에서는 언어팩을 내려받는 동안 버튼에 진행률이 표시됩니다.
툴바 팝업에서 학습 언어와 모국어를 고를 수 있습니다.

■ 요구 사항
• 데스크톱 Chrome 138 이상 (Chrome 내장 Translator API)
• HTTPS 페이지에서 동작합니다.
• 지원 언어(39개): 한국어, 일본어, 영어, 중국어(간체·번체), 아랍어, 불가리아어, 벵골어, 체코어, 덴마크어, 독일어, 그리스어, 스페인어, 핀란드어, 프랑스어, 히브리어, 힌디어, 크로아티아어, 헝가리어, 인도네시아어, 이탈리아어, 칸나다어, 리투아니아어, 마라티어, 네덜란드어, 노르웨이어, 폴란드어, 포르투갈어, 루마니아어, 러시아어, 슬로바키아어, 슬로베니아어, 스웨덴어, 타밀어, 텔루구어, 태국어, 튀르키예어, 우크라이나어, 베트남어
```

## English detailed description

```text
Read any web page in the language you're learning, and hover over a word to see what it means.

The news and blogs you already read become your study material. Hover over a translated word and a card shows its meaning in your own language, the sentence it appears in, and the original text before translation.

■ Features
• Page translation: Translates the page into your learning language. Links and layout stay as they are.
• Word cards: Hover over a word to see its meaning, sentence, and original text. Select a phrase to look it up.
• Readings: Shows hiragana for Japanese words and pinyin for Chinese words next to the word.
• Reading mode: On pages already in your learning language (say, Japanese news), it skips translation and just turns on word lookup.
• Auto-translate: Turn it on in settings and pages are translated as soon as you open them.
• Pronunciation: Press 🔊 on a card to hear the word.
• Wordbook: Save words with ☆ and export them to CSV for review in Anki.

■ Privacy
Translation runs on your device using Chrome's built-in translator. No API key, no cost, and page content is never sent to an outside server.

■ How to use
Click the 訳 button at the bottom right of a page, or press Alt+Shift+T (you can change the shortcut in settings). On a new site, the button shows download progress while the language pack is fetched.
Pick your learning and native languages in the toolbar popup.

■ Requirements
• Desktop Chrome 138 or later (Chrome's built-in Translator API)
• Works on HTTPS pages.
• Languages (39): Korean, Japanese, English, Chinese (Simplified/Traditional), Arabic, Bulgarian, Bengali, Czech, Danish, German, Greek, Spanish, Finnish, French, Hebrew, Hindi, Croatian, Hungarian, Indonesian, Italian, Kannada, Lithuanian, Marathi, Dutch, Norwegian, Polish, Portuguese, Romanian, Russian, Slovak, Slovenian, Swedish, Tamil, Telugu, Thai, Turkish, Ukrainian, Vietnamese
```
