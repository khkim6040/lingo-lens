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
    chrome.runtime.sendMessage({ type: 'LL_STATUS', status }).catch(() => {});
  }

  async function start() {
    if (state.status !== 'idle') return payload();
    if (!window.isSecureContext) {
      ui.toast('HTTPS 페이지에서만 동작합니다 (Translator API는 보안 컨텍스트 전용).');
      return payload({ error: 'HTTPS 페이지에서만 동작합니다.' });
    }
    if (!LL.Engine.supported()) {
      const msg = 'Chrome 내장 번역(Translator API)을 쓸 수 없습니다. 데스크톱 Chrome 138 이상이 필요합니다.';
      ui.toast(msg);
      return payload({ error: msg });
    }

    setStatus('starting');
    const { targetLang: target, nativeLang: native, sourceLang } = state.settings;
    const engine = new LL.Engine();
    try {
      const source =
        sourceLang !== 'auto' ? sourceLang : (state.detected ??= await LL.detectPageLanguage());
      if (!source) throw new Error('페이지 언어를 감지하지 못했습니다. 팝업에서 원문 언어를 직접 지정해 주세요.');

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
      ui.toast(
        reading
          ? `이미 ${LL.langLabel(target)} 페이지입니다. 번역 없이 단어 뜻 보기만 켭니다.`
          : `${LL.langLabel(source)} → ${LL.langLabel(target)} 번역 중. 모르는 단어에 마우스를 올려 보세요.`,
      );
      return payload();
    } catch (e) {
      engine.destroy();
      setStatus('idle');
      const needGesture = e instanceof LL.NeedUserGesture;
      if (!needGesture) console.error('[Lingo Lens]', e);
      ui.toast(e.message || String(e), { pulse: needGesture, duration: needGesture ? 7000 : 4500 });
      return payload({ error: e.message || String(e), needGesture });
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
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyT') {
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

  LL.loadSettings().then((s) => {
    state.settings = s;
    ui.setFabVisible(s.showFab);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    const next = { ...state.settings };
    for (const [key, { newValue }] of Object.entries(changes)) next[key] = newValue ?? LL.DEFAULTS[key];
    state.settings = next;
    ui.setFabVisible(next.showFab);

    const langChanged = ['targetLang', 'nativeLang', 'sourceLang'].some((k) => k in changes);
    if (langChanged && state.status === 'active') {
      stop();
      ui.toast('언어 설정이 바뀌어 번역을 껐습니다. 다시 켜 주세요.');
    } else {
      state.lookup?.updateSettings(next);
    }
  });
})();
