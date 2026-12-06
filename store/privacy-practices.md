# 대시보드 "개인정보 보호" 탭 답변

심사자가 읽는 칸이라 영어로 적었습니다. 그대로 붙여 넣으면 됩니다.

## Single purpose

```text
Helps users learn a language while browsing: it translates the current page into the language they are learning and shows the meaning of any word in their native language when they hover over it.
```

## Permission justification

**storage**

```text
Saves the user's settings (learning/native language, hover mode, auto-translate, keyboard shortcut) in chrome.storage.sync and the user's wordbook of saved words in chrome.storage.local. Nothing is sent to a server.
```

**activeTab**

```text
When the user clicks "Translate this page" in the toolbar popup, the extension sends a toggle message to the current tab, and injects its content script into that tab if the tab was opened before the extension was installed.
```

**scripting**

```text
Used only together with activeTab: if the current tab was opened before installation and has no content script yet, the popup injects the extension's own bundled content script and CSS (chrome.scripting.executeScript / insertCSS with files from the package) so the "Translate this page" button works. No remote or dynamically built code is injected.
```

**Host permission (content script on <all_urls>)**

```text
The content script must already be present on every page because Chrome's built-in Translator API only lets a site create a translation model in response to a user gesture on the page itself (a click or key press). The extension therefore puts a small on-page button and a keyboard-shortcut listener (Alt+Shift+T by default, configurable) on the page; a click in the toolbar popup does not count as a gesture on the page. The optional auto-translate setting also needs to run when a page loads. The script reads page text only to translate it and look up words on the device with Chrome's built-in Translator API; no page content is sent anywhere.
```

## Remote code

`No, I am not using remote code.` 선택

## Data usage

익스텐션이 기기 밖으로 보내는 데이터는 없습니다. 다만 페이지 텍스트를 처리하고 단어장에 페이지 URL·제목·문장을 저장하므로, 보수적으로 아래 두 항목을 체크하는 것을 권합니다. 적게 공개했다가 반려되는 것보다 안전합니다.

- [x] Website content (페이지 텍스트, 단어장에 저장하는 문장)
- [x] Web history (단어를 저장한 페이지의 URL·제목. 기기 안에만 저장)
- 나머지 항목은 체크하지 않습니다.

아래 세 가지 인증에 모두 체크합니다.

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

Privacy policy URL: `https://github.com/khkim6040/lingo-lens/blob/main/PRIVACY.md`
