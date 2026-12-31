/*
 * 숫자가 붙은 일본어 단어: 一人(ひとり), 4時(よじ), 10分(じゅっぷん).
 * kuromoji의 사전(IPADIC)은 一/イチ + 人/ニン처럼 숫자와 단위를 따로 읽어서, 둘이 만나 소리가 바뀌는 단어를 틀리게 읽는다.
 * background.js는 read()로 그 읽기를 덮어쓰고, lookup.js는 wordAt()으로 페이지의 '4|時'를 한 단어로 묶는다.
 *
 * 읽기의 근거: 문화청 상용한자표(一人·二人·一日·二日·二十日·二十歳, 十의 ジッ·ジュッ), 국제교류기금 교재의 시각·분 표,
 * 단위별 1~10 발음표(https://www.benricho.org/kazu/kids/hatsuon.html). 여러 읽기가 맞으면 교재에 먼저 나오는 쪽을 쓴다.
 */
(() => {
  const LL = (globalThis.LL ??= {});

  const DIGITS = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
  const KANJI_DIGITS = '〇一二三四五六七八九';
  const SMALL_UNITS = { 十: 10, 百: 100, 千: 1000 };
  const BIG_UNITS = { 万: 1e4, 億: 1e8, 兆: 1e12 };

  /** 날짜와 날수. 여기 없는 날은 숫자 + にち */
  const DAYS = {
    2: 'ふつ', 3: 'みっ', 4: 'よっ', 5: 'いつ', 6: 'むい', 7: 'なの', 8: 'よう', 9: 'ここの', 10: 'とお',
    14: 'じゅうよっ', 20: 'はつ', 24: 'にじゅうよっ',
  };

  // ── 단위 ──────────────────────────────────────────────
  // 앞의 숫자를 어떻게 바꾸는지로 나눈다. 여기 없는 단위는 건드리지 않는다
  const COUNTERS = {};
  const define = (rule, readings) => {
    for (const [counter, reading] of Object.entries(readings)) COUNTERS[counter] = { rule, reading };
  };
  /** 숫자 끝의 いち·はち·じゅう 등을 촉음으로: いちかい → いっかい */
  const geminate = (number, tails) => number.replace(tails, (m) => `${m.slice(0, -1)}っ`);
  const NASAL = /(さん|ぜん|せん|まん|なん)$/;

  // 그대로 잇는다: いちまい, よんばん
  define((number, reading) => [number, reading], {
    枚: 'まい', 台: 'だい', 名: 'めい', 番: 'ばん', 番目: 'ばんめ', 号: 'ごう', 位: 'い', 秒: 'びょう', 部: 'ぶ',
    倍: 'ばい', 度: 'ど', 代: 'だい', 割: 'わり', 問: 'もん', 話: 'わ', 年代: 'ねんだい',
  });
  // 4만 바뀐다: よねん, よえん
  define((number, reading) => [number.replace(/よん$/, 'よ'), reading], {
    年: 'ねん', 年間: 'ねんかん', 年生: 'ねんせい', 年度: 'ねんど', 円: 'えん', 人前: 'にんまえ',
  });
  // 4·7·9: よじ, しちじ, くじ
  define((number, reading) => [
    number.replace(/よん$/, 'よ').replace(/なな$/, 'しち').replace(/きゅう$/, 'く'), reading,
  ], { 時: 'じ', 時間: 'じかん', 時半: 'じはん' });
  // いっかい, ろっかい, はっかい, じゅっかい, ひゃっかい. 階·軒은 3 뒤에서 탁음(さんがい)
  define((number, reading, { voiced }) => [
    geminate(number, /(いち|ろく|はち|じゅう|ゃく)$/), NASAL.test(number) && voiced ? voiced : reading,
  ], {
    回: 'かい', 個: 'こ', 件: 'けん', 曲: 'きょく', 校: 'こう', 巻: 'かん', 級: 'きゅう', 戸: 'こ', 階: 'かい', 軒: 'けん',
    か月: 'かげつ', カ月: 'かげつ', ヶ月: 'かげつ', ヵ月: 'かげつ', か所: 'かしょ', カ所: 'かしょ', ヶ所: 'かしょ',
    か国: 'かこく', カ国: 'かこく', ヶ国: 'かこく',
  });
  COUNTERS.階.voiced = 'がい';
  COUNTERS.軒.voiced = 'げん';
  // いっさい, はっさい, じゅっさい. 6은 그대로(ろくさい)
  define((number, reading, { voiced }) => [
    geminate(number, /(いち|はち|じゅう)$/), NASAL.test(number) && voiced ? voiced : reading,
  ], {
    歳: 'さい', 才: 'さい', 冊: 'さつ', 週間: 'しゅうかん', 足: 'そく', 着: 'ちゃく', 点: 'てん', 頭: 'とう', 通: 'つう',
    体: 'たい', 社: 'しゃ', 丁目: 'ちょうめ', 世紀: 'せいき', 種類: 'しゅるい',
  });
  COUNTERS.足.voiced = 'ぞく';
  // いっぽん, さんぼん, ろっぽん. さん·なん 뒤가 탁음인지 반탁음인지는 단위마다 다르다
  define((number, reading, { voiced }) => {
    const short = geminate(number, /(いち|ろく|はち|じゅう|ゃく)$/);
    if (NASAL.test(number) || (/よん$/.test(number) && /^ふん/.test(reading))) return [number, voiced]; // よんぷん
    return [short, short === number ? reading : reading.replace(/^./, (c) => 'ぱぴぷぺぽ'['はひふへほ'.indexOf(c)])];
  }, {
    本: 'ほん', 匹: 'ひき', 杯: 'はい', 票: 'ひょう', 分: 'ふん', 分間: 'ふんかん', 泊: 'はく', 発: 'はつ', 歩: 'ほ',
  });
  Object.entries({
    本: 'ぼん', 匹: 'びき', 杯: 'ばい', 票: 'びょう', 分: 'ぷん', 分間: 'ぷんかん', 泊: 'ぱく', 発: 'ぱつ', 歩: 'ぽ',
  }).forEach(([counter, voiced]) => (COUNTERS[counter].voiced = voiced));
  // 하나·둘을 ひと·ふた로 센다: ひとばん
  define((number, reading, _, n) => (n === 1 || n === 2 ? [n === 1 ? 'ひと' : 'ふた', reading] : null), {
    晩: 'ばん', 箱: 'はこ', 皿: 'さら', 袋: 'ふくろ', 粒: 'つぶ', 切れ: 'きれ', つまみ: 'つまみ',
  });
  // 저마다 다른 것
  define((number, reading, _, n) => (n === 1 || n === 2 ? [n === 1 ? 'ひと' : 'ふた', reading] : [geminate(number, /じゅう$/), reading]), { 通り: 'とおり' });
  define((number, reading, _, n) => {
    const native = { 2: 'ふた', 3: 'み', 4: 'よ', 8: 'や' }[n];
    return native ? [native, reading] : null;
  }, { つ折り: 'つおり' });
  define((number, reading, _, n) => {
    if (n === 1) return ['ひと', 'り'];
    if (n === 2) return ['ふた', 'り'];
    return [number.replace(/よん$/, 'よ'), reading];
  }, { 人: 'にん', 人組: 'にんぐみ' });
  define((number, reading, _, n) => {
    if (DAYS[n]) return [DAYS[n], reading.replace('にち', 'か')];
    return [n < 32 ? number.replace(/なな$/, 'しち').replace(/きゅう$/, 'く') : number, reading];
  }, { 日: 'にち', 日間: 'にちかん' });
  define((number, reading, _, n) => {
    if (number === 'なん') return [number, reading];
    if (!(n >= 1 && n <= 12)) return null;
    return [{ 4: 'し', 7: 'しち', 9: 'く' }[n] ?? number, reading];
  }, { 月: 'がつ' });

  /** 앞뒤를 봐야 하거나 숫자와 단위로 나눌 수 없는 것 */
  function special(n, number, counter, { afterMonth, inRange, attached }) {
    if (inRange && /^日/.test(counter)) return null; // 2、3日은 にさんにち, 3、4日은 さんよっか. 규칙이 없어 사전에 맡긴다
    if (inRange && counter === '人' && n <= 2) return [spell(n), 'にん']; // 1、2人
    if (n === 1 && counter === '日' && afterMonth) return ['ついたち', ''];
    if (n === 2 && counter === '人組') return ['ふた', 'りぐみ'];
    if (n === 1 && counter === '人組') return null;
    if (n === 20 && !attached && (counter === '歳' || counter === '才')) return ['はたち', ''];
    if (n === 0) return counter === '時' ? ['れい', 'じ'] : null;
    if (number === '数' && counter === '日') return ['すう', 'じつ'];
    if (number === '数' && counter === '日間') return ['すう', 'じつかん'];
    return undefined;
  }

  // ── 숫자 ──────────────────────────────────────────────
  const halfWidth = (s) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，]/g, '');

  /** '4', '１０', '3万', '二十四', '二〇二四' → 정수. 읽을 수 없으면 NaN */
  function parse(text) {
    const s = halfWidth(text);
    if (/^\d+$/.test(s)) return Number(s);
    if (/^[〇一二三四五六七八九]+$/.test(s)) {
      // 四五人(네댓 명)은 45가 아니다. 자릿수만 늘어놓은 숫자는 한 자리이거나, 연도처럼 네 자리이거나, 二〇日처럼 〇이 있을 때만 읽는다
      return s.length === 1 || s.length === 4 || s.includes('〇') ? Number([...s].map((c) => KANJI_DIGITS.indexOf(c)).join('')) : NaN;
    }
    let total = 0;
    let section = 0;
    let digit = null;
    for (const [part] of s.matchAll(/\d+|./gu)) {
      const value = /^\d/.test(part) ? Number(part) : KANJI_DIGITS.indexOf(part);
      if (value >= 0) {
        if (digit !== null) return NaN; // 二三十
        digit = value;
      } else if (SMALL_UNITS[part]) {
        section += (digit ?? 1) * SMALL_UNITS[part];
        digit = null;
      } else if (BIG_UNITS[part]) {
        total += (section + (digit ?? 0) || 1) * BIG_UNITS[part];
        section = 0;
        digit = null;
      } else {
        return NaN;
      }
    }
    return total + section + (digit ?? 0);
  }

  /** 정수 → 히라가나. 3600 → さんぜんろっぴゃく */
  function spell(n) {
    if (n === 0) return 'れい';
    let out = '';
    for (const [value, unit] of [[1e12, 'ちょう'], [1e8, 'おく'], [1e4, 'まん'], [1, '']]) {
      const four = Math.floor(n / value) % 1e4;
      if (!four) continue;
      const [thousands, hundreds, tens, ones] = [1000, 100, 10, 1].map((d) => Math.floor(four / d) % 10);
      let read = '';
      if (thousands) read += { 1: unit && four === 1000 ? 'いっせん' : 'せん', 3: 'さんぜん', 8: 'はっせん' }[thousands] ?? `${DIGITS[thousands]}せん`;
      if (hundreds) read += { 1: 'ひゃく', 3: 'さんびゃく', 6: 'ろっぴゃく', 8: 'はっぴゃく' }[hundreds] ?? `${DIGITS[hundreds]}ひゃく`;
      if (tens) read += tens === 1 ? 'じゅう' : `${DIGITS[tens]}じゅう`;
      read += DIGITS[ones];
      out += (unit === 'ちょう' ? geminate(read, /(いち|はち|じゅう)$/) : read) + unit;
    }
    return out;
  }

  const UNCOUNTED = { 何: 'なん', 何十: 'なんじゅう', 何百: 'なんびゃく', 何千: 'なんぜん', 何万: 'なんまん', 数: 'すう' };

  /** 千은 적힌 대로 읽는다: 千円 せんえん, 一千円 いっせんえん, 千万円 せんまんえん, 1000万円 いっせんまんえん */
  function spellAsWritten(text, n) {
    if (/^千/.test(text)) return spell(n).replace(/^いっせん/, 'せん');
    if (/^[一1１]千/.test(text)) return spell(n).replace(/^せん/, 'いっせん');
    return spell(n);
  }

  /** 아는 단위에 다른 말이 붙은 단위를 나눈다: 回戦(かいせん) → [回, せん]. 分目(ふんめ)·人月(にんげつ)은 규칙이 달라 뺀다 */
  function splitCounter(counter, dictionaryReading) {
    for (let i = counter.length - 1; i > 0; i--) {
      const head = counter.slice(0, i);
      const known = /^[分人]$/.test(head) ? null : COUNTERS[head];
      if (known && dictionaryReading.startsWith(known.reading)) return [head, dictionaryReading.slice(known.reading.length)];
    }
    return null;
  }

  /**
   * 숫자 + 단위의 읽기를 [숫자, 단위]로. 바꿀 것이 없거나 모르는 단위면 null.
   * afterMonth: 앞이 달 이름(一月一日 → ついたち), inRange: 앞이 '1、'나 '1〜'(1、2人은 いちににん)
   * dictionaryReading: 사전이 단위로 보는 말의 읽기. 표에 없는 歳児·号室 같은 단위를 나눠 읽을 때 쓴다. 이때 attached(二十歳児는 はたち가 아니다)
   */
  function read(number, counter = '', { afterMonth = false, inRange = false, dictionaryReading = '', attached = false } = {}) {
    const n = parse(number);
    const spelled = UNCOUNTED[number] ?? (n <= 9999e12 ? spellAsWritten(number, n) : null);
    if (!spelled) return null;
    if (!counter) return [spelled, ''];
    if (!COUNTERS[counter]) {
      const [head, tail] = splitCounter(counter, dictionaryReading) ?? [];
      const joined = head && read(number, head, { afterMonth, inRange, attached: true });
      return joined ? [joined[0], joined[1] + tail] : null;
    }
    const known = special(n, number, counter, { afterMonth, inRange, attached });
    if (known !== undefined) return known;
    const { rule, reading, ...options } = COUNTERS[counter];
    return rule(spelled, reading, options, n);
  }

  // ── 페이지에서 숫자와 단위를 한 단어로 ──────────────────
  const longestFirst = Object.keys(COUNTERS).sort((a, b) => b.length - a.length);
  const NUMBER = '(?:[0-9０-９]+(?:[,，][0-9０-９]{3})*(?:[百千万億兆][0-9０-９]*)*|[〇一二三四五六七八九十百千万億兆]+|何)';
  const NUMBER_WORD = new RegExp( // 三分の一도 한 단어로 본다
    `(?<![0-9０-９.．,，〇一二三四五六七八九十百千万億兆])${NUMBER}(?:分[のノ]${NUMBER}|${longestFirst.join('|')})`,
    'g',
  );
  const AFTER_COUNTER = /^[に前後目頃半用]/; // Intl.Segmenter는 四時に를 四|時に, 3日後를 3|日後로 나눈다

  /**
   * text의 i번째 글자가 든 단어의 범위. segmentAt(i)는 Intl.Segmenter가 나눈 단어의 {start, end}.
   * '4|時' → 4時, '四|時に' → 四時와 に. 一人暮らし처럼 더 긴 단어나 5|分野처럼 단위가 아닌 말은 그대로 둔다.
   */
  function wordAt(text, i, segmentAt) {
    const own = segmentAt(i);
    for (const { index: start, 0: word } of text.matchAll(NUMBER_WORD)) {
      const end = start + word.length;
      if (end <= own.start) continue;
      if (start > own.start) break;
      const last = segmentAt(end - 1);
      if (segmentAt(start).start !== start || last.start === start) break; // 이미 한 단어거나 더 긴 단어
      if (last.end > end && !AFTER_COUNTER.test(text.slice(end, last.end))) break;
      return i < end ? { start, end } : { start: end, end: own.end };
    }
    return own;
  }

  LL.jaNumbers = { read, wordAt };
})();
