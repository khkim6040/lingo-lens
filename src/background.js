// 탭별로 번역이 켜져 있으면 툴바 아이콘에 ON 배지를 단다. (탭 이동 시 Chrome이 배지를 자동으로 지움)
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'LL_STATUS' || sender.tab?.id == null) return;
  const tabId = sender.tab.id;
  const on = msg.status === 'active';
  chrome.action.setBadgeText({ tabId, text: on ? 'ON' : '' });
  if (on) chrome.action.setBadgeBackgroundColor({ tabId, color: '#4f46e5' });
});

// ── 한자 읽기 (일본어 → 히라가나, 중국어 → 병음) ─────────────────────────
// content script가 아니라 여기서 돌린다: 페이지마다 라이브러리를 주입하지 않고, 사전(17MB)도 탭 수와 무관하게 한 번만 올라간다.
// MV3 service worker는 설치 이후의 지연 importScripts를 허용하지 않으므로 최상위에서 불러온다(사전 파일은 첫 요청 때 로드).
self.window ??= self; // kuromoji 번들의 timers shim이 window를 참조한다
importScripts('vendor/kuromoji/kuromoji.js', 'vendor/pinyin-pro/index.js');

let tokenizer; // Promise<Tokenizer>. worker가 유휴 종료되면 다음 요청 때 다시 로드된다
const loadTokenizer = () =>
  (tokenizer ??= new Promise((resolve, reject) =>
    kuromoji
      // 상대 경로(이 파일 기준)로 준다: kuromoji 로더가 '//'를 '/'로 합쳐 chrome-extension:// 절대 URL을 깨뜨린다
      .builder({ dicPath: 'vendor/kuromoji/dict' })
      .build((err, t) => (err ? reject(err) : resolve(t))),
  ).catch((e) => {
    tokenizer = undefined; // 다음 요청에서 재시도
    throw e;
  }));

const toHiragana = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

async function reading(word, lang) {
  if (lang === 'ja') {
    const tokens = (await loadTokenizer()).tokenize(word);
    return toHiragana(tokens.map((t) => t.reading ?? t.surface_form).join(''));
  }
  return pinyinPro.pinyin(word, { nonZh: 'consecutive' });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'LL_READING') return;
  reading(msg.word, msg.lang).then(sendResponse, (e) => {
    console.warn('[Lingo Lens] 읽기 변환 실패', e);
    sendResponse('');
  });
  return true; // 비동기 응답
});
