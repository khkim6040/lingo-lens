/*
 * 번역문의 단어 ↔ 원문의 자리 짝 찾기.
 *
 * Translator API는 번역문만 주고 어느 단어가 어디서 왔는지는 알려 주지 않는다. 그래서 번역기를 단서로 되짚는다.
 *  1. 뜻    : 단어의 모국어 뜻이 원문 어절에 보이는가 (모국어 == 원문 언어일 때만. 이미 조회한 뜻이라 거의 공짜)
 *  2. 되번역: 원문 어절을 하나씩 학습 언어로 옮긴 결과가 번역문의 그 자리와 겹치는가
 *  3. 소거  : 어순이 같은 한국어↔일본어에서, 양옆 단어의 짝 사이에 어절이 딱 하나 남았는가
 * 위치만으로는 짝짓지 않는다. 위치는 같은 어절이 두 번 나올 때 가까운 쪽을 고르는 데만 쓴다.
 * 틀린 곳에 표시하면 잘못 외우게 되므로, 단서가 약하거나 둘 이상이 비기면 짝이 없다고 답한다.
 */
(() => {
  const LL = (globalThis.LL ??= {});

  const NO_SPACE = new Set(['ja', 'zh', 'zh-Hant', 'th']);
  const HAS_WORD = /[\p{L}\p{N}]/u;
  const MAX_SOURCE_UNITS = 60; // 이보다 긴 문장은 어절마다 번역하기에 비싸다. 뜻으로만 찾는다
  const STRONG = 0.6; // 이 이상이면 단독으로 믿는다
  const WEAK = 0.4; // 어순이 같은 언어끼리, 자리도 맞고 경쟁자가 없을 때만 믿는다

  // ── 문장 짝 ─────────────────────────────────────────
  /** text를 문장들의 {start, end}로. 앞뒤 공백은 뺀다 */
  LL.sentencesOf = (text, lang) =>
    [...new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(text)].flatMap(({ segment, index }) => {
      const core = segment.trim();
      if (!core) return [];
      const start = index + segment.indexOf(core);
      return [{ start, end: start + core.length }];
    });

  /**
   * 번역문 translated의 at번째 글자가 든 문장이 원문의 어디인지 {start, end}로 돌려준다.
   * 문장 수가 같으면 같은 순번, 다르면(번역이 문장을 합치거나 나눔) 글 안에서 같은 비율의 자리에 걸친 문장들.
   */
  LL.pairSentence = ({ original, source, translated, target, at }) => {
    const src = LL.sentencesOf(original, source);
    const tgt = LL.sentencesOf(translated, target);
    const k = tgt.findIndex((s) => at < s.end);
    if (k < 0 || !src.length) return { start: 0, end: original.length };
    if (src.length === tgt.length) return src[k];
    const from = tgt[k].start / translated.length;
    const to = tgt[k].end / translated.length;
    const slack = 0.02; // 경계가 살짝 스친 옆 문장은 뺀다
    const hit = src.filter((s) => s.end / original.length > from + slack && s.start / original.length < to - slack);
    if (!hit.length) return { start: 0, end: original.length };
    return { start: hit[0].start, end: hit.at(-1).end };
  };

  /** 겹치거나 공백만 사이에 둔 범위를 한 블록으로 잇는다. 떨어진 어절은 따로 둔다 */
  LL.mergeRanges = (ranges) => {
    const out = [];
    for (const { start, end } of [...ranges].sort((a, b) => a.start - b.start)) {
      const last = out.at(-1);
      if (last && start <= last.end + 1) last.end = Math.max(last.end, end);
      else out.push({ start, end });
    }
    return out;
  };

  // ── 원문 나누기 ─────────────────────────────────────
  /** 원문을 짝지을 단위(한국어면 어절)로 나눈다. 앞뒤 문장부호는 뺀다. */
  function sourceUnits(text, lang) {
    if (!NO_SPACE.has(lang)) {
      return [...text.matchAll(/\S+/g)].flatMap(({ 0: raw, index }) => {
        if (!HAS_WORD.test(raw)) return [];
        const lead = raw.search(HAS_WORD);
        const core = raw.slice(lead).replace(/[^\p{L}\p{N}\p{M}%]+$/u, '');
        return [{ text: core, start: index + lead, end: index + lead + core.length }];
      });
    }
    const out = [];
    for (const s of new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)) {
      if (!s.isWordLike) continue;
      const last = out.at(-1);
      const end = s.index + s.segment.length;
      // 일본어는 히라가나 꼬리(조사·어미)를 앞에 붙여 문절로 만든다: 公園|で → 公園で
      if (lang === 'ja' && last?.end === s.index && /^\p{sc=Hiragana}+$/u.test(s.segment)) {
        last.end = end;
        last.text += s.segment;
      } else out.push({ text: s.segment, start: s.index, end });
    }
    return out;
  }

  // ── 비슷한 정도 (0~1) ───────────────────────────────
  // 한글은 자모로, 라틴 문자 등은 악센트를 떼고 비교한다.
  const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const wordsOf = (s) => s.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  const KO_PARTICLE =
    /^(들)?(은|는|이|가|을|를|의|도|만|과|와|로|으로|에|에는|에도|에서|에서는|에서도|에게|에게서|한테|께|께서|부터|까지|까지는|보다|보다는|처럼|마다|밖에|조차|이나|나|이나마|라도|이라도|란|이란|라는|이라는|라고|이라고|이며|이고|이다|입니다|이에요|예요|이었다|였다)?$/;
  const KO_ENDING =
    /(았|었|였|겠)?(습니다|습니까|다|고|지|지만|게|은|는|을|던|기|네|네요|죠|자|거나|어|아|어서|아서|어요|아요|어도|아도|으면|으며|으니|으로)$/;

  /** 어미를 뗀 어간. 받침 없는 한 글자(가게·가지 → 가)는 엉뚱한 말과 겹치므로 버린다 */
  function koBare(word) {
    const bare = word.replace(KO_ENDING, '');
    return bare !== word && (bare.length > 1 || (bare.charCodeAt(0) - 0xac00) % 28 > 0) ? bare : null;
  }

  function commonPrefix(a, b) {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return i;
  }

  /** 띄어 쓰는 언어의 두 낱말이 같은 말인지. word는 뜻·사전형, other는 문장에 쓰인 꼴 */
  function similarity(word, other, lang) {
    if (lang === 'ko') {
      const stem = word.length > 1 && word.endsWith('다') && !word.endsWith('니다') ? word.slice(0, -1) : word;
      if (other.startsWith(stem) && KO_PARTICLE.test(other.slice(stem.length))) return 1; // 벚꽃 → 벚꽃이
      if (stem.length > 1 && other.startsWith(stem)) return 0.95; // 산책 → 산책했습니다
      if (stem.length > 1 && other.includes(stem)) return 0.8; // 대출 → 주택담보대출
      if (koBare(word) && koBare(word) === koBare(other)) return 0.8; // 좋아요 → 좋습니다
      const [a, b] = [fold(stem), fold(other)];
      const n = commonPrefix(a, b);
      if (n >= 4 && n >= a.length * 0.6) return 0.7; // 걸어서 → 걸어
      if (n >= 3 && n >= a.length * 0.5) return WEAK;
      return 0;
    }
    const [a, b] = [fold(word), fold(other)];
    if (a === b) return 1;
    const n = commonPrefix(a, b);
    return n >= 4 && n >= Math.max(a.length, b.length) * 0.6 ? 0.8 : 0;
  }

  const weightOf = (ch) =>
    /\p{sc=Han}/u.test(ch) ? 2 : /[\p{sc=Katakana}\p{sc=Thai}\p{sc=Latin}\p{N}]/u.test(ch) ? 1 : 0.5;

  /**
   * 띄어 쓰지 않는 언어: 어절의 번역 piece와 문장이 겹치는 부분 문자열 중 [start, end)를 덮는 비율.
   * 'ました'처럼 어디에나 있는 히라가나 토막은 무게가 모자라 세지 않는다.
   */
  function overlap(piece, sentence, start, end) {
    if (piece === sentence.slice(start, end)) return 1;
    const best = new Array(end - start).fill(0);
    for (let i = 0; i < piece.length; i++) {
      for (let j = 0; j < sentence.length; j++) {
        if (piece[i] !== sentence[j] || (i && j && piece[i - 1] === sentence[j - 1])) continue;
        let n = 0;
        let weight = 0;
        while (i + n < piece.length && j + n < sentence.length && piece[i + n] === sentence[j + n]) {
          weight += weightOf(piece[i + n]);
          n++;
        }
        if (weight < 2) continue;
        for (let p = Math.max(j, start); p < Math.min(j + n, end); p++) best[p - start] = Math.max(best[p - start], weight);
      }
    }
    let covered = 0;
    let total = 0;
    for (let p = start; p < end; p++) {
      const w = weightOf(sentence[p]);
      total += w;
      if (best[p - start]) covered += w;
    }
    return total ? covered / total : 0;
  }

  // ── 짝 찾기 ─────────────────────────────────────────
  /** 번역문 한 문장과 그 원문의 짝. 카드 하나마다 만들고, 찾은 결과는 단어별로 기억한다. */
  class SentencePair {
    /**
     * @param {object} o
     * @param {LL.Engine} o.engine
     * @param {string} o.sentence  번역문 한 문장
     * @param {{start:number,end:number,kind?:string}[]} o.units  sentence를 나눈 단어들
     * @param {string} o.original  그 문장의 원문
     */
    constructor({ engine, sentence, units, original }) {
      Object.assign(this, { engine, sentence, units, original });
      const { source, target, native } = engine;
      this.src = sourceUnits(original, source);
      this.meaningUsable = LL.sameLang(source, native) && !NO_SPACE.has(source);
      this.sameOrder = [source, target].every((l) => l === 'ko' || l === 'ja');
      this.found = new Map(); // 단어 번호 → Promise<원문 단위 번호[]>
      this.pieces = []; // 원문 단위 번호 → Promise<단독 번역>
      this.closed = false;
    }

    /** 카드가 닫히면 부른다. 남은 어절 번역을 멈춰 페이지 번역에 자리를 내준다 */
    close() {
      this.closed = true;
    }

    /** index번째 단어의 짝을 원문 안의 범위들로. 확실하지 않으면 빈 배열 */
    async find(index) {
      return (await this.resolve(index)).map((s) => ({ start: this.src[s].start, end: this.src[s].end }));
    }

    async resolve(index) {
      const { kind } = this.units[index];
      // 조사는 한국어에서도 앞말에 붙어 한 어절이 된다 (今日+は ↔ 오늘은)
      if (kind === 'particle') return this.sameOrder ? this.host(index) : [];
      const hits = await this.lexical(index);
      if (hits.length || !this.sameOrder) return hits;

      if (kind === 'suru') return this.host(index); // 散歩|しました ↔ 산책했습니다

      const between = await this.between(index);
      if (between?.length === 1) return between; // 作って|くれた ↔ 만들어|준
      return between?.length === 0 && kind === 'aux' ? this.host(index) : []; // 見て|いました ↔ 보았습니다
    }

    /** 뜻이 옅어 혼자서는 짝을 가릴 수 없는 단어 */
    isLight(index) {
      return ['particle', 'suru', 'aux'].includes(this.units[index].kind);
    }

    /** 띄어쓰기 없이 바로 앞에 붙은 뜻이 있는 단어의 짝 */
    async host(index) {
      for (let i = index - 1; i >= 0 && this.units[i].end === this.units[i + 1].start; i--) {
        if (!this.isLight(i)) return this.resolve(i);
      }
      return [];
    }

    /** 양옆 단어의 짝 사이에 남은 어절들. 이웃의 짝을 모르거나 순서가 엇갈리면 null */
    async between(index) {
      const anchor = async (step) => {
        let i = index + step;
        while (this.units[i] && this.isLight(i)) i += step;
        if (!this.units[i]) return step < 0 ? -1 : this.src.length;
        const hits = await this.lexical(i);
        return (step < 0 ? hits.at(-1) : hits[0]) ?? null;
      };
      const left = await anchor(-1);
      const right = left === null ? null : await anchor(1);
      if (right === null || right <= left) return null;
      return Array.from({ length: right - left - 1 }, (_, k) => left + 1 + k);
    }

    lexical(index) {
      let p = this.found.get(index);
      if (!p) {
        p = this.search(index);
        this.found.set(index, p);
      }
      return p;
    }

    async search(index) {
      const unit = this.units[index];
      const byMeaning = this.meaningUsable && !this.isLight(index) ? await this.byMeaning(unit) : [];
      if (byMeaning.length) return byMeaning;
      return this.src.length <= MAX_SOURCE_UNITS ? this.byTranslation(unit) : [];
    }

    async byMeaning(unit) {
      const meaning = await this.engine.lookup(this.sentence.slice(unit.start, unit.end));
      const words = wordsOf(meaning ?? '');
      if (!words.length) return [];
      const picked = words.map((w) => this.pick(unit, this.src.map((s) => similarity(w, s.text, this.engine.source))));
      const hits = picked.filter((s) => s >= 0);
      // 뜻이 여러 낱말이면 절반 넘게 보여야 믿는다
      return hits.length * 2 > words.length ? [...new Set(hits)].sort((a, b) => a - b) : [];
    }

    async byTranslation(unit) {
      const { target } = this.engine;
      const word = this.sentence.slice(unit.start, unit.end);
      const scores = new Array(this.src.length).fill(0);
      for (const s of this.nearest(unit)) {
        if (this.closed) return [];
        const piece = await (this.pieces[s] ??= this.engine.translate(this.src[s].text));
        scores[s] = NO_SPACE.has(target)
          ? overlap(piece, this.sentence, unit.start, unit.end)
          : Math.max(0, ...wordsOf(piece).map((w) => similarity(w, word, target)));
        // 가까운 어절부터 보므로, 어순이 같으면 꼭 맞는 첫 어절이 답이다. 나머지는 번역하지 않는다
        if (this.sameOrder && scores[s] === 1) return [s];
      }
      const hit = this.pick(unit, scores);
      return hit < 0 ? [] : [hit];
    }

    /** 문장 안에서 단어와 원문 단위가 놓인 자리의 차이 (0~1) */
    distance(unit, s) {
      const at = ({ start, end }, length) => (start + end) / 2 / length;
      return Math.abs(at(unit, this.sentence.length) - at(this.src[s], this.original.length));
    }

    nearest(unit) {
      return this.src.map((_, s) => s).sort((a, b) => this.distance(unit, a) - this.distance(unit, b));
    }

    /** 점수가 가장 높은 원문 단위. 믿을 만하지 않거나 비기면 -1 */
    pick(unit, scores) {
      const top = Math.max(...scores);
      if (top < WEAK) return -1;
      const ties = scores.flatMap((v, s) => (v === top ? [s] : []));
      if (!this.sameOrder) return top >= STRONG && ties.length === 1 ? ties[0] : -1;
      const best = ties.reduce((a, b) => (this.distance(unit, b) < this.distance(unit, a) ? b : a));
      const alone = scores.filter((v) => v >= WEAK).length === 1;
      return top >= STRONG || (alone && this.distance(unit, best) < 0.2) ? best : -1;
    }
  }

  LL.SentencePair = SentencePair;
})();
