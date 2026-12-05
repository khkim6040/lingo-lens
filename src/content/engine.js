/*
 * 번역 엔진: Chrome 내장 Translator / LanguageDetector API (온디바이스, 무료, API 키 불필요)
 * - forward : 원문 → 학습 언어 (페이지 번역)
 * - backward: 학습 언어 → 모국어 (단어 뜻 조회)
 * 다른 엔진(DeepL 등)으로 바꾸려면 같은 인터페이스(init/translate/lookup/destroy)만 맞추면 된다.
 */
(() => {
  const LL = (globalThis.LL ??= {});

  class NeedUserGesture extends Error {
    constructor() {
      super(
        '처음 쓰는 사이트에서는 언어 모델 사용을 위해 페이지 안에서 직접 클릭이 필요합니다. ' +
          '우측 하단 訳 버튼(또는 Alt+Shift+T)을 눌러 주세요.',
      );
      this.name = 'NeedUserGesture';
    }
  }
  LL.NeedUserGesture = NeedUserGesture;

  const toGestureError = (e) => (e?.name === 'NotAllowedError' ? new NeedUserGesture() : e);

  async function createTranslator(sourceLanguage, targetLanguage, onProgress) {
    const options = { sourceLanguage, targetLanguage };
    const availability = await Translator.availability(options);
    if (availability === 'unavailable') {
      throw new Error(`이 기기에서는 ${sourceLanguage} → ${targetLanguage} 번역을 지원하지 않습니다.`);
    }
    try {
      // 'downloadable'이면 create()가 모델을 내려받는다. 이때 사용자 활성화(클릭/키 입력)가 필요하다.
      return await Translator.create({
        ...options,
        monitor(m) {
          m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded));
        },
      });
    } catch (e) {
      throw toGestureError(e);
    }
  }

  /** LanguageDetector → <html lang> 순으로 페이지 언어를 추정한다. */
  LL.detectPageLanguage = async () => {
    const sample = (document.body?.innerText || '').slice(0, 3000);
    if ('LanguageDetector' in self && sample.trim()) {
      let detector;
      try {
        detector = await LanguageDetector.create();
        const [top] = await detector.detect(sample);
        if (top && top.detectedLanguage !== 'und' && top.confidence >= 0.5) {
          return LL.normalizeLang(top.detectedLanguage);
        }
      } catch (e) {
        if (e?.name === 'NotAllowedError') throw new NeedUserGesture();
        console.warn('[Lingo Lens] 언어 감지 실패, <html lang>으로 대체합니다.', e);
      } finally {
        detector?.destroy?.();
      }
    }
    return LL.normalizeLang(document.documentElement.lang);
  };

  const NO_SPACE_LANGS = new Set(['ja', 'zh', 'zh-Hant', 'th']);
  const MAX_CHUNK = 900;
  const MAX_CACHE = 3000;

  /** 긴 텍스트는 문장 단위로 묶어서 잘라 번역한다 (번역은 인스턴스당 순차 실행이라 큰 요청이 뒤를 막음). */
  function* chunkBySentence(text, lang) {
    const segmenter = new Intl.Segmenter(lang, { granularity: 'sentence' });
    let buf = '';
    for (const { segment } of segmenter.segment(text)) {
      if (buf && buf.length + segment.length > MAX_CHUNK) {
        yield buf;
        buf = '';
      }
      buf += segment;
    }
    if (buf) yield buf;
  }

  const remember = (cache, key, value) => {
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    cache.set(key, value);
  };

  class Engine {
    static supported() {
      return 'Translator' in self;
    }

    constructor() {
      this.forward = null;
      this.backward = null;
      this.cache = new Map();
      this.lookupCache = new Map();
    }

    async init({ source, target, native, onProgress }) {
      Object.assign(this, { source, target, native });
      // 두 create()를 같은 틱에 시작해야 사용자 활성화 유효 시간 안에 들어간다.
      const results = await Promise.allSettled([
        LL.sameLang(source, target)
          ? null
          : createTranslator(source, target, (p) => onProgress?.('page', p)),
        LL.sameLang(target, native)
          ? null
          : createTranslator(target, native, (p) => onProgress?.('lookup', p)),
      ]);
      [this.forward, this.backward] = results.map((r) => (r.status === 'fulfilled' ? r.value : null));
      const failed = results.find((r) => r.status === 'rejected');
      if (failed) {
        this.destroy();
        throw failed.reason;
      }
    }

    async translate(text) {
      if (!this.forward) return text;
      const cached = this.cache.get(text);
      if (cached !== undefined) return cached;

      let out;
      if (text.length <= MAX_CHUNK) {
        out = await this.forward.translate(text);
      } else {
        const parts = [];
        for (const chunk of chunkBySentence(text, this.source)) {
          parts.push(await this.forward.translate(chunk));
        }
        out = parts.join(NO_SPACE_LANGS.has(this.target) ? '' : ' ');
      }
      remember(this.cache, text, out);
      return out;
    }

    /** 단어·구절을 모국어로. 학습 언어 == 모국어면 null */
    async lookup(text) {
      if (!this.backward) return null;
      const key = text.trim();
      const cached = this.lookupCache.get(key);
      if (cached !== undefined) return cached;
      const out = await this.backward.translate(key);
      remember(this.lookupCache, key, out);
      return out;
    }

    destroy() {
      this.forward?.destroy?.();
      this.backward?.destroy?.();
      this.forward = null;
      this.backward = null;
    }
  }

  LL.Engine = Engine;
})();
