// 원문 짝 찾기(aligner.js)와 일본어 단어·한자 나누기(background.js)를 브라우저 없이 확인한다. 실행: node test/aligner.cjs
// 번역기는 align-cases.cjs의 값으로 흉내낸다. 실제 번역에서 얼마나 맞는지는 Chrome에서 직접 봐야 한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CASES = require('./align-cases.cjs');

const SRC = path.join(__dirname, '..', 'src');
const read = (file) => fs.readFileSync(path.join(SRC, file), 'utf8');

/** service worker 흉내: 확장 파일을 읽는 fetch와 importScripts만 있으면 background.js가 그대로 돈다 */
function loadBackground() {
  const listeners = [];
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, setInterval, clearInterval, Response, DecompressionStream, TextDecoder, URL,
    chrome: { runtime: { onMessage: { addListener: (f) => listeners.push(f) } }, action: {} },
    fetch: async (url) => new Response(fs.readFileSync(path.join(SRC, String(url)))),
  });
  ctx.self = ctx;
  ctx.importScripts = (...files) => files.forEach((f) => vm.runInContext(read(f), ctx, { filename: f }));
  ctx.importScripts('background.js');
  return (msg) => new Promise((resolve) => listeners.some((f) => f(msg, {}, resolve) === true) || resolve());
}

function loadLL() {
  const ctx = vm.createContext({
    Intl,
    navigator: { platform: '' },
    chrome: { i18n: { getUILanguage: () => 'ko', getMessage: (k) => k } },
  });
  for (const f of ['shared/settings.js', 'content/aligner.js']) vm.runInContext(read(f), ctx, { filename: f });
  return ctx.LL;
}

const send = loadBackground();
const LL = loadLL();
const results = [];
const check = async (name, fn) => {
  try {
    const note = await fn();
    results.push(`PASS ${name}${note ? ` (${note})` : ''}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message}`);
  }
};

/** 사전으로 답하는 가짜 엔진. 사전에 없으면 원문과 겹치지 않는 '?' */
const fakeEngine = ({ source, target, native, pieces = {}, meanings = {} }) => ({
  source, target, native, calls: [],
  async translate(text) {
    this.calls.push(text);
    return pieces[text] ?? '?';
  },
  lookup: async (text) => meanings[text] ?? '?',
});

/** 단어 word의 짝을 원문 글자로. 떨어진 블록은 '|'로 잇는다 */
async function pairText(pair, word) {
  const at = pair.sentence.indexOf(word);
  const index = pair.units.findIndex((u) => u.start === at);
  return LL.mergeRanges(await pair.find(index)).map((r) => pair.original.slice(r.start, r.end)).join('|');
}

/** 띄어쓰기로 나눈 단어 (일본어 이외) */
const splitWords = (text, lang) =>
  [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)]
    .filter((s) => s.isWordLike)
    .map((s) => ({ start: s.index, end: s.index + s.segment.length }));

(async () => {
  for (const [name, native] of [['모국어 == 원문 언어', 'ko'], ['모국어 != 원문 언어(뜻을 못 씀)', 'en']]) {
    await check(`한국어 → 일본어 짝: ${name}`, async () => {
      const wrong = [];
      let found = 0;
      let total = 0;
      for (const { ko, ja, pieces, words } of CASES) {
        const units = await send({ type: 'LL_UNITS', text: ja });
        const eojeols = ko.match(/\S+/g).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%]+$/gu, ''));
        const engine = fakeEngine({
          source: 'ko', target: 'ja', native,
          pieces: Object.fromEntries(eojeols.map((w, i) => [w, pieces[i]])),
          meanings: Object.fromEntries(Object.entries(words).map(([w, [meaning]]) => [w.replace(/#\d$/, ''), meaning])),
        });
        const pair = new LL.SentencePair({ engine, sentence: ja, units, original: ko });
        const seen = {};
        for (const [i, u] of units.entries()) {
          if (u.kind === 'particle') continue;
          const word = ja.slice(u.start, u.end);
          seen[word] = (seen[word] ?? -1) + 1;
          const answers = (words[`${word}#${seen[word]}`] ?? words[word])[1].split('/');
          const got = (await pair.resolve(i)).join(',');
          total++;
          if (answers.includes(got || '-')) found++;
          else if (got) wrong.push(`${ja} ${word} → ${got} (정답 ${answers.join(' 또는 ')})`);
        }
      }
      assert.ok(wrong.length <= total * 0.01, wrong.join('\n     '));
      assert.ok(found >= total * 0.85, `찾은 비율이 낮음: ${found}/${total}`);
      return `맞음 ${found}, 틀림 ${wrong.length}, 표시 안 함 ${total - found - wrong.length} / ${total}`;
    });
  }

  await check('조사는 앞말의 짝을, 떨어진 두 어절은 블록 두 개로', async () => {
    const ja = '今日は雨が降り始めた。';
    const engine = fakeEngine({
      source: 'ko', target: 'ja', native: 'ko',
      meanings: { 今日: '오늘', 雨: '비', 降り始めた: '내리기 시작했다' },
    });
    const units = await send({ type: 'LL_UNITS', text: ja });
    const pair = new LL.SentencePair({ engine, sentence: ja, units, original: '오늘은 내리기를 비가 시작했다.' });
    assert.equal(await pairText(pair, 'は'), '오늘은');
    assert.equal(await pairText(pair, '降り始めた'), '내리기를|시작했다');
  });

  await check('뜻으로 찾으면 어절을 번역하지 않고, 닫은 뒤에는 번역을 멈춤', async () => {
    const ja = '公園で待つ。';
    const units = await send({ type: 'LL_UNITS', text: ja });
    const engine = fakeEngine({ source: 'ko', target: 'ja', native: 'ko', meanings: { 公園: '공원' } });
    const pair = new LL.SentencePair({ engine, sentence: ja, units, original: '역 앞 작은 공원에서 기다린다.' });
    assert.equal(await pairText(pair, '公園'), '공원에서');
    assert.equal(engine.calls.length, 0);
    const pending = pairText(pair, '待つ');
    pair.close();
    await pending;
    assert.ok(engine.calls.length <= 1, `번역 ${engine.calls.length}번`);
  });

  await check('다른 언어쌍: 영어 → 일본어, 한국어 → 영어, 일본어 → 한국어, 한국어 → 중국어', async () => {
    const make = (o) => new LL.SentencePair({ ...o, units: o.units ?? splitWords(o.sentence, o.engine.target) });

    const enJa = make({
      engine: fakeEngine({
        source: 'en', target: 'ja', native: 'ko',
        pieces: { Cats: '猫', watch: '見る', birds: '鳥', from: 'から', the: 'その', window: '窓' },
      }),
      units: await send({ type: 'LL_UNITS', text: '猫は窓から鳥を見る。' }),
      sentence: '猫は窓から鳥を見る。',
      original: 'Cats watch birds from the window.',
    });
    assert.equal(await pairText(enJa, '窓'), 'window');
    assert.equal(await pairText(enJa, '見る'), 'watch');
    assert.equal(await pairText(enJa, 'は'), ''); // 영어에는 조사에 해당하는 말이 없다

    const koEn = make({
      engine: fakeEngine({
        source: 'ko', target: 'en', native: 'ko',
        pieces: { 나는: 'I', 친구를: 'a friend', 공원에서: 'in the park', 만났다: 'met' },
        meanings: { met: '만났다', friend: '친구', the: '그' },
      }),
      sentence: 'I met the friend in the park.',
      original: '나는 공원에서 친구를 만났다.',
    });
    assert.equal(await pairText(koEn, 'met'), '만났다');
    assert.equal(await pairText(koEn, 'friend'), '친구를');
    assert.equal(await pairText(koEn, 'park'), '공원에서');

    const jaKo = make({
      engine: fakeEngine({ source: 'ja', target: 'ko', native: 'en', pieces: { 猫が: '고양이가', 窓の: '창문의', 外を: '밖을' } }),
      sentence: '고양이가 창밖을 본다.',
      original: '猫が窓の外を見る。',
    });
    assert.equal(await pairText(jaKo, '고양이가'), '猫が');

    const koZh = make({
      engine: fakeEngine({ source: 'ko', target: 'zh', native: 'ko', pieces: { 도서관에서: '在图书馆' }, meanings: { 学习: '공부' } }),
      sentence: '我在图书馆学习。',
      original: '나는 도서관에서 공부한다.',
    });
    assert.equal(await pairText(koZh, '图书馆'), '도서관에서');
    assert.equal(await pairText(koZh, '学习'), '공부한다');
  });

  await check('문장 짝: 같은 수면 순번, 다르면 비슷한 자리', () => {
    const pairOf = (original, translated, needle) => {
      const { start, end } = LL.pairSentence({
        original, source: 'ko', translated, target: 'ja', at: translated.indexOf(needle),
      });
      return original.slice(start, end);
    };
    const ko = '비가 그쳤다. 우리는 다시 걸었다. 길은 아직 젖어 있었다.';
    assert.equal(pairOf(ko, '雨が止んだ。私たちは再び歩いた。道はまだ濡れていた。', '歩いた'), '우리는 다시 걸었다.');
    // 번역이 앞의 두 문장을 하나로 합친 경우
    assert.equal(pairOf(ko, '雨が止み、私たちは再び歩いた。道はまだ濡れていた。', '濡れて'), '길은 아직 젖어 있었다.');
    assert.equal(pairOf('오늘의 날씨', '今日の天気', '天気'), '오늘의 날씨');
  });

  await check('한자별 읽기: 연탁·촉음·오쿠리가나는 맞추고, 나눌 수 없는 읽기는 비움', async () => {
    const split = async (word) => (await send({ type: 'LL_UNITS', text: word })).flatMap((u) => [...u.chars]).join('|');
    const expected = {
      紅葉: 'こう|よう', 友達: 'とも|だち', 学校: 'がっ|こう', 散歩: 'さん|ぽ', 切手: 'きっ|て', 受付: 'うけ|つけ',
      人々: 'ひと|びと', 日本語: 'に|ほん|ご', 引き下げる: 'ひ|き|さ|げ|る', 歩いて: 'ある|い|',
      今日: '|', 大人: '|', 眼鏡: '|', 今年: '|',
    };
    for (const [word, parts] of Object.entries(expected)) assert.equal(await split(word), parts, word);
  });

  await check('한자 풀이: 음독·훈독·훈음, 신자체도 훈음이 나옴', async () => {
    const ask = (word, at, lang = 'ja') => send({ type: 'LL_KANJI', word, at, lang });
    assert.deepEqual({ ...(await ask('紅葉', 0)) }, { on: 'コウ ク', kun: 'べに くれない あか.い', hunum: '붉을 홍' });
    assert.equal((await ask('図書館', 0)).hunum, '그림 도'); // 圖
    assert.equal((await ask('飲む', 0)).hunum, '마실 음'); // 飮
    const hunumOf = async (chars) => Object.fromEntries(await Promise.all([...chars].map(async (c) => [c, (await ask(c, 0)).hunum])));
    assert.deepEqual(await hunumOf('葉金車楽不強'), {
      葉: '잎 엽', // 드문 음(섭)은 뺀다
      金: '쇠 금, 성 김',
      車: '수레 차·거',
      楽: '풍류 악, 즐거울 락',
      不: '아닐 불·부',
      強: '강할 강',
    });
    // 신자체와 모양이 같은 다른 옛 글자의 뜻이 나오지 않는다
    assert.deepEqual(await hunumOf('芸担糸証'), { 芸: '재주 예', 担: '멜 담', 糸: '실 사', 証: '증거 증' });
    assert.equal((await ask('込む', 0)).hunum, ''); // 일본에서 만든 글자. 화면에서는 번역으로 채운다
    assert.equal((await ask('银行', 1, 'zh')).reading, 'háng');
  });

  console.log(results.join('\n'));
  console.log(`\n${results.filter((r) => r.startsWith('PASS')).length}/${results.length} passed`);
  process.exitCode = results.every((r) => r.startsWith('PASS')) ? 0 : 1;
})();
