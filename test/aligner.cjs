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
  for (const f of ['shared/settings.js', 'shared/ja-numbers.js', 'content/aligner.js']) vm.runInContext(read(f), ctx, { filename: f });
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

  await check('숫자가 붙은 단어와 日本의 읽기: 카드 안 문장(LL_UNITS)과 제목(LL_READING)이 같음', async () => {
    const expected = {
      // 사람 수
      一人: 'ひとり', 二人: 'ふたり', 三人: 'さんにん', 四人: 'よにん', '1人': 'ひとり', '4人': 'よにん', '14人': 'じゅうよにん', 何人: 'なんにん',
      '10万人': 'じゅうまんにん', 数十人: 'すうじゅうにん', 四人前: 'よにんまえ',
      // 시각과 시간
      四時: 'よじ', 七時: 'しちじ', 九時: 'くじ', '4時': 'よじ', '１４時': 'じゅうよじ', '19時': 'じゅうくじ', '0時': 'れいじ', 何時: 'なんじ', '4時間': 'よじかん',
      一分: 'いっぷん', 三分: 'さんぷん', '4分': 'よんぷん', '6分': 'ろっぷん', '8分': 'はっぷん', '10分': 'じゅっぷん', '10分間': 'じゅっぷんかん', 何分: 'なんぷん',
      // 날짜
      一日: 'いちにち', 二日: 'ふつか', 三日: 'みっか', 四日: 'よっか', 五日: 'いつか', 六日: 'むいか', 七日: 'なのか', 八日: 'ようか', 九日: 'ここのか', 十日: 'とおか',
      十四日: 'じゅうよっか', 二十日: 'はつか', 二十四日: 'にじゅうよっか', '3日': 'みっか', '14日': 'じゅうよっか', '20日': 'はつか', '31日': 'さんじゅういちにち',
      '3日間': 'みっかかん', 二日目: 'ふつかめ', 一日中: 'いちにちじゅう', 数日: 'すうじつ', '4月': 'しがつ', '7月': 'しちがつ', '9月': 'くがつ',
      四年: 'よねん', '2024年': 'にせんにじゅうよねん', 二〇二四年: 'にせんにじゅうよねん', 四年生: 'よねんせい',
      // 소리가 바뀌는 단위
      一本: 'いっぽん', 三本: 'さんぼん', '6本': 'ろっぽん', 十本: 'じゅっぽん', 何本: 'なんぼん', 三匹: 'さんびき', 一杯: 'いっぱい', 三杯: 'さんばい',
      一回: 'いっかい', '10回': 'じゅっかい', 六個: 'ろっこ', 三階: 'さんがい', 八歳: 'はっさい', 二十歳: 'はたち', 十冊: 'じゅっさつ', '1ヶ月': 'いっかげつ', 二泊: 'にはく', 三泊: 'さんぱく',
      三百円: 'さんびゃくえん', '1,000円': 'せんえん', '3800円': 'さんぜんはっぴゃくえん', 一晩中: 'ひとばんじゅう', 第4回: 'だいよんかい', '21世紀': 'にじゅういっせいき',
      // 단위에 다른 말이 붙은 것
      '8歳児': 'はっさいじ', 二十歳児: 'にじゅっさいじ', 三回戦: 'さんかいせん', '6回戦': 'ろっかいせん', '101号室': 'ひゃくいちごうしつ', 三本目: 'さんぼんめ', '3階建て': 'さんがいだて', '4人分': 'よにんぶん',
      三分の一: 'さんぶんのいち', '3分の1': 'さんぶんのいち', 十分の一: 'じゅうぶんのいち', 数分の一: 'すうぶんのいち', 数十分: 'すうじゅっぷん',
      // 단위로 시작하지만 다른 말인 것
      '3階級': 'さんかいきゅう', 十個人: 'じゅう こじん', 三階層: 'さん かいそう', 二つ折り: 'ふたつおり', 三つ折り: 'みつおり', 一つまみ: 'ひとつまみ',
      // 何 + 단위
      何月: 'なんがつ', 何号: 'なんごう', 何級: 'なんきゅう', 何世紀: 'なんせいき', 何種類: 'なんしゅるい', 何通り: 'なんとおり', 何号室: 'なんごうしつ', 何回目: 'なんかいめ', 何歳: 'なんさい', 何日: 'なんにち',
      // 千
      千円: 'せんえん', 一千円: 'いっせんえん', '1000円': 'せんえん', 千万円: 'せんまんえん', 一千万円: 'いっせんまんえん', '1000万円': 'いっせんまんえん', 三千人: 'さんぜんにん', 二〇日: 'はつか',
      一種類: 'いっしゅるい', '10種類': 'じゅっしゅるい', 三通り: 'さんとおり',
      // 원래 맞던 단어
      一人暮らし: 'ひとりぐらし', 二日酔い: 'ふつかよい', 一番: 'いちばん', 八百屋: 'やおや', 四月: 'しがつ', 五枚: 'ごまい', 四台: 'よんだい', 十分: 'じゅうぶん',
      // 日本
      日本: 'にほん', 日本人: 'にほんじん', 日本語: 'にほんご', 日本酒: 'にほんしゅ', 日本銀行: 'にっぽんぎんこう',
    };
    for (const [word, want] of Object.entries(expected)) {
      const units = await send({ type: 'LL_UNITS', text: word });
      assert.equal(units.map((u) => u.reading).join(' '), want, word);
      assert.equal(await send({ type: 'LL_READING', word, lang: 'ja' }), want.replace(' ', ''), `${word} (제목)`);
    }
    return `${Object.keys(expected).length}단어`;
  });

  await check('문맥에 따라 갈리는 숫자 읽기, 읽을 수 없는 숫자는 그대로', async () => {
    const inText = async (text, word) => {
      const reading = await send({ type: 'LL_READING', word, lang: 'ja', text, at: text.lastIndexOf(word) });
      const unit = (await send({ type: 'LL_UNITS', text })).find((u) => text.slice(u.start, u.end) === word && u.start === text.lastIndexOf(word));
      assert.equal(unit?.reading, reading, `${text}: ${word}`);
      return reading;
    };
    assert.equal(await inText('一月一日に会う', '一日'), 'ついたち');
    assert.equal(await inText('1月1日に会う', '1日'), 'ついたち');
    assert.equal(await inText('1日に3回飲む', '1日'), 'いちにち');
    assert.equal(await inText('九時十分に出る', '十分'), 'じゅっぷん');
    assert.equal(await inText('駅まで十分かかります', '十分'), 'じゅっぷん');
    assert.equal(await inText('約束の十分前に着く', '十分'), 'じゅっぷん');
    assert.equal(await inText('十分楽しめる', '十分'), 'じゅうぶん');
    assert.equal(await inText('十分おいしい', '十分'), 'じゅうぶん');
    assert.equal(await inText('十分過ぎる', '十分'), 'じゅうぶん');
    // 分の: 뒤가 숫자일 때만 분수다
    assert.equal(await inText('30分の遅れ', '30分'), 'さんじゅっぷん');
    assert.equal(await inText('10分の休憩', '10分'), 'じゅっぷん');
    assert.equal(await inText('5分の間', '間'), 'あいだ');
    assert.equal(await inText('三分の一の人', '三分の一'), 'さんぶんのいち');
    assert.equal(await inText('何月ですか', '何月'), 'なんがつ');
    assert.equal(await inText('何曜日ですか', '何'), 'なん');
    assert.equal(await inText('何分かかりますか', '何分'), 'なんぷん');
    assert.equal(await inText('何分よろしく', '何分'), 'なにぶん');
    assert.equal(await inText('何を食べる', '何'), 'なに');
    assert.equal(await inText('二三日待つ', '二三日'), 'にさんにち'); // 23일이 아니다
    assert.equal(await inText('1、2人で行く', '2人'), 'ににん');
    assert.equal(await inText('3.5倍になる', '5倍'), '5ばい');
  });

  await check('이웃한 말에 따라 갈리는 읽기: 홀로 쓰인 金·土·後, 開く·辛い', async () => {
    const cases = [
      ['金がない', '金', 'かね'],
      ['金がもうない', '金', 'かね'],
      ['金を払う', '金', 'かね'],
      ['金を100円払う', '金', 'かね'],
      ['金に困る', '金', 'かね'],
      ['金で解決する', '金', 'かね'],
      ['金さえあれば幸せか', '金', 'かね'],
      ['金の話はやめよう', '金', 'かね'],
      ['金のない人', '金', 'かね'],
      ['金のなる木', '金', 'かね'],
      ['時は金なり', '金', 'かね'],
      ['金と時間', '金', 'かね'],
      ['金目当てだ', '金', 'かね'],
      ['金を買う', '金', 'きん'],
      ['金の指輪を買う', '金', 'きん'],
      ['金の価格が上がる', '金', 'きん'],
      ['金と銀', '金', 'きん'],
      ['銀と金', '金', 'きん'],
      ['金、銀、銅', '金', 'きん'],
      ['金価格が上昇した', '金', 'きん'],
      ['金相場', '金', 'きん'],
      ['金に投資する', '金', 'きん'],
      ['金が急騰した', '金', 'きん'],
      ['沈黙は金', '金', 'きん'],
      ['金さんは韓国人です', '金さん', 'きむさん'],
      ['金大統領が話した', '金', 'きむ'],
      ['金委員長が話した', '金', 'きむ'],
      ['金副委員長', '金', 'きむ'],
      ['金外相が会談した', '金', 'きむ'],
      ['金ヨナ選手が滑った', '金', 'きむ'],
      ['金庾信将軍', '金', 'きむ'],
      ['金与正氏が発表した', '金', 'きむ'],
      ['朴、金、李の三人', '金', 'きむ'],
      ['金市場が動く', '金', 'きん'],
      ['金先物を買う', '金', 'きん'],
      ['12月31日(金)に開催', '金', 'きん'],
      ['金、土は混む', '金', 'きん'],
      ['金・土・日に営業', '土', 'ど'],
      ['お金がない', 'お金', 'おかね'],
      ['金曜日に会う', '金曜日', 'きんようび'],
      ['土の上を歩く', '土', 'つち'],
      ['土を掘る', '土', 'つち'],
      ['赤い土', '土', 'つち'],
      ['1月2日（土）は休み', '土', 'ど'],
      ['土・日は休みです', '土', 'ど'],
      ['土曜日に会う', '土曜日', 'どようび'],
      ['月・水・金に通う', '月', 'げつ'],
      ['月・水・金に通う', '水', 'すい'],
      ['3日(月)は祝日', '月', 'げつ'],
      ['3日(火)から', '火', 'か'],
      ['12/31(木)', '木', 'もく'],
      ['水、土、空気', '土', 'つち'],
      ['水、土、空気', '水', 'みず'],
      ['月が見える', '月', 'つき'],
      ['木の下で休む', '木の下', 'きのした'],
      ['桜の木の下', '木の下', 'きのした'],
      ['角を曲がる', '角', 'かど'],
      ['角の店', '角', 'かど'],
      ['次の角で止まる', '角', 'かど'],
      ['鹿の角', '角', 'つの'],
      ['角が生える', '角', 'つの'],
      ['90度の角', '角', 'かく'],
      ['三角の形', '三角', 'さんかく'],
      ['角度を測る', '角度', 'かくど'],
      ['開いた窓から風が入る', '開いた', 'あいた'],
      ['窓が開いている', '開いて', 'あいて'],
      ['ドアが少し開いていた', '開いて', 'あいて'],
      ['店が開くのを待つ', '開く', 'あく'],
      ['穴が開いた', '開いた', 'あいた'],
      ['穴の開いた靴下', '開いた', 'あいた'],
      ['鍵が開いた', '開いた', 'あいた'],
      ['目が開いている', '開いて', 'あいて'],
      ['本を開いた', '開いた', 'ひらいた'],
      ['窓を開いた', '開いた', 'ひらいた'],
      ['会議が開かれた', '開かれた', 'ひらかれた'],
      ['口を開いている', '開いて', 'ひらいて'],
      ['花が開く', '開く', 'ひらく'],
      ['店を開く', '開く', 'ひらく'],
      ['開いた本', '開いた', 'ひらいた'],
      ['お腹が空いた', '空いた', 'すいた'],
      ['おなかが空いています', '空いて', 'すいて'],
      ['席が空いている', '空いて', 'あいて'],
      ['食事の後で薬を飲む', '後', 'あと'],
      ['食べた後、寝る', '後', 'あと'],
      ['仕事の後に行く', '後', 'あと'],
      ['この後どうする', '後', 'あと'],
      ['後から来る', '後', 'あと'],
      ['後が大変だ', '後', 'あと'],
      ['後に大統領となる', '後', 'のち'],
      ['5年後に会う', '5年後', 'ごねんご'],
      ['数日後に会う', '数日後', 'すうじつご'],
      ['その後どうした', 'その後', 'そのご'],
      ['後で行く', '後で', 'あとで'],
      ['長い間待った', '間', 'あいだ'],
      ['寝ている間に雨が降った', '間', 'あいだ'],
      ['夏休みの間', '間', 'あいだ'],
      ['5分の間待つ', '間', 'あいだ'],
      ['間を置く', '間', 'ま'],
      ['この間会った人', 'この間', 'このあいだ'],
      ['日の光', '日', 'ひ'],
      ['日が沈む', '日', 'ひ'],
      ['ある日のこと', '日', 'ひ'],
      ['日・米・韓', '日', 'にち'],
      ['毛が抜ける', '毛', 'け'],
      ['犬の毛', '毛', 'け'],
      ['部屋の端に座る', '端', 'はし'],
      ['海の幸', '幸', 'さち'],
      ['罰を受ける', '罰', 'ばつ'],
      ['罰が当たる', '罰', 'ばち'],
      ['米が炊けた', '米', 'こめ'],
      ['米の価格', '米', 'こめ'],
      ['米がおいしい', '米', 'こめ'],
      ['米が発表した', '米', 'べい'],
      ['米大統領', '米', 'べい'],
      ['花の柄がかわいい', '柄', 'がら'],
      ['傘の柄を握る', '柄', 'え'],
      ['刀の柄', '柄', 'つか'],
      ['表に出る', '表', 'おもて'],
      ['裏と表', '表', 'おもて'],
      ['表で遊ぶ', '表', 'おもて'],
      ['表を見てください', '表', 'ひょう'],
      ['この表に書く', '表', 'ひょう'],
      ['下の表の通りです', '表', 'ひょう'],
      ['辛いカレー', '辛い', 'からい'],
      ['カレーが辛い', '辛い', 'からい'],
      ['このスープはとても辛いです', '辛いです', 'からいです'],
      ['辛いものが好き', '辛い', 'からい'],
      ['辛い思い出', '辛い', 'つらい'],
      ['仕事が辛い', '辛い', 'つらい'],
      ['この章では', '章', 'しょう'],
      ['第三章', '第三章', 'だいさんしょう'],
      ['この語の意味', '語', 'ご'],
      ['日本語の本', '日本語', 'にほんご'],
      ['この版では', '版', 'はん'],
      ['的に当てる', '的', 'まと'],
      ['積極的な人', '積極的', 'せっきょくてき'],
      ['表の通りを歩く', '表', 'おもて'],
      ['国の民', '民', 'たみ'],
      ['昔の殿は', '殿', 'との'],
      ['琴を弾く', '琴', 'こと'],
      ['獣が出る', '獣', 'けもの'],
      ['圧がある', '圧', 'あつ'],
      ['電圧', '電圧', 'でんあつ'],
      ['鋏で切る', '鋏', 'はさみ'],
      ['月〜金は営業', '金', 'きん'],
      ['（土・日・祝）休み', '土', 'ど'],
      ['2日(金・祝)', '金', 'きん'],
      ['赤と金の服', '金', 'きん'],
      ['日ごとに寒くなる', '日ごと', 'ひごと'],
      ['店は九時に開く', '開く', 'あく'],
      ['ふたが開かない', '開かない', 'あかない'],
      ['キムチは辛くない', '辛くない', 'からくない'],
    ];
    for (const [text, word, want] of cases) {
      const at = text.indexOf(word);
      const unit = (await send({ type: 'LL_UNITS', text })).find((u) => u.start === at && u.end === at + word.length);
      assert.equal(unit?.reading, want, `${text}: ${word}`);
      assert.equal(await send({ type: 'LL_READING', word, lang: 'ja', text, at }), want, `${text}: ${word} (제목)`);
    }
    return `${cases.length}문장`;
  });

  await check('페이지에서 단어의 일부만 잡혀도 그 단어 안에서 나는 소리로 읽음', async () => {
    const cases = [['数日後に会う', '後', 'ご'], ['改訂版の本', '版', 'ばん'], ['金さんは韓国人です', '金', 'きむ'], ['ゆっくり歩いてみる', '歩', 'ある'], ['値段が高かった', '高', 'たか'], ['今日は晴れ', '今', 'いま']];
    for (const [text, word, want] of cases) assert.equal(await send({ type: 'LL_READING', word, lang: 'ja', text, at: text.indexOf(word) }), want, `${text}: ${word}`);
  });

  await check('한자별 읽기: 숫자 단어도 나눌 수 있으면 나눔', async () => {
    const chars = async (word) => (await send({ type: 'LL_UNITS', text: word })).flatMap((u) => [...u.chars]).join('|');
    for (const [word, parts] of Object.entries({ 四人: 'よ|にん', 三日: 'みっ|か', '4時': '|じ', '10分': '||ぷん', 二十日: '||か', 二十歳: '||' })) {
      assert.equal(await chars(word), parts, word);
    }
  });

  await check('페이지 단어: 숫자와 단위를 한 단어로 묶고, 단위가 아닌 말은 그대로', () => {
    const seg = new Intl.Segmenter('ja', { granularity: 'word' });
    const words = (text) => {
      const segments = seg.segment(text);
      const segmentAt = (i) => ({ start: segments.containing(i).index, end: segments.containing(i).index + segments.containing(i).segment.length });
      const out = [];
      for (let i = 0; i < text.length; ) {
        const { start, end } = LL.jaNumbers.wordAt(text, i, segmentAt);
        assert.ok(start <= i && i < end, `${text} ${i}`);
        out.push(text.slice(start, end));
        i = end;
      }
      return out.join('|');
    };
    assert.equal(words('午前9時30分に'), '午前|9時|30分|に');
    assert.equal(words('四時に'), '四時|に');
    assert.equal(words('3日後'), '3日|後');
    assert.equal(words('1,000円'), '1,000円');
    assert.equal(words('5分野で'), '5|分野|で');
    assert.equal(words('30分の遅れ'), '30分|の|遅れ');
    assert.equal(words('3分の1です'), '3分の1|です');
    assert.equal(words('何月ですか'), '何月|です|か');
    assert.equal(words('一人暮らし'), '一人暮らし');
    assert.equal(words('3.5倍'), '3.5|倍');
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
