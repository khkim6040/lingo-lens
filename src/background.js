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

// ── 일본어 문장 → 뜻을 볼 단위 (카드 안 문장용) ───────────────────────────
// Intl.Segmenter는 '歩|い|て'처럼 어미를 떼어 내서 뜻도 읽기도 틀어진다. 여기서는 문장째 형태소 분석을 하므로
// 활용형이 붙어 있고(歩いて) 읽기도 문맥을 따른다(歩いて → あるいて).
const isPredicate = (t) => t.pos === '動詞' || t.pos === '形容詞' || t.pos === '助動詞';

/** 앞 단위에 붙여서 한 단어로 볼 형태소인지. last: 앞 단위의 마지막 형태소 */
function joinsPrevious(t, last) {
  if (last.pos === '接頭詞') return true; // ご+確認
  if (last.pos_detail_1 === '数' && (t.pos_detail_1 === '数' || t.pos_detail_1 === '接尾' || t.surface_form === '月')) return true; // 2026+年
  if (t.pos === '名詞' && t.pos_detail_1 === '接尾') return last.pos === '名詞' && t.surface_form !== '沿い'; // 子供+たち
  if (t.pos === '助動詞') return isPredicate(last) || (t.surface_form === 'な' && last.pos_detail_1 === '形容動詞語幹'); // 美しい+です, きれい+な
  if (t.pos === '助詞') return isPredicate(last) && /^(て|で|ば|ちゃ|じゃ|たり|だり)$/.test(t.surface_form); // 歩い+て, 読ん+だり
  if (t.pos === '動詞' && t.pos_detail_1 === '接尾') return isPredicate(last); // 食べ+られ
  // 비자립 용언은 연용형에 바로 이어질 때만 붙인다: かけ+直す, 遅+すぎる. 'て' 뒤(見て|います)는 한국어처럼 따로 둔다
  return isPredicate(t) && t.pos_detail_1 === '非自立' && (last.pos === '動詞' || last.pos === '形容詞');
}

/**
 * 단위의 성격. 원문에서 짝을 찾는 방법이 다르다(aligner.js).
 * particle: 조사·です처럼 앞말에 붙는 말, suru: 散歩+する의 する, aux: います·くれる·こと처럼 뜻이 옅은 말
 */
function kindOf(t, prev) {
  if (t.pos === '助詞' || t.pos === '助動詞') return 'particle';
  if (t.pos_detail_1 === '非自立') return 'aux';
  if (t.basic_form === 'する' && prev?.pos === '名詞') return 'suru';
  return 'word';
}

async function units(text) {
  const out = [];
  let last = null;
  let at = 0;
  for (const t of (await loadTokenizer()).tokenize(text)) {
    const start = at;
    at += t.surface_form.length;
    if (t.pos === '記号' || !/[\p{L}\p{N}]/u.test(t.surface_form)) {
      last = null;
      continue;
    }
    const month = t.surface_form === '月' && last?.pos_detail_1 === '数'; // 사전은 4月을 '4'+'つき'로 읽는다
    const read = month ? 'がつ' : toHiragana(t.reading ?? t.surface_form);
    if (last && joinsPrevious(t, last)) {
      const u = out.at(-1);
      u.end = at;
      u.reading += read;
      if (last.pos === '接頭詞') u.kind = kindOf(t);
    } else {
      out.push({ start, end: at, reading: read, kind: kindOf(t, last) });
    }
    last = t;
  }
  return out;
}

const HANDLERS = {
  LL_READING: { run: (msg) => reading(msg.word, msg.lang), empty: '' },
  LL_UNITS: { run: (msg) => units(msg.text), empty: null },
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handler = HANDLERS[msg?.type];
  if (!handler) return;
  handler.run(msg).then(sendResponse, (e) => {
    console.warn('[Lingo Lens] 읽기 변환 실패', e);
    sendResponse(handler.empty);
  });
  return true; // 비동기 응답
});
