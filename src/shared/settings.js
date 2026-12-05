/*
 * 설정·단어장 저장소. content script와 popup이 같이 쓴다.
 * content script는 같은 isolated world를 공유하므로 globalThis.LL 네임스페이스로 모듈을 나눈다.
 */
(() => {
  const LL = (globalThis.LL ??= {});

  /** _locales/<lang>/messages.json의 문구. 치환값은 메시지 안의 $1, $2…에 들어간다. */
  LL.t = (key, ...subs) => chrome.i18n.getMessage(key, subs);

  // Chrome Translator API 지원 언어 전체 (문서 2025-05-20 기준). 자주 쓰는 언어를 앞에, 나머지는 코드순.
  // https://developer.chrome.com/docs/ai/translator-api#supported-languages
  LL.LANGUAGES = [
    ['ko', '한국어'],
    ['ja', '日本語'],
    ['en', 'English'],
    ['zh', '中文(简体)'],
    ['zh-Hant', '中文(繁體)'],
    ['ar', 'العربية'],
    ['bg', 'Български'],
    ['bn', 'বাংলা'],
    ['cs', 'Čeština'],
    ['da', 'Dansk'],
    ['de', 'Deutsch'],
    ['el', 'Ελληνικά'],
    ['es', 'Español'],
    ['fi', 'Suomi'],
    ['fr', 'Français'],
    ['he', 'עברית'],
    ['hi', 'हिन्दी'],
    ['hr', 'Hrvatski'],
    ['hu', 'Magyar'],
    ['id', 'Bahasa Indonesia'],
    ['it', 'Italiano'],
    ['kn', 'ಕನ್ನಡ'],
    ['lt', 'Lietuvių'],
    ['mr', 'मराठी'],
    ['nl', 'Nederlands'],
    ['no', 'Norsk'],
    ['pl', 'Polski'],
    ['pt', 'Português'],
    ['ro', 'Română'],
    ['ru', 'Русский'],
    ['sk', 'Slovenčina'],
    ['sl', 'Slovenščina'],
    ['sv', 'Svenska'],
    ['ta', 'தமிழ்'],
    ['te', 'తెలుగు'],
    ['th', 'ไทย'],
    ['tr', 'Türkçe'],
    ['uk', 'Українська'],
    ['vi', 'Tiếng Việt'],
  ];

  // <html lang>·브라우저 언어에 흔한 별칭 → Translator API 코드 (노르웨이어 nb/nn, 히브리어 옛 코드 iw)
  const ALIASES = { nb: 'no', nn: 'no', iw: 'he' };

  LL.langLabel = (code) => LL.LANGUAGES.find(([c]) => c === code)?.[1] ?? code;

  /** 'ko-KR' → 'ko', 'zh-TW' → 'zh-Hant', 'nb' → 'no' 처럼 Translator API가 받는 코드로 맞춘다. */
  LL.normalizeLang = (code) => {
    if (!code || typeof code !== 'string') return null;
    const [base, ...rest] = code.trim().replaceAll('_', '-').split('-');
    const b = base.toLowerCase();
    if (!b) return null;
    if (b === 'zh') {
      const tags = rest.map((t) => t.toLowerCase());
      return tags.some((t) => ['hant', 'tw', 'hk', 'mo'].includes(t)) ? 'zh-Hant' : 'zh';
    }
    return ALIASES[b] ?? b;
  };

  LL.sameLang = (a, b) => {
    const na = LL.normalizeLang(a);
    return na !== null && na === LL.normalizeLang(b);
  };

  // ── 단축키: 'Ctrl+Alt+Shift+Meta+<KeyboardEvent.code>' 형식 문자열로 저장·비교한다 ──────
  const MODIFIERS = [['ctrlKey', 'Ctrl'], ['altKey', 'Alt'], ['shiftKey', 'Shift'], ['metaKey', 'Meta']];
  const IS_MAC = /Mac/.test(navigator.platform);

  LL.hotkeyFromEvent = (e) => [...MODIFIERS.filter(([k]) => e[k]).map(([, name]) => name), e.code].join('+');

  /** 'Alt+Shift+KeyT' → 'Alt+Shift+T', 'Meta+Digit1' → '⌘+1'(Mac) */
  LL.hotkeyLabel = (hotkey) =>
    hotkey
      .replace(/Key([A-Z])$/, '$1')
      .replace(/Digit(\d)$/, '$1')
      .replace('Meta', IS_MAC ? '⌘' : 'Meta');

  // 모국어 기본값은 브라우저 UI 언어(목록에 없으면 영어), 학습 언어는 일본어(모국어가 일본어면 영어)
  const uiLang = LL.normalizeLang(chrome.i18n.getUILanguage());
  const native = LL.LANGUAGES.some(([c]) => c === uiLang) ? uiLang : 'en';

  LL.DEFAULTS = Object.freeze({
    nativeLang: native, // 뜻을 보여줄 언어
    targetLang: native === 'ja' ? 'en' : 'ja', // 공부할 언어 (페이지를 이 언어로 번역)
    sourceLang: 'auto', // 페이지 원문 언어. auto면 LanguageDetector로 감지
    hoverMode: 'hover', // 'hover' | 'alt' (Alt 누른 채 호버)
    hoverDelay: 300, // ms
    showFab: true, // 페이지 우측 하단 버튼 표시
    autoTranslate: false, // 페이지를 열면 바로 번역. 켜면 버튼은 숨긴다
    hotkey: 'Alt+Shift+KeyT', // 번역 켜기/끄기 단축키 (LL.hotkeyFromEvent 형식)
  });

  LL.loadSettings = () => chrome.storage.sync.get({ ...LL.DEFAULTS });
  LL.saveSettings = (patch) => chrome.storage.sync.set(patch);

  // ── 단어장 (chrome.storage.local, 용량 10MB) ─────────────────────────
  const WB = 'wordbook';
  const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  LL.getWordbook = async () => (await chrome.storage.local.get({ [WB]: [] }))[WB];

  /** 같은 언어·같은 단어는 하나만 유지하고 최신 문맥으로 갱신해 맨 위로 올린다. */
  LL.addWord = async (entry) => {
    const list = await LL.getWordbook();
    const idx = list.findIndex((w) => w.word === entry.word && w.lang === entry.lang);
    const prev = idx >= 0 ? list.splice(idx, 1)[0] : null;
    list.unshift({ ...prev, ...entry, id: prev?.id ?? newId(), savedAt: Date.now() });
    await chrome.storage.local.set({ [WB]: list });
    return list.length;
  };

  LL.removeWord = async (id) => {
    const list = await LL.getWordbook();
    await chrome.storage.local.set({ [WB]: list.filter((w) => w.id !== id) });
  };

  LL.clearWordbook = () => chrome.storage.local.set({ [WB]: [] });
})();
