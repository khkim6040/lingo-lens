// 테스트 전용: Chrome 내장 AI(Translator/LanguageDetector)를 isolated world에 흉내낸다.
// 실제 Chrome처럼 '이 사이트에서 아직 create() 안 한 언어쌍'은 downloadable로 보고하고,
// 그때 create()는 사용자 활성화가 없으면 NotAllowedError를 던진다. 생성 여부는 Chrome처럼 사이트(origin)별로 남는다.
(() => {
  const CREATED = '__llMockCreated';
  const created = new Set(JSON.parse(localStorage.getItem(CREATED) || '[]'));
  const KO_JA = {
    '오늘의 날씨': '今日の天気',
    '오늘은 날씨가 정말 좋습니다.': '今日は天気が本当に良いです。',
    '저는 공원에서 친구와 산책했습니다.': '私は公園で友達と散歩しました。',
    '자세한 내용은': '詳しくは',
    '여기': 'こちら',
    '를 확인하세요.': 'をご確認ください。',
    '아주 아래에 있는 문장입니다.': 'ずっと下にある文です。',
    '동적으로 추가된 문장입니다.': '動的に追加された文です。',
    '비가 그쳤습니다. 우리는 다시 걸었습니다.': '雨が止みました。私たちは再び歩きました。',
    '봄에는 한강을 따라 벚꽃이 피고, 가을에는 단풍이 아름답습니다.': '春には漢江沿いに桜が咲き、秋には紅葉が美しいです。',
    '친구 둘이서 4시에 만났습니다.': '友達と二人で4時に会いました。',
    // 어절 단독 번역 (원문 짝 찾기용)
    '저는': '私は',
    '좋습니다': '良いです',
    '우리는': '私たちは',
    '다시': '再び',
  };
  const JA_KO = { 今日: '오늘', 天気: '날씨', 本当に: '정말로', 良い: '좋다', 公園: '공원', 友達: '친구', 散歩: '산책', 私: '나', こちら: '이쪽', 猫: '고양이', 窓: '창문', 歩きました: '걸었습니다', 桜: '벚꽃', 紅葉: '단풍', 美しいです: '아름답습니다', '4時': '4시', 二人: '둘' };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = (o) => `${o.sourceLanguage}>${o.targetLanguage}`;
  globalThis.__mockCalls = [];

  class MockTranslator {
    static async availability(o) { return created.has(key(o)) ? 'available' : 'downloadable'; }
    static async create(o) {
      if (!created.has(key(o)) && !navigator.userActivation.isActive) {
        throw new DOMException('Requires a user gesture when availability is "downloadable"', 'NotAllowedError');
      }
      const m = new EventTarget();
      o.monitor?.(m);
      for (const loaded of [0, 0.5, 1]) { await sleep(20); m.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded })); }
      created.add(key(o));
      localStorage.setItem(CREATED, JSON.stringify([...created]));
      return new MockTranslator(o);
    }
    constructor(o) { this.o = o; }
    async translate(text) {
      __mockCalls.push([key(this.o), text]);
      await sleep(10);
      const demo = globalThis.__llDemoDict?.[key(this.o)]?.[text]; // store/demo/dict.js (스크린샷 전용)
      if (demo) return demo;
      if (this.o.targetLanguage === 'ja') return KO_JA[text] ?? `[ja]${text}`;
      return JA_KO[text] ?? `뜻:${text}`;
    }
    destroy() {}
  }
  class MockDetector {
    static async create() { return new MockDetector(); }
    async detect(t) {
      if (/[가-힣]/.test(t)) return [{ detectedLanguage: 'ko', confidence: 0.97 }];
      if (/[぀-ヿ]/.test(t)) return [{ detectedLanguage: 'ja', confidence: 0.95 }];
      return [{ detectedLanguage: 'en', confidence: 0.9 }];
    }
    destroy() {}
  }
  globalThis.Translator = MockTranslator;
  globalThis.LanguageDetector = MockDetector;
})();
