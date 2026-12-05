/*
 * 페이지 번역: 텍스트 노드 단위로 nodeValue만 바꾼다 (링크·레이아웃·이벤트 핸들러 보존).
 * - 화면 근처(IntersectionObserver)에 들어온 요소부터 지연 번역 → 긴 페이지도 빠르게 시작
 * - MutationObserver로 SPA/무한 스크롤의 새 텍스트도 번역
 * - 원문은 Map에 보관 → 복원 & 툴팁의 '원문' 표시에 사용
 */
(() => {
  const LL = (globalThis.LL ??= {});

  const SKIP_SELECTOR = [
    'script', 'style', 'noscript', 'template', 'code', 'pre', 'kbd', 'samp', 'var',
    'textarea', 'input', 'select', 'option', 'svg', 'math', 'canvas',
    '[translate="no"]', '.notranslate', 'lingo-lens-root',
  ].join(',');
  const HAS_LETTER = /\p{L}/u;

  // 원문이 고유 문자를 쓰는 언어면, 그 문자가 없는 조각(파일명·영어 UI·사람 이름 등)은 번역하지 않는다.
  // 라틴 문자 언어는 구분할 수 없어 거르지 않는다.
  const HAN = '\\p{Script=Han}';
  const CYRILLIC = '\\p{Script=Cyrillic}';
  const DEVANAGARI = '\\p{Script=Devanagari}';
  const SOURCE_SCRIPT = {
    ko: '\\p{Script=Hangul}',
    ja: `\\p{Script=Hiragana}|\\p{Script=Katakana}|${HAN}`,
    zh: HAN,
    'zh-Hant': HAN,
    ru: CYRILLIC,
    bg: CYRILLIC,
    uk: CYRILLIC,
    th: '\\p{Script=Thai}',
    ar: '\\p{Script=Arabic}',
    he: '\\p{Script=Hebrew}',
    el: '\\p{Script=Greek}',
    hi: DEVANAGARI,
    mr: DEVANAGARI,
    bn: '\\p{Script=Bengali}',
    kn: '\\p{Script=Kannada}',
    ta: '\\p{Script=Tamil}',
    te: '\\p{Script=Telugu}',
  };

  /** 학습 대상이 될 수 있는 텍스트 노드인지 (코드·입력창·translate="no" 등 제외) */
  LL.isReadableText = (node) => {
    if (node?.nodeType !== Node.TEXT_NODE || !HAS_LETTER.test(node.nodeValue)) return false;
    const parent = node.parentElement;
    return !!parent && !parent.isContentEditable && !parent.closest(SKIP_SELECTOR);
  };

  class PageTranslator {
    constructor(engine, { onProgress } = {}) {
      this.engine = engine;
      const script = SOURCE_SCRIPT[engine.source];
      this.sourceScript = script ? new RegExp(script, 'u') : null;
      this.onProgress = onProgress;
      this.originals = new Map(); // Text → 원문
      this.applied = new WeakMap(); // Text → 우리가 써 넣은 번역문
      this.pending = new Map(); // Element → Set<Text> (아직 화면 밖)
      this.queue = [];
      this.running = false;
      this.active = false;
      this.queued = 0;
      this.done = 0;

      this.io = new IntersectionObserver((entries) => this.onIntersect(entries), {
        rootMargin: '600px 0px',
      });
      this.mo = new MutationObserver((records) => this.onMutations(records));
    }

    start(root = document.body) {
      this.active = true;
      this.collect(root);
      this.mo.observe(document.body, { childList: true, characterData: true, subtree: true });
    }

    isTranslated(node) {
      return this.originals.has(node) && node.nodeValue === this.applied.get(node);
    }

    getOriginal(node) {
      return this.originals.get(node)?.trim() || null;
    }

    collect(root) {
      if (!root) return;
      if (root.nodeType === Node.TEXT_NODE) {
        this.addPending(root);
        return;
      }
      if (root.nodeType !== Node.ELEMENT_NODE) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (LL.isReadableText(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
      });
      for (let n = walker.nextNode(); n; n = walker.nextNode()) this.addPending(n);
    }

    addPending(node) {
      if (this.originals.has(node) || !LL.isReadableText(node)) return;
      if (this.sourceScript && !this.sourceScript.test(node.nodeValue)) return;
      const el = node.parentElement;
      let set = this.pending.get(el);
      if (!set) {
        set = new Set();
        this.pending.set(el, set);
        this.io.observe(el);
      }
      set.add(node);
    }

    onIntersect(entries) {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target;
        this.io.unobserve(el);
        const set = this.pending.get(el);
        this.pending.delete(el);
        if (!set) continue;
        for (const node of set) this.queue.push(node);
        this.queued += set.size;
      }
      this.pump();
    }

    onMutations(records) {
      if (!this.active) return;
      for (const r of records) {
        if (r.type === 'characterData') {
          const node = r.target;
          // 우리가 쓴 값이면 무시, 페이지가 텍스트를 바꿨으면 다시 번역
          if (this.originals.has(node) && node.nodeValue !== this.applied.get(node)) {
            this.originals.delete(node);
            this.addPending(node);
          } else if (!this.originals.has(node)) {
            this.addPending(node);
          }
        } else {
          for (const added of r.addedNodes) this.collect(added);
        }
      }
    }

    async pump() {
      if (this.running) return;
      this.running = true;
      try {
        while (this.active && this.queue.length) {
          const node = this.queue.shift();
          if (node.isConnected && !this.originals.has(node)) await this.translateNode(node);
          this.done++;
          this.onProgress?.(this.done, this.queued);
        }
      } finally {
        this.running = false;
      }
    }

    async translateNode(node) {
      const original = node.nodeValue;
      const [, lead, core, trail] = original.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (!core) return;
      let translated;
      try {
        translated = await this.engine.translate(core);
      } catch (e) {
        console.warn('[Lingo Lens] 번역 실패:', core.slice(0, 40), e);
        return;
      }
      // 번역하는 사이 꺼졌거나 페이지가 텍스트를 바꿨으면 버린다
      if (!this.active || node.nodeValue !== original) return;
      const out = lead + translated + trail;
      this.originals.set(node, original);
      this.applied.set(node, out);
      node.nodeValue = out;
    }

    restore() {
      this.active = false;
      this.io.disconnect();
      this.mo.disconnect();
      this.queue.length = 0;
      this.pending.clear();
      for (const [node, original] of this.originals) {
        if (node.isConnected && node.nodeValue === this.applied.get(node)) node.nodeValue = original;
      }
      this.originals.clear();
    }
  }

  LL.PageTranslator = PageTranslator;
})();
