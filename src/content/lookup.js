/*
 * 단어 뜻 보기.
 * DOM을 <span>으로 쪼개지 않고, 마우스 좌표 → caretPositionFromPoint → Intl.Segmenter로
 * 그 자리의 '단어'를 찾는다. 하이라이트는 CSS Custom Highlight API로 그려서 DOM을 건드리지 않는다.
 * Intl.Segmenter는 띄어쓰기가 없는 일본어·중국어도 사전 기반으로 단어를 나눠 준다.
 */
(() => {
  const LL = (globalThis.LL ??= {});

  const HIGHLIGHT = 'lingo-lens-hover';
  const HAS_LETTER = /\p{L}/u;
  const HAS_HAN = /\p{sc=Han}/u;
  const READING_LANGS = new Set(['ja', 'zh', 'zh-Hant']); // 글자만으로는 발음을 알 수 없는 언어
  const MAX_SELECTION = 80;
  const HIDE_GRACE_MS = 220;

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
      this.moveTimer = 0;
      this.hideTimer = 0;
      this.updateSettings(settings);
      // Chrome은 첫 getVoices()에 빈 배열을 주고 비동기로 채운다. 미리 불러 둬야 첫 발음부터 speak()가 음성을 고른다.
      self.speechSynthesis?.getVoices();

      this.onMove = this.onMove.bind(this);
      this.onMouseUp = this.onMouseUp.bind(this);
      this.onMouseDown = this.onMouseDown.bind(this);
      this.onKey = this.onKey.bind(this);
      this.onScroll = this.onScroll.bind(this);

      ui.onSave = () => this.save();
      ui.onSpeak = () => this.speak();
      ui.onCardLeave = () => this.current?.source === 'hover' && this.scheduleHide();
    }

    updateSettings(settings) {
      this.settings = settings;
      this.lang = settings.targetLang;
      this.wordSeg = new Intl.Segmenter(this.lang, { granularity: 'word' });
      this.sentenceSeg = new Intl.Segmenter(this.lang, { granularity: 'sentence' });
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
        const seg = segments.containing(i);
        if (!seg?.isWordLike || !HAS_LETTER.test(seg.segment)) continue;
        const range = document.createRange();
        range.setStart(node, seg.index);
        range.setEnd(node, seg.index + seg.segment.length);
        if (rangeContains(range, x, y)) return { node, range, word: seg.segment, start: seg.index };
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
      clearTimeout(this.hideTimer);
      this.current = hit;
      try {
        CSS.highlights?.set(HIGHLIGHT, new Highlight(hit.range));
      } catch {
        /* Highlight API 미지원 환경은 하이라이트만 생략 */
      }

      const text = hit.node.nodeValue || '';
      const seg = this.sentenceSeg.segment(text).containing(Math.min(hit.start, text.length - 1));
      const rawSentence = seg?.segment ?? text;
      const lead = rawSentence.length - rawSentence.trimStart().length;
      hit.sentence = rawSentence.trim();
      hit.original = this.getOriginal(hit.node);

      this.ui.showCard({
        word: hit.word,
        sentence: hit.sentence,
        wordIndex: seg ? hit.start - seg.index - lead : -1,
        original: hit.original,
        rect: hit.range.getBoundingClientRect(),
      });

      this.showReading(hit);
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

    /** 한자가 든 일본어·중국어 단어면 background에 읽기를 물어 카드에 붙인다. 부가 정보라 실패하면 생략한다. */
    async showReading(hit) {
      if (!READING_LANGS.has(this.lang) || !HAS_HAN.test(hit.word)) return;
      try {
        const reading = await chrome.runtime.sendMessage({ type: 'LL_READING', word: hit.word, lang: this.lang });
        if (this.current !== hit || !reading) return;
        hit.reading = reading;
        this.ui.setReading(reading);
      } catch (e) {
        console.warn('[Lingo Lens] 읽기 조회 실패', e);
      }
    }

    scheduleHide() {
      clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => {
        if (!this.ui.cardHovered) this.hide();
      }, HIDE_GRACE_MS);
    }

    hide() {
      clearTimeout(this.hideTimer);
      this.current = null;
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

    speak() {
      const c = this.current;
      if (!c || !('speechSynthesis' in self)) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(c.word);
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
