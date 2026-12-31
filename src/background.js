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
importScripts('vendor/kuromoji/kuromoji.js', 'vendor/pinyin-pro/index.js', 'shared/ja-numbers.js', 'shared/ja-homographs.js');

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

/** 단어의 읽기. 일본어는 단어가 든 문장(text)과 그 안의 자리(at)를 주면 카드 안 문장과 같은 읽기가 나온다 */
async function reading(word, lang, { text = '', at = 0 } = {}) {
  if (lang !== 'ja') return pinyinPro.pinyin(word, { nonZh: 'consecutive' });
  const end = at + word.length;
  const inside = text && (await units(text)).filter((u) => u.start < end && u.end > at);
  const fits = inside.length && inside[0].start === at && inside.at(-1).end === end;
  if (fits && inside.every((u, i) => !i || u.start === inside[i - 1].end)) return inside.map((u) => u.reading).join('');
  // 페이지에서는 数日後의 後만 잡힌다. 따로 읽으면 あと가 되므로 큰 단어 안에서 나는 소리를 쓴다
  const [whole] = inside;
  if (inside?.length === 1 && whole.start <= at && end <= whole.end) {
    const sounds = [...text.slice(whole.start, whole.end)].map((ch, i) => whole.chars[i] || (/\p{sc=Han}/u.test(ch) ? null : toHiragana(ch)));
    const from = [...text.slice(whole.start, at)].length;
    const part = sounds.slice(from, from + [...word].length);
    if (!part.includes(null)) return part.join('');
  }
  return tokensOf(await loadTokenizer(), word).map((t) => t.read).join('');
}

// ── 사전의 읽기 고치기 ─────────────────────────────────────────────────
// 日本은 사전에 にっぽん으로 있다. 둘 다 맞지만 日本語·日本酒처럼 흔한 쪽으로 맞춘다. 何時는 いつ, 何分은 なにぶん,
// 木の下는 성씨 このした, この間은 このかん으로 있다. 金·後처럼 이웃한 말에 따라 갈리는 읽기는 shared/ja-homographs.js
const READINGS = {
  日本: 'にほん', 日本人: 'にほんじん', 東日本: 'ひがしにほん', 何時: 'なんじ', 何分: 'なんぷん', 木の下: 'きのした', この間: 'このあいだ',
};
// 한자로 쓴 十分은 じゅうぶん(충분히)이 흔하다. 앞뒤에 시간이라는 단서가 있을 때만 じゅっぷん으로 읽는다: 九時十分, 十分後, 十分かかる
const isTenMinutes = (prev, next) =>
  /^(時|約|およそ|あと|わずか|たった|徒歩)$/.test(prev) || /^(前|後|間|以内|ほど|くらい|ぐらい|ごろ|頃|おき|置き|足らず|かか|掛か)/.test(next);
const WHAT_NAMES = /^(曜日|学期|学年)$/; // 何曜日는 なにようび가 아니라 なんようび

/**
 * 형태소에 고친 읽기(read)를 붙인다. 사전은 一/イチ + 人/ニン처럼 숫자와 단위를 나눠 읽으므로,
 * 숫자는 한 형태소로 합치고 단위와 함께 다시 읽는다(shared/ja-numbers.js). 숫자를 못 읽으면 사전 그대로 둔다.
 */
function tokensOf(tokenizer, text) {
  const isNumber = (t) => t?.pos_detail_1 === '数' && !/[,，]/.test(t.surface_form);
  const isComma = (t, next) => /^[,，]$/.test(t?.surface_form) && /^[0-9０-９]{3}$/.test(next?.surface_form); // 1,000
  const tokens = tokenizer.tokenize(text);
  const hiragana = (t) => toHiragana(t.reading ?? t.surface_form);
  // 回戦처럼 단위로 실린 말만 回 + 戦으로 나눠 읽게 한다. 個人·階層은 個·階로 시작해도 단위가 아니다
  const counterReading = (t) => (t.pos_detail_2 === '助数詞' ? hiragana(t) : '');
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1]?.surface_form ?? '';
    const prev = out.at(-1)?.surface_form ?? '';
    const read = READINGS[t.surface_form] ?? LL.jaHomographs.read(tokens, i, hiragana(t)) ?? hiragana(t);
    // 사전은 何月·何号의 何을 なに로 읽는다. 뒤가 단위면 숫자처럼 なん으로
    const counted = t.surface_form === '何' && tokens[i + 1] && LL.jaNumbers.read('何', next, { dictionaryReading: counterReading(tokens[i + 1]) });
    if ((!isNumber(t) && !counted) || (/^[.．]$/.test(prev) && isNumber(out.at(-2)))) { // 3.5倍의 5는 숫자의 시작이 아니다
      const allDay = t.surface_form === '中' && /^[日晩]$/.test(prev) && /^[一1１]$/.test(out.at(-2)?.surface_form);
      const fixed =
        (allDay && 'じゅう') ||
        (t.surface_form === '十分' && isTenMinutes(prev, next) && 'じゅっぷん') ||
        (t.surface_form === '何' && WHAT_NAMES.test(next) && 'なん');
      // 何分にも, 何分よろしく는 사전대로 なにぶん
      const phrase = t.surface_form === '何分' && (/^(よろしく|宜しく|ご|御)/.test(next) || (next === 'に' && tokens[i + 2]?.surface_form === 'も'));
      out.push({ ...t, read: fixed || (phrase ? hiragana(t) : read) });
      continue;
    }
    let end = i + 1;
    while (isNumber(tokens[end]) || (isComma(tokens[end], tokens[end + 1]) && ++end)) end++;
    const number = tokens.slice(i, end).map((n) => n.surface_form).join('');
    const counter = tokens[end];
    const context = { afterMonth: /[^かカヶヵ]月$|^月$/.test(prev), inRange: isNumber(out.at(-2)) && /^[、・〜～~-]$/.test(prev) };
    // 사전은 分の를 늘 ぶんの로 읽는다. 뒤가 숫자면 분수(三分の一 さんぶんのいち), 아니면 分 + の(30分の遅れ さんじゅっぷんの)
    const partOf = /^分[のノ]$/.test(counter?.surface_form);
    const minutesOf = partOf && !isNumber(tokens[end + 1]);
    const fraction = partOf && !minutesOf && LL.jaNumbers.read(number);
    const isNumerator = out.at(-1)?.fraction;
    const enough = number === '十' && counter?.surface_form === '分' && prev !== '数' && !isTenMinutes(prev, tokens[end + 1]?.surface_form ?? '');
    const both =
      (enough && ['じゅう', 'ぶん']) ||
      (fraction && [fraction[0], 'ぶんの']) ||
      (counter && LL.jaNumbers.read(number, minutesOf ? '分' : counter.surface_form, { ...context, dictionaryReading: counterReading(counter) }));
    const alone = !both && (isNumerator || !/[0-9０-９]/.test(number)) && LL.jaNumbers.read(number);
    if (both) {
      if (counter.surface_form === '階' && tokens[end + 1]?.surface_form === '級') both[1] = 'かい'; // 3階級은 さんかいきゅう
      const unit = { ...counter, pos_detail_1: '接尾', read: both[1], fraction: !!fraction };
      out.push({ ...t, pos: '名詞', pos_detail_1: '数', surface_form: number, read: both[0] }, minutesOf ? { ...unit, surface_form: '分' } : unit);
      if (minutesOf) out.push({ ...counter, surface_form: counter.surface_form[1], pos: '助詞', pos_detail_1: '連体化', read: 'の' });
      i = end;
    } else if (alone) {
      out.push({ ...t, surface_form: number, read: alone[0] });
      i = end - 1;
    } else if (number.includes('数')) {
      out.push({ ...t, read }); // 十|数人
    } else {
      for (; i < end; i++) out.push({ ...tokens[i], read: hiragana(tokens[i]) });
      i--;
    }
  }
  return out;
}

// ── 일본어 문장 → 뜻을 볼 단위 (카드 안 문장용) ───────────────────────────
// Intl.Segmenter는 '歩|い|て'처럼 어미를 떼어 내서 뜻도 읽기도 틀어진다. 여기서는 문장째 형태소 분석을 하므로
// 활용형이 붙어 있고(歩いて) 읽기도 문맥을 따른다(歩いて → あるいて).
const isPredicate = (t) => t.pos === '動詞' || t.pos === '形容詞' || t.pos === '助動詞';

/** 앞 단위에 붙여서 한 단어로 볼 형태소인지. last: 앞 단위의 마지막 형태소 */
function joinsPrevious(t, last) {
  if (last.pos === '接頭詞') return true; // ご+確認
  if (last.fraction) return true; // 三分の+一
  if (last.pos_detail_1 === '数' && (t.pos_detail_1 === '数' || t.pos_detail_1 === '接尾')) return true; // 2026+年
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
  const [tokenizer, table] = await Promise.all([loadTokenizer(), loadKanji()]);
  const out = [];
  let last = null;
  let at = 0;
  for (const t of tokensOf(tokenizer, text)) {
    const start = at;
    at += t.surface_form.length;
    if (t.pos === '記号' || !/[\p{L}\p{N}]/u.test(t.surface_form)) {
      last = null;
      continue;
    }
    const { read } = t;
    // 글자별 읽기. 나눌 수 없으면 비워 둔다
    const parts =
      /^\p{sc=Han}$/u.test(t.surface_form) ? [read] // 金さん의 金(きむ)처럼 음훈표에 없는 소리여도 한 글자면 나눌 것이 없다
      : /\p{sc=Han}/u.test(t.surface_form) ? splitReading(t.surface_form, read, table)
      : null;
    const chars = parts ?? [...t.surface_form].map(() => '');
    if (last && joinsPrevious(t, last)) {
      const u = out.at(-1);
      u.end = at;
      u.reading += read;
      u.chars.push(...chars);
      if (last.pos === '接頭詞') u.kind = kindOf(t);
    } else {
      out.push({ start, end: at, reading: read, chars, kind: kindOf(t, last) });
    }
    last = t;
  }
  return out;
}

// ── 한자 한 글자의 음·훈·새김 ──────────────────────────────────────────
// 데이터: src/vendor/kanji (scripts/build-kanji.cjs로 만든다). { 한자: [음독, 훈독, 한국어 훈음] }
let kanjiTable; // Promise<object>. 첫 요청 때 읽는다
const loadKanji = () =>
  (kanjiTable ??= fetch('vendor/kanji/kanji.json')
    .then((r) => r.json())
    .catch((e) => {
      kanjiTable = undefined; // 다음 요청에서 재시도
      throw e;
    }));

const VOICED = 'かがきぎくぐけげこごさざしじすずせぜそぞただちぢつづてでとどはばひびふぶへべほぼ'; // 청음 다음이 탁음
const HANDAKU = { は: 'ぱ', ひ: 'ぴ', ふ: 'ぷ', へ: 'ぺ', ほ: 'ぽ' };
const RENYO = { う: 'い', く: 'き', ぐ: 'ぎ', す: 'し', つ: 'ち', ぬ: 'に', ぶ: 'び', む: 'み', る: 'り' }; // 5단 동사 연용형

/** 한자 하나가 단어 안에서 날 수 있는 소리들 → 사전 읽기에서 얼마나 달라졌는지(0이 그대로) */
function soundsOf(ch, [on, kun]) {
  const sounds = new Map(ch === '日' ? [['に', 1]] : []); // 日本. 사전에는 이름 읽기로만 있다
  const add = (sound, cost) => sounds.set(sound, Math.min(cost, sounds.get(sound) ?? 9));
  for (const r of toHiragana(on).split(' ')) add(r, 0);
  for (const r of kun.split(' ')) {
    const [stem, okuri = ''] = r.split('.');
    add(stem, 0);
    if (!okuri) continue;
    add(stem + okuri, 1); // 送り仮名를 적지 않은 단어: 受付(うけつけ)
    add(stem + okuri.slice(0, -1) + (RENYO[okuri.at(-1)] ?? ''), 1);
    if (okuri.endsWith('る')) add(stem + okuri.slice(0, -1), 1);
  }
  sounds.delete('');
  for (const [sound, cost] of [...sounds]) {
    const voiced = VOICED.indexOf(sound[0]);
    if (voiced >= 0 && voiced % 2 === 0) add(VOICED[voiced + 1] + sound.slice(1), cost + 1); // 友+達(たち → だち)
    if (HANDAKU[sound[0]]) add(HANDAKU[sound[0]] + sound.slice(1), cost + 1); // 散+歩(ほ → ぽ)
  }
  for (const [sound, cost] of [...sounds]) {
    if (sound.length > 1 && /[つくちきり]$/.test(sound)) add(`${sound.slice(0, -1)}っ`, cost + 1); // 学+校(がく → がっ)
  }
  return sounds;
}

/**
 * 단어의 읽기를 글자별로 나눈다. 紅葉(こうよう) → [こう, よう]
 * 今日(きょう)·大人(おとな)처럼 글자로 나눌 수 없는 읽기면 null.
 */
function splitReading(word, reading, table) {
  const chars = [...word];
  const memo = new Map();
  const solve = (i, at) => {
    if (i === chars.length) return at === reading.length ? { cost: 0, parts: [] } : null;
    const key = `${i}:${at}`;
    if (memo.has(key)) return memo.get(key);
    const ch = chars[i] === '々' && i ? chars[i - 1] : chars[i];
    const sounds = table[ch] ? soundsOf(ch, table[ch]) : new Map([[toHiragana(ch), 0]]);
    let best = null;
    for (const [sound, cost] of sounds) {
      if (!reading.startsWith(sound, at)) continue;
      const rest = solve(i + 1, at + sound.length);
      if (rest && (!best || rest.cost + cost < best.cost)) best = { cost: rest.cost + cost, parts: [sound, ...rest.parts] };
    }
    memo.set(key, best);
    return best;
  };
  return solve(0, 0)?.parts ?? null;
}

/** 한자 한 글자의 풀이. 중국어는 word의 at번째 글자로 물으면 단어 안에서의 병음을 함께 준다 */
async function kanji({ word, at, lang }) {
  const ch = [...word][at];
  const [on = '', kun = '', hunum = ''] = (await loadKanji())[ch] ?? [];
  if (lang === 'ja') return { on, kun, hunum };
  return { on: '', kun: '', hunum, reading: pinyinPro.pinyin(word, { type: 'array' })[at] ?? '' };
}

const HANDLERS = {
  LL_READING: { run: (msg) => reading(msg.word, msg.lang, msg), empty: '' },
  LL_UNITS: { run: (msg) => units(msg.text), empty: null },
  LL_KANJI: { run: kanji, empty: null },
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
