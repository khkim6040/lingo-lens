/*
 * 단어 뜻 보기.
 * DOM을 <span>으로 쪼개지 않고, 마우스 좌표 → caretPositionFromPoint → Intl.Segmenter로
 * 그 자리의 '단어'를 찾는다. 하이라이트는 CSS Custom Highlight API로 그려서 DOM을 건드리지 않는다.
 * Intl.Segmenter는 띄어쓰기가 없는 일본어·중국어도 사전 기반으로 단어를 나눠 준다.
 *
 * 카드 안의 문장도 단어마다 호버할 수 있다. 이때 풀이와 함께, 원문에서 짝이 되는 자리(aligner.js)를 표시한다.
 * 카드 제목의 단어는 한자 한 글자마다 뜻과 읽는 법을 볼 수 있다.
 */
(() => {
  const LL = (globalThis.LL ??= {});

  const HIGHLIGHT = 'lingo-lens-hover';
  const HAS_LETTER = /\p{L}/u;
  const HAS_HAN = /\p{sc=Han}/u;
  const READING_LANGS = new Set(['ja', 'zh', 'zh-Hant']); // 글자만으로는 발음을 알 수 없는 언어
  const MAX_SELECTION = 80;
  const HIDE_GRACE_MS = 220;
  const MAX_READINGS = 5; // 한자 풀이에 보일 음독·훈독 수. 生처럼 스무 개가 넘는 글자도 있다
  const PART_DELAY_MS = 120; // 카드 안에서는 이미 읽는 중이니 페이지(hoverDelay)보다 짧게 기다린다

  function caretAt(x, y) {
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      return p && { node: p.offsetNode, offset: p.offset };
    }
    const r = document.caretRangeFromPoint?.(x, y);
    return r && { node: r.startContainer, offset: r.startOffset };
  }

  function rangeContains(range, x, y) {
    for (const r of range.getClientRects()) {
      if (x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1) return true;
    }
    return false;
  }

  class WordLookup {
    /**
     * @param {object} o
     * @param {LL.Engine} o.engine
     * @param {LL.UI} o.ui
     * @param {(node: Text) => boolean} o.isTarget  뜻 보기를 허용할 텍스트 노드인지
     * @param {(node: Text) => string|null} o.getOriginal  번역 전 원문
     */
    constructor({ engine, ui, settings, isTarget, getOriginal }) {
      Object.assign(this, { engine, ui, isTarget, getOriginal });
      this.current = null;
      this.part = null; // 카드 안에서 호버 중인 조각 {kind: 'word' | 'kanji', index}
      this.moveTimer = 0;
      this.hideTimer = 0;
      this.partTimer = 0;
      this.updateSettings(settings);
      // Chrome은 첫 getVoices()에 빈 배열을 주고 비동기로 채운다. 미리 불러 둬야 첫 발음부터 speak()가 음성을 고른다.
      self.speechSynthesis?.getVoices();

      this.onMove = this.onMove.bind(this);
      this.onMouseUp = this.onMouseUp.bind(this);
      this.onMouseDown = this.onMouseDown.bind(this);
      this.onKey = this.onKey.bind(this);
      this.onScroll = this.onScroll.bind(this);

      ui.onSave = () => this.save();
      ui.onSpeak = () => this.speak(this.current?.word);
      ui.onPartEnter = (kind, index, y) => this.enterPart(kind, index, y);
      ui.onPartLeave = () => this.leavePart();
      ui.onPartClick = (kind, index) =>
        kind === 'word' ? this.speak(this.wordText(this.current, index)) : this.speakKanji(this.current, index);
      ui.onCardLeave = () => this.current?.source === 'hover' && this.scheduleHide();
    }

    updateSettings(settings) {
      this.settings = settings;
      this.lang = settings.targetLang;
      this.wordSeg = new Intl.Segmenter(this.lang, { granularity: 'word' });
    }

    enable() {
      addEventListener('mousemove', this.onMove, { capture: true, passive: true });
      addEventListener('mouseup', this.onMouseUp, true);
      addEventListener('mousedown', this.onMouseDown, true);
      addEventListener('keydown', this.onKey, true);
      addEventListener('scroll', this.onScroll, { capture: true, passive: true });
    }

    disable() {
      removeEventListener('mousemove', this.onMove, { capture: true });
      removeEventListener('mouseup', this.onMouseUp, true);
      removeEventListener('mousedown', this.onMouseDown, true);
      removeEventListener('keydown', this.onKey, true);
      removeEventListener('scroll', this.onScroll, { capture: true });
      clearTimeout(this.moveTimer);
      this.hide();
    }

    // ── 이벤트 ──────────────────────────────────────────
    onMove(e) {
      if (this.ui.isFromUI(e)) {
        clearTimeout(this.hideTimer);
        clearTimeout(this.moveTimer); // 카드로 오는 길에 스친 단어로 카드가 바뀌지 않게
        return;
      }
      clearTimeout(this.moveTimer);
      if (this.current?.source === 'selection') return; // 드래그로 띄운 카드는 클릭/ESC로만 닫음

      const { clientX: x, clientY: y } = e;
      if (this.current) {
        if (rangeContains(this.current.range, x, y)) {
          clearTimeout(this.hideTimer);
          return;
        }
        this.scheduleHide();
      }
      if (this.settings.hoverMode === 'alt' && !e.altKey) return;
      this.moveTimer = setTimeout(() => this.probe(x, y), this.settings.hoverDelay);
    }

    onMouseUp(e) {
      if (this.ui.isFromUI(e)) return;
      const altKey = e.altKey;
      setTimeout(() => this.checkSelection(altKey), 0);
    }

    onMouseDown(e) {
      if (!this.ui.isFromUI(e) && this.current) this.hide();
    }

    onKey(e) {
      if (e.key === 'Escape' && this.current) this.hide();
    }

    onScroll() {
      if (this.current) this.hide();
    }

    // ── 단어 찾기 ───────────────────────────────────────
    hitTest(x, y) {
      const caret = caretAt(x, y);
      const node = caret?.node;
      if (!node || node.nodeType !== Node.TEXT_NODE || !this.isTarget(node)) return null;

      const text = node.nodeValue;
      const segments = this.wordSeg.segment(text);
      // 글자 오른쪽 절반에 마우스가 있으면 caret이 다음 글자 앞에 잡히므로 offset-1도 확인
      for (const i of [caret.offset, caret.offset - 1]) {
        if (i < 0 || i >= text.length) continue;
        if (!segments.containing(i)?.isWordLike) continue;
        const segmentAt = (at) => {
          const { index, segment } = segments.containing(at);
          return { start: index, end: index + segment.length };
        };
        // Intl.Segmenter는 4時를 '4|時'로 나눈다. 따로 떼면 時가 とき로 읽히므로 숫자와 단위를 묶는다
        const { start, end } = LL.sameLang(this.lang, 'ja') ? LL.jaNumbers.wordAt(text, i, segmentAt) : segmentAt(i);
        if (!HAS_LETTER.test(text.slice(start, end))) continue;
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, end);
        if (rangeContains(range, x, y)) return { node, range, word: text.slice(start, end), start };
      }
      return null;
    }

    probe(x, y) {
      const hit = this.hitTest(x, y);
      if (!hit) return;
      const cur = this.current;
      if (cur && cur.node === hit.node && cur.start === hit.start) {
        clearTimeout(this.hideTimer);
        return;
      }
      this.show({ ...hit, source: 'hover' });
    }

    checkSelection(altKey) {
      if (this.settings.hoverMode === 'alt' && !altKey) return;
      const sel = getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return;
      const raw = sel.toString();
      const text = raw.trim();
      if (!text || text.length > MAX_SELECTION || !HAS_LETTER.test(text)) return;
      const range = sel.getRangeAt(0);
      const node = range.startContainer;
      if (node.nodeType !== Node.TEXT_NODE || !this.isTarget(node)) return;
      const lead = raw.length - raw.trimStart().length;
      this.show({
        node,
        range: range.cloneRange(),
        word: text,
        start: range.startOffset + lead,
        source: 'selection',
      });
    }

    // ── 카드 표시 ───────────────────────────────────────
    async show(hit) {
      this.leaveCurrent();
      this.current = hit;
      try {
        CSS.highlights?.set(HIGHLIGHT, new Highlight(hit.range));
      } catch {
        /* Highlight API 미지원 환경은 하이라이트만 생략 */
      }

      this.locate(hit);
      this.ui.showCard({ ...hit, rect: hit.range.getBoundingClientRect() });

      this.showReading(hit);
      this.showWords(hit);
      try {
        const meaning = await this.engine.lookup(hit.word);
        if (this.current !== hit) return;
        hit.meaning = meaning;
        this.ui.setMeaning(meaning ?? LL.t('sameLang'));
      } catch (e) {
        console.warn('[Lingo Lens] 뜻 조회 실패', e);
        if (this.current === hit) this.ui.setMeaning(LL.t('lookupFailed'));
      }
    }

    /** 단어가 든 문장과, 원문에서 그 문장에 해당하는 부분을 찾아 hit에 채운다 */
    locate(hit) {
      const raw = hit.node.nodeValue || '';
      const text = raw.trim();
      const at = Math.max(0, hit.start - raw.indexOf(text));
      const { start, end } = LL.sentencesOf(text, this.lang).find((s) => at < s.end) ?? { start: 0, end: text.length };
      const sentence = text.slice(start, end);
      const inside = sentence.startsWith(hit.word, at - start) ? at - start : sentence.indexOf(hit.word);
      const original = this.getOriginal(hit.node);
      Object.assign(hit, {
        sentence,
        wordRange: inside >= 0 ? { start: inside, end: inside + hit.word.length } : null,
        original,
        originalRange:
          original &&
          LL.pairSentence({ original, source: this.engine.source, translated: text, target: this.lang, at }),
      });
    }

    /**
     * 한자가 든 일본어·중국어 단어면 background에 읽기를 묻는다. 부가 정보라 실패하면 빈 문자열.
     * context: 단어가 든 문장과 자리 {text, at}. 一日(いちにち/ついたち)처럼 문맥에 따라 갈리는 읽기에 쓴다
     */
    async readingOf(word, context) {
      if (!READING_LANGS.has(this.lang) || !HAS_HAN.test(word)) return '';
      try {
        return (await chrome.runtime.sendMessage({ type: 'LL_READING', word, lang: this.lang, ...context })) || '';
      } catch (e) {
        console.warn('[Lingo Lens] 읽기 조회 실패', e);
        return '';
      }
    }

    async showReading(hit) {
      const reading = await this.readingOf(hit.word, hit.wordRange && { text: hit.sentence, at: hit.wordRange.start });
      if (this.current !== hit || !reading) return;
      hit.reading = reading;
      this.ui.setReading(reading);
    }

    // ── 카드 안 문장: 단어별 풀이와 원문 짝 ───────────────
    /** 문장을 단어로 나눠 호버할 수 있게 하고, 페이지에서 고른 단어의 짝을 원문에 표시한다 */
    async showWords(hit) {
      const units = await this.splitWords(hit.sentence);
      if (this.current !== hit) return;
      hit.units = units;
      this.ui.setWords(units);
      if (!hit.original) return; // 읽기 모드

      const { start, end } = hit.originalRange;
      hit.pair = new LL.SentencePair({
        engine: this.engine,
        sentence: hit.sentence,
        units,
        original: hit.original.slice(start, end),
      });
      const { wordRange } = hit;
      if (!wordRange) return;
      const picked = units.flatMap((u, i) => (u.start < wordRange.end && u.end > wordRange.start ? [i] : []));
      const ranges = await this.findPairs(hit, picked);
      if (this.current !== hit) return;
      hit.pairRanges = ranges;
      if (this.part?.kind !== 'word') this.ui.markOriginal(ranges);
    }

    /** 일본어는 background의 형태소 분석으로(활용형이 붙어 있고 읽기가 문맥을 따른다), 나머지는 Intl.Segmenter로 */
    async splitWords(sentence) {
      if (LL.sameLang(this.lang, 'ja')) {
        try {
          const units = await chrome.runtime.sendMessage({ type: 'LL_UNITS', text: sentence });
          if (units?.length) return units;
        } catch (e) {
          console.warn('[Lingo Lens] 문장 나누기 실패', e);
        }
      }
      return [...this.wordSeg.segment(sentence)]
        .filter((s) => s.isWordLike && HAS_LETTER.test(s.segment))
        .map((s) => ({ start: s.index, end: s.index + s.segment.length }));
    }

    async findPairs(hit, indexes) {
      try {
        const found = await Promise.all(indexes.map((i) => hit.pair.find(i)));
        return LL.mergeRanges(found.flat());
      } catch (e) {
        if (this.current === hit) console.warn('[Lingo Lens] 원문 짝 찾기 실패', e);
        return [];
      }
    }

    wordText(hit, index) {
      const unit = hit?.units?.[index];
      return unit ? hit.sentence.slice(unit.start, unit.end) : '';
    }

    enterPart(kind, index, y) {
      clearTimeout(this.partTimer);
      if (this.part?.kind === kind && this.part.index === index) return;
      this.partTimer = setTimeout(() => this.showPart(kind, index, y), PART_DELAY_MS);
    }

    leavePart() {
      clearTimeout(this.partTimer);
      this.partTimer = setTimeout(() => this.hidePart(), HIDE_GRACE_MS);
    }

    showPart(kind, index, y) {
      const hit = this.current;
      if (!hit) return;
      this.hidePart();
      const part = { kind, index };
      this.part = part;
      const live = () => this.current === hit && this.part === part;
      return kind === 'word' ? this.showWord(hit, index, y, live) : this.showKanji(hit, index, y, live);
    }

    hidePart() {
      const { kind } = this.part ?? {};
      if (!kind) return;
      this.part = null;
      this.ui.hideTip();
      if (kind === 'word') this.ui.markOriginal(this.current?.pairRanges ?? []);
    }

    async showWord(hit, index, y, live) {
      const text = this.wordText(hit, index);
      const { reading } = hit.units[index];
      this.ui.showTip('word', index, { reading: HAS_HAN.test(text) ? (reading ?? '') : '', y });
      this.ui.markOriginal([]);
      if (reading === undefined) this.readingOf(text).then((r) => live() && this.ui.setTip({ reading: r }));
      if (hit.pair) {
        this.findPairs(hit, [index]).then((ranges) => live() && this.ui.markOriginal(ranges, { inner: true }));
      }
      this.showMeaning(text, live);
    }

    async showMeaning(text, live) {
      try {
        const meaning = await this.engine.lookup(text);
        if (live()) this.ui.setTip({ meaning: meaning ?? LL.t('sameLang') });
      } catch (e) {
        console.warn('[Lingo Lens] 뜻 조회 실패', e);
        if (live()) this.ui.setTip({ meaning: LL.t('lookupFailed') });
      }
    }

    // ── 제목 단어의 한자 한 글자 ─────────────────────────
    /**
     * 뜻은 한국어 훈음(붉을 홍)을 쓰고, 모국어가 한국어가 아니거나 훈음이 없는 글자는 번역기에 묻는다.
     * 읽기는 이 단어 안에서 나는 소리를 앞에, 음독·훈독 목록을 아랫줄에 둔다.
     */
    async showKanji(hit, index, y, live) {
      const ch = [...hit.word][index];
      this.ui.showTip('kanji', index, { reading: this.soundInWord(hit, index), y });
      const info = await this.kanjiInfo(hit, index);
      if (!live()) return;
      if (info?.reading) this.ui.setTip({ reading: info.reading });
      const list = (key, readings) =>
        readings ? [LL.t(key, readings.split(' ').slice(0, MAX_READINGS).map((r) => r.replace(/\.(.+)/, '($1)')).join('·'))] : [];
      this.ui.setTip({ detail: [...list('kanjiOn', info?.on), ...list('kanjiKun', info?.kun)].join('   ') });
      if (info?.hunum && LL.sameLang(this.settings.nativeLang, 'ko')) this.ui.setTip({ meaning: info.hunum });
      else this.showMeaning(ch, live);
    }

    /** 단어의 index번째 글자가 이 문장에서 어떻게 읽히는지(紅葉의 紅 → こう). 今日처럼 나눌 수 없으면 빈 문자열 */
    soundInWord(hit, index) {
      if (!hit.wordRange) return '';
      const at = hit.wordRange.start + [...hit.word].slice(0, index).join('').length;
      const unit = hit.units?.find((u) => u.start <= at && at < u.end);
      return unit?.chars?.[[...hit.sentence.slice(unit.start, at)].length] ?? '';
    }

    /** 부가 정보라 실패하면 null. 뜻은 번역기로 대신한다 */
    async kanjiInfo(hit, index) {
      if (!READING_LANGS.has(this.lang)) return null;
      try {
        return await chrome.runtime.sendMessage({ type: 'LL_KANJI', word: hit.word, at: index, lang: this.lang });
      } catch (e) {
        console.warn('[Lingo Lens] 한자 조회 실패', e);
        return null;
      }
    }

    /** 한자를 그대로 읽히면 다른 읽기가 나올 수 있어, 화면에 보인 읽기를 들려준다 */
    async speakKanji(hit, index) {
      const sound = this.soundInWord(hit, index);
      const info = sound ? null : await this.kanjiInfo(hit, index);
      this.speak(sound || (info?.on || info?.kun || '').split(' ')[0].replace('.', '') || [...hit.word][index]);
    }

    scheduleHide() {
      clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => {
        if (!this.ui.cardHovered) this.hide();
      }, HIDE_GRACE_MS);
    }

    /** 지금 카드에 딸린 일을 모두 멈춘다 */
    leaveCurrent() {
      clearTimeout(this.hideTimer);
      clearTimeout(this.partTimer);
      this.current?.pair?.close();
      this.current = null;
      this.part = null;
    }

    hide() {
      this.leaveCurrent();
      CSS.highlights?.delete(HIGHLIGHT);
      this.ui.hideCard();
    }

    // ── 카드 액션 ───────────────────────────────────────
    async save() {
      const c = this.current;
      if (!c) return;
      await LL.addWord({
        word: c.word,
        reading: c.reading ?? '',
        meaning: c.meaning ?? '',
        lang: this.lang,
        sentence: c.sentence ?? '',
        original: c.original ?? '',
        url: location.href,
        title: document.title,
      });
      if (this.current === c) this.ui.markSaved();
    }

    speak(text) {
      if (!text || !('speechSynthesis' in self)) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = this.lang;
      // ponytail: 이름 기반 휴리스틱(macOS 음성 이름 기준). 부족하면 popup에 음성 선택 설정을 추가한다.
      // 고품질(Premium > Enhanced) 우선, 기계음(Eloquence)·원격 음성은 다른 음성이 없을 때만. 동점이면 앞선 음성.
      const score = (v) =>
        !v.localService || /^(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/.test(v.name) ? 0
        : /premium|프리미엄/i.test(v.name) ? 3
        : /enhanced|고품질/i.test(v.name) ? 2
        : 1;
      const voice = speechSynthesis.getVoices()
        .filter((v) => LL.sameLang(v.lang, this.lang))
        .reduce((best, v) => (!best || score(v) > score(best) ? v : best), null);
      if (voice) u.voice = voice;
      speechSynthesis.speak(u);
    }
  }

  LL.WordLookup = WordLookup;
})();
