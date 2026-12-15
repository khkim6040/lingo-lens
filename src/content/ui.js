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
    .reading { font-size: 13px; color: #9ca3af; word-break: break-word; }
    .speak {
      margin-left: auto; border: none; background: transparent; color: #9ca3af; cursor: pointer;
      font-size: 15px; padding: 2px 6px; border-radius: 6px;
    }
    .speak:hover { background: #1f2937; color: #fff; }
    .meaning { margin-top: 2px; font-size: 15px; color: #fcd34d; word-break: break-word; }
    .meaning.loading { color: #6b7280; }
    .label { margin-top: 8px; font-size: 10px; letter-spacing: .06em; color: #6b7280; }
    .text {
      font-size: 12.5px; color: #d1d5db; cursor: pointer; overflow: hidden;
      display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
    }
    .text.expanded { -webkit-line-clamp: unset; }
    mark { background: rgba(252,211,77,.22); color: #fde68a; border-radius: 3px; padding: 0 1px; }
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
        <div class="label">${LL.t('labelSentence')}</div>
        <div class="text sentence" title="${LL.t('expandTitle')}"></div>
      </div>
      <div class="original-box">
        <div class="label">${LL.t('labelOriginal')}</div>
        <div class="text original" title="${LL.t('expandTitle')}"></div>
      </div>
      <div class="actions"><button class="save">${LL.t('saveWord')}</button></div>
    </div>
  `;

  const FAB_LABEL = '訳';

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

      // 콜백 (lookup / main에서 채움)
      this.onFabClick = null;
      this.onSave = null;
      this.onSpeak = null;
      this.onCardLeave = null;

      this.cardHovered = false;
      this.lastRect = null;
      this.toastTimer = 0;

      this.fab.addEventListener('click', () => this.onFabClick?.());
      this.saveBtn.addEventListener('click', () => this.onSave?.());
      q('.speak').addEventListener('click', () => this.onSpeak?.());
      for (const el of [this.sentenceEl, this.originalEl]) {
        el.addEventListener('click', () => {
          el.classList.toggle('expanded');
          this.reposition();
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

    showCard({ word, sentence, wordIndex, original, rect }) {
      this.wordEl.textContent = word;
      this.readingEl.textContent = '';
      this.setMeaning(null);
      this.renderSentence(sentence, word, wordIndex);
      this.sentenceBox.hidden = !sentence || sentence === word;
      this.originalEl.textContent = original || '';
      this.originalBox.hidden = !original;
      this.sentenceEl.classList.remove('expanded');
      this.originalEl.classList.remove('expanded');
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
      this.card.hidden = true;
      this.cardHovered = false;
      this.lastRect = null;
    }

    renderSentence(sentence, word, wordIndex) {
      this.sentenceEl.replaceChildren();
      if (!sentence) return;
      const i = wordIndex >= 0 && sentence.startsWith(word, wordIndex) ? wordIndex : sentence.indexOf(word);
      if (i < 0) {
        this.sentenceEl.textContent = sentence;
        return;
      }
      const mark = document.createElement('mark');
      mark.textContent = word;
      this.sentenceEl.append(sentence.slice(0, i), mark, sentence.slice(i + word.length));
    }

    /** 단어 아래에 띄우고, 공간이 없으면 위로. 좌우는 화면 안으로 clamp */
    reposition() {
      const rect = this.lastRect;
      if (!rect || this.card.hidden) return;
      const margin = 8;
      const { width, height } = this.card.getBoundingClientRect();
      let top = rect.bottom + margin;
      if (top + height > innerHeight - margin && rect.top - margin - height > margin) {
        top = rect.top - margin - height;
      }
      const left = Math.min(Math.max(margin, rect.left), innerWidth - width - margin);
      this.card.style.left = `${Math.max(margin, left)}px`;
      this.card.style.top = `${Math.max(margin, top)}px`;
    }
  }

  LL.UI = UI;
})();
