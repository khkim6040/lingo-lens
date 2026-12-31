/*
 * 페이지에 띄우는 UI (FAB 버튼 · 토스트 · 단어 카드).
 * Shadow DOM 안에 두어 페이지 CSS와 서로 간섭하지 않게 한다.
 */
(() => {
  const LL = (globalThis.LL ??= {});

  const STYLE = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, "Apple SD Gothic Neo", "Hiragino Sans", "Noto Sans CJK KR", sans-serif; }
    [hidden] { display: none !important; }

    .fab {
      position: fixed; right: 18px; bottom: 18px; min-width: 42px; height: 42px; padding: 0 12px;
      border: none; border-radius: 21px; cursor: pointer; background: #1f2937; color: #fff;
      font-size: 16px; font-weight: 700; box-shadow: 0 4px 14px rgba(0,0,0,.25); opacity: .85;
      transition: transform .15s, opacity .15s, background .15s;
    }
    .fab:hover { opacity: 1; transform: translateY(-1px); }
    .fab[data-state="active"] { background: #4f46e5; }
    .fab[data-state="starting"] { background: #6b7280; font-size: 12px; cursor: progress; }
    .fab.pulse { animation: pulse 1s ease-in-out 4; opacity: 1; }
    @keyframes pulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(79,70,229,.75); }
      50% { box-shadow: 0 0 0 14px rgba(79,70,229,0); }
    }

    .toast {
      position: fixed; right: 18px; bottom: 70px; max-width: 320px; padding: 10px 12px; border-radius: 10px;
      background: #111827; color: #f9fafb; font-size: 13px; line-height: 1.5; box-shadow: 0 6px 20px rgba(0,0,0,.3);
    }

    .card {
      position: fixed; left: 0; top: 0; width: max-content; min-width: 200px; max-width: 340px;
      padding: 10px 12px; border-radius: 12px; background: #111827; color: #f3f4f6;
      font-size: 13px; line-height: 1.5; box-shadow: 0 10px 30px rgba(0,0,0,.35);
    }
    .head { display: flex; align-items: center; gap: 8px; }
    .word { font-size: 18px; font-weight: 700; color: #fff; word-break: break-word; }
    .k { cursor: pointer; border-radius: 3px; text-decoration: underline dotted #6b7280 1px; text-underline-offset: 4px; }
    .k.on { background: #4f46e5; box-shadow: 0 0 0 1px #4f46e5; text-decoration: none; }
    .reading { font-size: 13px; color: #9ca3af; word-break: break-word; }
    .speak {
      margin-left: auto; border: none; background: transparent; color: #9ca3af; cursor: pointer;
      font-size: 15px; padding: 2px 6px; border-radius: 6px;
    }
    .speak:hover { background: #1f2937; color: #fff; }
    .meaning { margin-top: 2px; font-size: 15px; color: #fcd34d; word-break: break-word; }
    .meaning.loading { color: #6b7280; }
    .label { margin-top: 8px; font-size: 10px; letter-spacing: .06em; color: #6b7280; }
    .more .label { cursor: pointer; }
    .more .label::after { content: ' ▾'; }
    .more.expanded .label::after { content: ' ▴'; }
    .text {
      font-size: 12.5px; color: #d1d5db; overflow: hidden;
      display: -webkit-box; -webkit-line-clamp: 6; -webkit-box-orient: vertical;
    }
    .more .text { cursor: pointer; }
    .expanded .text { -webkit-line-clamp: unset; }
    .rest { color: #6b7280; }
    .original-box:not(.expanded) .rest { display: none; }
    /* 표시는 폭을 바꾸지 않는다. 바꾸면 줄바꿈이 달라져 마우스 밑의 단어가 움직인다 */
    mark { background: rgba(252,211,77,.22); color: #fde68a; border-radius: 3px; box-shadow: 0 0 0 1px rgba(252,211,77,.22); }
    .w { cursor: pointer; border-radius: 3px; }
    .w.on, mark.on { background: #4f46e5; color: #fff; box-shadow: 0 0 0 1px #4f46e5; }
    .w.on mark { background: none; color: inherit; box-shadow: none; }

    /* 카드 안 단어·한자의 풀이. 윗줄 단어로 옮겨 가는 마우스를 막지 않도록 클릭·호버를 통과시킨다 */
    .tip {
      position: fixed; left: 0; top: 0; width: max-content; max-width: 260px; padding: 5px 9px; border-radius: 8px;
      background: #f9fafb; color: #111827; font-size: 13px; line-height: 1.4; box-shadow: 0 4px 14px rgba(0,0,0,.45);
      pointer-events: none; word-break: break-word;
    }
    .tip-reading { color: #4f46e5; margin-right: 6px; }
    .tip-reading:empty { display: none; }
    .tip-meaning { font-weight: 700; }
    .tip-meaning.loading { font-weight: 400; color: #6b7280; }
    .tip-hint { margin-left: 8px; font-size: 10px; color: #6b7280; white-space: nowrap; }
    .tip-detail { margin-top: 2px; font-size: 12px; color: #374151; white-space: pre-wrap; }
    .tip-detail:empty { display: none; }
    .actions { margin-top: 10px; display: flex; justify-content: flex-end; }
    .save {
      border: 1px solid #374151; background: #1f2937; color: #e5e7eb; border-radius: 8px;
      padding: 4px 10px; font-size: 12px; cursor: pointer;
    }
    .save:hover { border-color: #6366f1; }
    .save[disabled] { color: #a5b4fc; border-color: #4f46e5; cursor: default; }
  `;

  const TEMPLATE = `
    <style>${STYLE}</style>
    <div class="toast" role="status" hidden></div>
    <button class="fab" data-state="idle" title="${LL.t('fabTitle', LL.hotkeyLabel(LL.DEFAULTS.hotkey))}">訳</button>
    <div class="card" role="dialog" hidden>
      <div class="head">
        <span class="word"></span>
        <span class="reading"></span>
        <button class="speak" title="${LL.t('speakTitle')}">🔊</button>
      </div>
      <div class="meaning"></div>
      <div class="sentence-box">
        <div class="label" title="${LL.t('expandTitle')}">${LL.t('labelSentence')}</div>
        <div class="text sentence"></div>
      </div>
      <div class="original-box">
        <div class="label" title="${LL.t('expandTitle')}">${LL.t('labelOriginal')}</div>
        <div class="text original"></div>
      </div>
      <div class="actions"><button class="save">${LL.t('saveWord')}</button></div>
      <div class="tip" role="tooltip" hidden>
        <span class="tip-reading"></span><span class="tip-meaning"></span><span class="tip-hint">${LL.t('tipSpeak')}</span>
        <div class="tip-detail"></div>
      </div>
    </div>
  `;

  const FAB_LABEL = '訳';

  /** text[from, to)를 노드로. ranges와 겹치는 부분은 <mark class=className>으로 감싼다 */
  function marked(text, from, to, ranges, className = '') {
    const nodes = [];
    let at = from;
    for (const { start, end } of ranges) {
      const a = Math.max(start, at);
      const b = Math.min(end, to);
      if (a >= b) continue;
      const mark = document.createElement('mark');
      mark.className = className;
      mark.textContent = text.slice(a, b);
      nodes.push(text.slice(at, a), mark);
      at = b;
    }
    nodes.push(text.slice(at, to));
    return nodes.filter((n) => n !== '');
  }

  function span(className, ...children) {
    const el = document.createElement('span');
    el.className = className;
    el.append(...children);
    return el;
  }

  class UI {
    constructor() {
      this.host = document.createElement('lingo-lens-root');
      this.host.setAttribute('translate', 'no');
      this.host.style.cssText =
        'all: initial; position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 2147483647;';
      this.root = this.host.attachShadow({ mode: 'open' });
      this.root.innerHTML = TEMPLATE;

      const q = (s) => this.root.querySelector(s);
      this.fab = q('.fab');
      this.toastEl = q('.toast');
      this.card = q('.card');
      this.wordEl = q('.word');
      this.readingEl = q('.reading');
      this.meaningEl = q('.meaning');
      this.sentenceBox = q('.sentence-box');
      this.sentenceEl = q('.sentence');
      this.originalBox = q('.original-box');
      this.originalEl = q('.original');
      this.saveBtn = q('.save');
      this.tip = q('.tip');
      this.tipReading = q('.tip-reading');
      this.tipMeaning = q('.tip-meaning');
      this.tipDetail = q('.tip-detail');

      // 콜백 (lookup / main에서 채움)
      this.onFabClick = null;
      this.onSave = null;
      this.onSpeak = null;
      this.onCardLeave = null;
      // 카드 안에서 풀이를 볼 수 있는 조각에 마우스가 들고 날 때. kind: 'word'(문장 속 단어) | 'kanji'(제목 단어의 한자)
      this.onPartEnter = null; // (kind, index, y)
      this.onPartLeave = null;
      this.onPartClick = null; // (kind, index)

      this.cardHovered = false;
      this.lastRect = null;
      this.view = null; // 지금 카드에 그린 문장·원문
      this.tipAnchor = null; // 풀이를 띄운 단어 <span>과 마우스가 있던 줄
      this.toastTimer = 0;

      this.fab.addEventListener('click', () => this.onFabClick?.());
      this.saveBtn.addEventListener('click', () => this.onSave?.());
      q('.speak').addEventListener('click', () => this.onSpeak?.());
      const partAt = (e) => e.target.closest?.('.w, .k');
      for (const box of [this.sentenceBox, this.originalBox]) {
        box.addEventListener('click', (e) => {
          if (partAt(e)) return; // 단어를 누르면 발음을 들려준다
          box.classList.toggle('expanded');
          this.reposition();
        });
      }
      for (const [el, kind] of [[this.sentenceEl, 'word'], [this.wordEl, 'kanji']]) {
        el.addEventListener('mouseover', (e) => {
          const part = partAt(e);
          if (part) this.onPartEnter?.(kind, Number(part.dataset.i), e.clientY);
          else this.onPartLeave?.();
        });
        el.addEventListener('mouseleave', () => this.onPartLeave?.());
        el.addEventListener('click', (e) => {
          const part = partAt(e);
          if (part) this.onPartClick?.(kind, Number(part.dataset.i));
        });
      }
      this.card.addEventListener('mouseenter', () => (this.cardHovered = true));
      this.card.addEventListener('mouseleave', () => {
        this.cardHovered = false;
        this.onCardLeave?.();
      });

      (document.documentElement || document.body).appendChild(this.host);
    }

    isFromUI(event) {
      return event.composedPath().includes(this.host);
    }

    // ── FAB ─────────────────────────────────────────────
    setHotkeyLabel(label) {
      this.fab.title = LL.t('fabTitle', label);
    }

    setFabVisible(visible) {
      this.fab.hidden = !visible;
    }

    setFabState(state) {
      this.fab.dataset.state = state;
      this.fab.textContent = state === 'starting' ? '…' : FAB_LABEL;
    }

    setFabLabel(text) {
      this.fab.textContent = text || FAB_LABEL;
    }

    pulseFab() {
      this.fab.classList.remove('pulse');
      void this.fab.offsetWidth; // 애니메이션 재시작
      this.fab.classList.add('pulse');
    }

    // ── 토스트 ──────────────────────────────────────────
    toast(message, { duration = 4500, pulse = false } = {}) {
      clearTimeout(this.toastTimer);
      this.toastEl.textContent = message;
      this.toastEl.hidden = false;
      if (pulse) this.pulseFab();
      this.toastTimer = setTimeout(() => (this.toastEl.hidden = true), duration);
    }

    // ── 단어 카드 ───────────────────────────────────────
    get cardVisible() {
      return !this.card.hidden;
    }

    /**
     * @param {object} o
     * @param {{start:number,end:number}|null} o.wordRange      문장 안에서 이 단어의 자리
     * @param {{start:number,end:number}|null} o.originalRange  원문 중 이 문장에 해당하는 부분. 나머지는 접어 둔다
     */
    showCard({ word, sentence, wordRange, original, originalRange, rect }) {
      this.hideTip();
      this.view = { sentence, wordRange, units: [], original, originalRange };
      this.renderWord(word);
      this.readingEl.textContent = '';
      this.setMeaning(null);
      this.renderSentence();
      this.sentenceBox.hidden = !sentence || sentence === word;
      this.markOriginal([]);
      this.originalBox.hidden = !original;
      this.sentenceBox.classList.remove('expanded');
      this.originalBox.classList.remove('expanded');
      this.saveBtn.disabled = false;
      this.saveBtn.textContent = LL.t('saveWord');
      this.lastRect = rect;
      this.card.hidden = false;
      this.reposition();
    }

    setMeaning(text) {
      this.meaningEl.textContent = text ?? LL.t('meaningLoading');
      this.meaningEl.classList.toggle('loading', text == null);
      this.reposition();
    }

    /** 한자 읽기(히라가나·병음). 단어 오른쪽에 붙는다 */
    setReading(text) {
      this.readingEl.textContent = text;
      this.reposition();
    }

    markSaved() {
      this.saveBtn.disabled = true;
      this.saveBtn.textContent = LL.t('saved');
    }

    hideCard() {
      this.hideTip();
      this.card.hidden = true;
      this.cardHovered = false;
      this.lastRect = null;
    }

    /** 제목 단어의 한자는 한 글자씩 호버할 수 있다. 번호는 단어 안에서 몇 번째 글자인지 */
    renderWord(word) {
      this.wordEl.replaceChildren(
        ...[...word].map((ch, i) => {
          if (!/\p{sc=Han}/u.test(ch)) return ch;
          const el = span('k', ch);
          el.dataset.i = i;
          return el;
        }),
      );
    }

    /** 문장을 단어별로 호버할 수 있게 나눈다 */
    setWords(units) {
      this.view.units = units;
      this.renderSentence();
    }

    renderSentence() {
      const { sentence, wordRange, units } = this.view;
      const text = sentence || '';
      const ranges = wordRange ? [wordRange] : [];
      const nodes = [];
      let at = 0;
      units.forEach(({ start, end }, i) => {
        const word = span('w', ...marked(text, start, end, ranges));
        word.dataset.i = i;
        nodes.push(...marked(text, at, start, ranges), word);
        at = end;
      });
      this.sentenceEl.replaceChildren(...nodes, ...marked(text, at, text.length, ranges));
    }

    /** 원문에서 짝이 되는 자리에 블록을 친다. inner: 카드 안에서 호버한 단어의 짝(풀이와 같은 색) */
    markOriginal(ranges, { inner = false } = {}) {
      const { original, originalRange } = this.view;
      const text = original || '';
      const { start, end } = originalRange ?? { start: 0, end: text.length };
      const shifted = ranges.map((r) => ({ start: start + r.start, end: start + r.end }));
      this.originalEl.replaceChildren(
        ...(start > 0 ? [span('rest', text.slice(0, start))] : []),
        ...marked(text, start, end, shifted, inner ? 'on' : ''),
        ...(end < text.length ? [span('rest', text.slice(end))] : []),
      );
    }

    // ── 카드 안 단어·한자 풀이 ───────────────────────────
    showTip(kind, index, { reading, y }) {
      this.hideTip();
      const box = kind === 'kanji' ? this.wordEl : this.sentenceEl;
      const el = box.querySelector(`[data-i="${index}"]`);
      if (!el) return;
      el.classList.add('on');
      this.tipAnchor = { el, y };
      this.tip.hidden = false;
      this.setTip({ reading, meaning: null, detail: '' });
    }

    /** detail: 한자의 음독·훈독 목록 */
    setTip({ reading, meaning, detail }) {
      if (reading !== undefined) this.tipReading.textContent = reading;
      if (detail !== undefined) this.tipDetail.textContent = detail;
      if (meaning !== undefined) {
        this.tipMeaning.textContent = meaning ?? LL.t('meaningLoading');
        this.tipMeaning.classList.toggle('loading', meaning === null);
      }
      this.placeTip();
    }

    hideTip() {
      this.tipAnchor?.el.classList.remove('on');
      this.tipAnchor = null;
      this.tip.hidden = true;
    }

    /** 단어 바로 위에, 화면 위쪽이 모자라면 아래에. 두 줄에 걸친 단어는 마우스가 있는 줄에 맞춘다 */
    placeTip() {
      if (!this.tipAnchor) return;
      const { el, y } = this.tipAnchor;
      const rects = [...el.getClientRects()];
      const rect = rects.find((r) => y >= r.top && y <= r.bottom) ?? rects[0];
      if (!rect) return;
      const gap = 5;
      const margin = 8;
      const { width, height } = this.tip.getBoundingClientRect();
      const top = rect.top - gap - height;
      this.tip.style.left = `${Math.max(margin, Math.min(rect.left, innerWidth - width - margin))}px`;
      this.tip.style.top = `${top > margin ? top : rect.bottom + gap}px`;
    }

    /** 단어 아래에 띄우고, 공간이 없으면 위로. 좌우는 화면 안으로 clamp */
    reposition() {
      const rect = this.lastRect;
      if (!rect || this.card.hidden) return;
      for (const [box, el] of [[this.sentenceBox, this.sentenceEl], [this.originalBox, this.originalEl]]) {
        const folded = el.scrollHeight > el.clientHeight + 1 || !!el.querySelector('.rest');
        box.classList.toggle('more', folded || box.classList.contains('expanded'));
      }
      const margin = 8;
      const { width, height } = this.card.getBoundingClientRect();
      let top = rect.bottom + margin;
      if (top + height > innerHeight - margin && rect.top - margin - height > margin) {
        top = rect.top - margin - height;
      }
      const left = Math.min(Math.max(margin, rect.left), innerWidth - width - margin);
      this.card.style.left = `${Math.max(margin, left)}px`;
      this.card.style.top = `${Math.max(margin, top)}px`;
      this.placeTip();
    }
  }

  LL.UI = UI;
})();
