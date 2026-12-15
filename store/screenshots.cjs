// 웹 스토어용 스크린샷(1280×800)과 작은 프로모션 타일(440×280)을 ko·en으로 만든다.
// 실행: npm run store:shots → store/out/<locale>/
// 번역은 test/mock-ai.js + store/demo/dict.js(데모 문장 사전)로 흉내낸다.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, buildTestExtension, centerOf } = require('../test/harness.cjs');

const DEMO = path.join(__dirname, 'demo');
const ICON = `data:image/png;base64,${fs.readFileSync(path.join(ROOT, 'icons/icon128.png')).toString('base64')}`;
const BRAND = '#4f46e5';

const COPY = {
  ko: {
    article: 'article-ko.html',
    popupTitle: '저장한 단어는 단어장에 모입니다',
    popupSub: 'CSV로 내보내 Anki에서 복습할 수 있습니다.',
    settingsTitle: '39개 언어, 자동 번역',
    settingsSub: '배울 언어와 모국어를 고르고, 페이지를 열자마자 번역되게 할 수 있습니다.',
    tagline: '읽으면서 배우는 외국어',
    taglineSub: '번역된 페이지의 단어에 마우스만 올리세요',
  },
  en: {
    article: 'article-en.html',
    popupTitle: 'Saved words go to your wordbook',
    popupSub: 'Export them to CSV and review in Anki.',
    settingsTitle: '39 languages, auto-translate',
    settingsSub: 'Pick the language you learn and your own, and have pages translated as soon as they open.',
    tagline: 'Learn a language by reading the web',
    taglineSub: 'Hover over any word to see its meaning',
  },
};

const font = `font-family: system-ui, -apple-system, 'Apple SD Gothic Neo', 'Hiragino Sans', sans-serif;`;
// 스토어 이미지에 localhost:포트가 찍히지 않도록 가짜 HTTPS 도메인으로 데모 페이지를 내준다(보안 컨텍스트도 충족)
const SITES = { 'seoul-walker.example': 'article', 'tokyo-daily.example': 'news-ja.html' };

async function hoverAndWait(page, selector, needle) {
  const pt = await centerOf(page, selector, needle);
  await page.mouse.move(pt.x, pt.y, { steps: 4 });
  await page.locator('lingo-lens-root .card').waitFor({ state: 'visible' });
  await page.waitForFunction(() => {
    const root = document.querySelector('lingo-lens-root').shadowRoot;
    // 데모에서 올려 보는 단어는 모두 한자가 있어 읽기가 붙는다(첫 요청은 사전 로드 때문에 뜻보다 늦다)
    return !root.querySelector('.meaning').classList.contains('loading') && root.querySelector('.reading').textContent;
  });
}

/** 팝업 캡처를 캡션과 함께 보라색 배경에 배치해 1280×800으로 저장 */
async function framed(frame, title, sub, png, file) {
  await frame.setContent(`
    <body style="margin:0;width:1280px;height:800px;display:flex;align-items:center;gap:72px;padding:0 110px;box-sizing:border-box;
      background:linear-gradient(135deg, ${BRAND}, #7c3aed);color:#fff;word-break:keep-all;${font}">
      <div style="flex:1">
        <div style="font-size:46px;font-weight:800;line-height:1.3">${title}</div>
        <div style="font-size:24px;opacity:.85;margin-top:18px;line-height:1.5">${sub}</div>
      </div>
      <img src="data:image/png;base64,${png.toString('base64')}" style="border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,.35)">
    </body>`);
  await frame.screenshot({ path: file });
}

async function shoot(locale) {
  const c = COPY[locale];
  const out = path.join(__dirname, 'out', locale);
  fs.mkdirSync(out, { recursive: true });
  const ext = buildTestExtension({ locale, before: [path.join(DEMO, 'dict.js')] });
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  await ctx.route(/^https:\/\/[^/]+\.example\//, (route) => {
    const file = SITES[new URL(route.request().url()).host];
    route.fulfill({ contentType: 'text/html; charset=utf-8', path: path.join(DEMO, file === 'article' ? c.article : file) });
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((native) => chrome.storage.sync.set({ nativeLang: native, targetLang: 'ja' }), locale);
  const save = (page) => page.locator('lingo-lens-root .save').click();

  // 1. 모국어 기사 → 일본어로 번역 + 단어 카드
  const page = await ctx.newPage();
  await page.goto('https://seoul-walker.example/weekend-walks');
  await page.locator('lingo-lens-root .fab').click();
  await page.waitForFunction(() => document.querySelector('#p4').textContent.includes('カフェ'));
  await page.locator('lingo-lens-root .toast').waitFor({ state: 'hidden', timeout: 8000 });
  await hoverAndWait(page, '#p2', '紅葉');
  await save(page);
  await page.mouse.move(1200, 780);
  await page.locator('lingo-lens-root .card').waitFor({ state: 'hidden' });
  await hoverAndWait(page, '#p2', '桜');
  await page.screenshot({ path: `${out}/1-translate.png` });
  await save(page);

  // 2. 이미 일본어인 페이지 → 읽기 모드(토스트 포함) + 단어 카드
  const ja = await ctx.newPage();
  await ja.goto('https://tokyo-daily.example/news/library');
  await ja.locator('lingo-lens-root .fab').click();
  await ja.locator('lingo-lens-root .toast').waitFor({ state: 'visible' });
  await hoverAndWait(ja, '#p1', '図書館');
  await ja.screenshot({ path: `${out}/2-reading-mode.png` });
  await save(ja);

  // 3. 팝업(단어장)을 캡션과 함께 배치
  const extId = sw.url().split('/')[2];
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 340, height: 200 });
  await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
  await popup.waitForFunction(() => document.querySelectorAll('#wordbook li').length === 3);
  const frame = await ctx.newPage();
  await framed(frame, c.popupTitle, c.popupSub, await popup.screenshot({ fullPage: true }), `${out}/3-wordbook.png`);

  // 4. 설정을 펼친 팝업(자동 번역 켬). 단어장 부분은 잘라 낸다
  await sw.evaluate(() => chrome.storage.sync.set({ autoTranslate: true }));
  await popup.reload();
  await popup.click('summary');
  const cut = await popup.evaluate(() => document.querySelector('section').getBoundingClientRect().top);
  const settingsPng = await popup.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: 340, height: Math.floor(cut) } });
  await framed(frame, c.settingsTitle, c.settingsSub, settingsPng, `${out}/4-settings.png`);

  // 작은 프로모션 타일 440×280
  await frame.setContent(`
    <body style="margin:0;width:440px;height:280px;display:flex;flex-direction:column;justify-content:center;padding:0 36px;
      box-sizing:border-box;background:linear-gradient(135deg, ${BRAND}, #7c3aed);color:#fff;${font}">
      <div style="display:flex;align-items:center;gap:14px">
        <img src="${ICON}" style="width:56px;height:56px">
        <div style="font-size:34px;font-weight:800">Lingo Lens</div>
      </div>
      <div style="font-size:21px;font-weight:700;margin-top:20px">${c.tagline}</div>
      <div style="font-size:15px;opacity:.85;margin-top:6px">${c.taglineSub}</div>
    </body>`);
  await frame.locator('body').screenshot({ path: `${out}/promo-440x280.png` });

  await ctx.close();
  fs.rmSync(ext, { recursive: true, force: true });
  console.log(`store/out/${locale}: ${fs.readdirSync(out).join(', ')}`);
}

(async () => {
  for (const locale of Object.keys(COPY)) await shoot(locale);
})();
