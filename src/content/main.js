/*
 * 진입점: 상태 관리, FAB·단축키·팝업 메시지 연결.
 *
 * 사용자 활성화(user activation) 메모
 * Translator.create()는 모델이 'downloadable'일 때 사용자 활성화가 필요하고,
 * Chrome은 사이트가 해당 언어쌍으로 한 번 create()하기 전까지는 항상 'downloadable'로 보고한다(프라이버시 보호).
 * → 팝업 버튼 클릭은 '페이지'의 활성화가 아니므로, 처음 쓰는 사이트에서는 페이지 안의 FAB 클릭이나
 *   단축키(keydown)로 시작해야 한다. 한 번 만든 뒤에는 팝업에서 켜도 동작한다.
 */
(() => {
  const LL = globalThis.LL;
  if (!LL || LL.booted || window.top !== window) return;
  LL.booted = true;

  const state = {
    settings: { ...LL.DEFAULTS },
    status: 'idle', // idle | starting | active
    engine: null,
    page: null,
    lookup: null,
    source: null,
    detected: null,
  };

  const ui = new LL.UI();
  ui.onFabClick = () => toggle();

  const payload = (extra) => ({
    status: state.status,
    source: state.source,
    target: state.settings.targetLang,
    ...extra,
  });

  function setStatus(status) {
    state.status = status;
    ui.setFabState(status);
    // 익스텐션이 새로고침·업데이트되면 열려 있던 탭의 옛 content script에서는 chrome.runtime이 사라진다
    chrome.runtime?.sendMessage({ type: 'LL_STATUS', status }).catch(() => {});
  }

  /** quiet: 자동 번역용. 토스트 없이 시도하고, 사용자 활성화가 필요하면 다음 클릭/키 입력 때 다시 시작한다. */
  async function start({ quiet = false } = {}) {
    if (state.status !== 'idle') return payload();
    gestureWait?.abort();
    const say = quiet ? () => {} : (...args) => ui.toast(...args);
    if (!window.isSecureContext) {
      say(LL.t('httpsOnlyDetail'));
      return payload({ error: LL.t('httpsOnly') });
    }
    if (!LL.Engine.supported()) {
      const msg = LL.t('apiUnsupported');
      say(msg);
      return payload({ error: msg });
    }

    setStatus('starting');
    const { targetLang: target, nativeLang: native, sourceLang } = state.settings;
    const engine = new LL.Engine();
    try {
      const source =
        sourceLang !== 'auto' ? sourceLang : (state.detected ??= await LL.detectPageLanguage());
      if (!source) throw new Error(LL.t('detectFailed'));

      await engine.init({
        source,
        target,
        native,
        onProgress: (_kind, p) => ui.setFabLabel(`${Math.round(p * 100)}%`),
      });

      const reading = LL.sameLang(source, target);
      const page = reading
        ? null
        : new LL.PageTranslator(engine, {
            onProgress: (done, total) => ui.setFabLabel(done < total ? `${done}/${total}` : ''),
          });

      Object.assign(state, { engine, page, source });
      state.lookup = new LL.WordLookup({
        engine,
        ui,
        settings: state.settings,
        isTarget: reading ? LL.isReadableText : (n) => page.isTranslated(n),
        getOriginal: reading ? () => null : (n) => page.getOriginal(n),
      });

      setStatus('active');
      page?.start();
      state.lookup.enable();
      say(
        reading
          ? LL.t('readingMode', LL.langLabel(target))
          : LL.t('translating', LL.langLabel(source), LL.langLabel(target)),
      );
      return payload();
    } catch (e) {
      engine.destroy();
      setStatus('idle');
      const needGesture = e instanceof LL.NeedUserGesture;
      if (!needGesture) console.error('[Lingo Lens]', e);
      if (quiet && needGesture) startOnNextGesture();
      const msg = needGesture ? LL.t('needGesture', LL.hotkeyLabel(state.settings.hotkey)) : e.message || String(e);
      say(msg, { pulse: needGesture, duration: needGesture ? 7000 : 4500 });
      return payload({ error: msg, needGesture });
    }
  }

  // 사이트별 첫 실행은 활성화가 필요하므로(파일 머리 주석), 자동 번역은 페이지에서 처음 클릭/키 입력할 때 이어서 시작한다.
  let gestureWait = null;
  function startOnNextGesture() {
    gestureWait = new AbortController();
    const go = () => start({ quiet: true });
    for (const type of ['pointerdown', 'keydown']) {
      addEventListener(type, go, { capture: true, once: true, signal: gestureWait.signal });
    }
  }

  function stop() {
    state.lookup?.disable();
    state.page?.restore();
    state.engine?.destroy();
    Object.assign(state, { lookup: null, page: null, engine: null, source: null });
    setStatus('idle');
    return payload();
  }

  function toggle() {
    if (state.status === 'starting') return payload();
    return state.status === 'active' ? stop() : start();
  }

  // 단축키: 페이지 안의 keydown은 사용자 활성화로 인정된다 (chrome.commands는 활성화가 안 생김)
  addEventListener(
    'keydown',
    (e) => {
      if (LL.hotkeyFromEvent(e) === state.settings.hotkey) {
        e.preventDefault();
        e.stopPropagation();
        toggle();
      }
    },
    true,
  );

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'LL_TOGGLE') {
      Promise.resolve(toggle()).then(sendResponse);
      return true;
    }
    if (msg?.type === 'LL_GET_STATUS') sendResponse(payload());
    return false;
  });

  const applyUiSettings = (s) => {
    ui.setFabVisible(s.showFab && !s.autoTranslate);
    ui.setHotkeyLabel(LL.hotkeyLabel(s.hotkey));
  };

  LL.loadSettings().then((s) => {
    state.settings = s;
    applyUiSettings(s);
    if (s.autoTranslate) start({ quiet: true });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    const next = { ...state.settings };
    for (const [key, { newValue }] of Object.entries(changes)) next[key] = newValue ?? LL.DEFAULTS[key];
    state.settings = next;
    applyUiSettings(next);

    const langChanged = ['targetLang', 'nativeLang', 'sourceLang'].some((k) => k in changes);
    if (langChanged && state.status === 'active') {
      stop();
      ui.toast(LL.t('langChangedOff'));
    } else {
      state.lookup?.updateSettings(next);
    }
  });
})();
