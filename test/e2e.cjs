// E2E: 실제 Chromium에 익스텐션을 올리고 (Chrome 내장 AI만 mock) 전체 흐름을 검증한다.
// 실행: npm i && npx playwright install chromium && npm test
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, buildTestExtension, serveSite, centerOf } = require('./harness.cjs');

const OUT = path.join(__dirname, 'out');

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(`PASS ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message.split('\n').slice(0, 6).join(' | ')}`);
  }
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const EXT = buildTestExtension();
  const server = await serveSite(path.join(__dirname, 'site'));
  const BASE = `http://localhost:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1000, height: 760 },
    deviceScaleFactor: 2, // 스크린샷의 작은 글자가 읽히게
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const extId = sw.url().split('/')[2];
  await sw.evaluate(() => chrome.storage.sync.set({ nativeLang: 'ko' })); // 기본값은 브라우저 UI 언어라 실행 환경마다 다르다
  const errors = [];

  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('Failed to load resource') && errors.push(`console: ${m.text()}`));
  await page.goto(`${BASE}/ko.html`);
  const fab = page.locator('lingo-lens-root .fab');
  const card = page.locator('lingo-lens-root .card');
  const toast = page.locator('lingo-lens-root .toast');
  await fab.waitFor();

  // Playwright의 evaluate/locator 호출은 userGesture로 실행돼 프레임에 '일시적 활성화'(약 5초)를 남긴다.
  // 실제 팝업→탭 메시지처럼 활성화가 없는 상태를 만들려면 그 시간이 지나길 기다린다.
  const sendToggle = async () => {
    await page.waitForTimeout(5500);
    return sendToggleRaw();
  };
  const sendToggleRaw = () =>
    // Playwright evaluate는 userGesture:true로 실행되므로, setTimeout으로 제스처 범위를 벗어난 뒤 보낸다
    // (실제 팝업→탭 메시지처럼 '페이지 활성화 없음' 상태를 재현)
    sw.evaluate(
      () =>
        new Promise((resolve) =>
          setTimeout(async () => {
            const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
            resolve(await chrome.tabs.sendMessage(t.id, { type: 'LL_TOGGLE' }));
          }, 100),
        ),
    );

  await check('_locales: ko·en 메시지 키가 같음', async () => {
    const keys = (l) => Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, '_locales', l, 'messages.json'), 'utf8'))).sort();
    assert.deepEqual(keys('en'), keys('ko'));
  });

  await check('팝업(사용자 활성화 없음)으로 첫 실행 → needGesture 안내', async () => {
    const res = await sendToggle();
    assert.equal(res.status, 'idle');
    assert.equal(res.needGesture, true);
    assert.match(await toast.textContent(), /직접 클릭.*단축키\(Alt\+Shift\+T\)/);
    assert.equal(await page.textContent('#p1'), '오늘은 날씨가 정말 좋습니다.');
  });

  await check('FAB 클릭 → 언어 감지(ko) 후 ko→ja 번역', async () => {
    await fab.click();
    await page.waitForFunction(() => document.querySelector('#p1').textContent.includes('天気'), null, { timeout: 5000 });
    // 번역은 순차 큐라 위 문단부터 차례로 바뀐다 → 마지막 대상까지 기다림
    await page.waitForFunction(() => document.querySelector('#link').textContent === 'こちら', null, { timeout: 5000 });
    assert.equal(await page.textContent('h1'), '今日の天気');
    assert.equal(await page.textContent('#p1'), '今日は天気が本当に良いです。');
    // 텍스트 노드별 번역이라 원문의 공백 구조는 유지됨 ("자세한 내용은 " + <a> + "를 …")
    assert.equal(await page.textContent('#p3'), '詳しくは こちらをご確認ください。');
    assert.equal(await page.textContent('#link'), 'こちら');
    assert.equal(await page.getAttribute('#link', 'href'), '#x');
  });

  await check('code/pre · translate="no" · input은 그대로', async () => {
    assert.equal(await page.textContent('#code'), 'const 날씨 = "맑음";');
    assert.equal(await page.textContent('#nt'), '번역하지 않는 문장');
    assert.equal(await page.inputValue('#inp'), '입력창 값');
  });

  await check('원문 문자(한글)가 없는 조각은 그대로 (파일명·영어 이름)', async () => {
    assert.equal(await page.textContent('#latin'), 'manifest.json · Gwanho Kim');
  });

  await check('화면 밖 문단은 지연 번역(아직 원문)', async () => {
    assert.equal(await page.textContent('#far'), '아주 아래에 있는 문장입니다.');
  });

  await check('동적으로 추가된 문단도 번역(MutationObserver)', async () => {
    await page.waitForFunction(() => document.querySelector('#dyn')?.textContent === '動的に追加された文です。', null, { timeout: 5000 });
  });

  await check('호버 → 단어 카드(단어/뜻/문장/원문) + 하이라이트', async () => {
    const pt = await centerOf(page, '#p1', '天気');
    await page.mouse.move(pt.x, pt.y, { steps: 4 });
    await card.waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await page.locator('lingo-lens-root .word').textContent(), '天気');
    await page.waitForFunction(
      () => document.querySelector('lingo-lens-root').shadowRoot.querySelector('.meaning').textContent === '날씨',
      null,
      { timeout: 3000 },
    );
    await page.waitForFunction(
      () => document.querySelector('lingo-lens-root').shadowRoot.querySelector('.reading').textContent === 'てんき',
      null,
      { timeout: 10000 }, // 첫 요청은 사전 로드 포함
    );
    assert.equal(await page.locator('lingo-lens-root .sentence mark').textContent(), '天気');
    assert.equal(await page.locator('lingo-lens-root .original').textContent(), '오늘은 날씨가 정말 좋습니다.');
    assert.equal(await page.evaluate(() => CSS.highlights.has('lingo-lens-hover')), true);
    await page.screenshot({ path: `${OUT}/hover.png` });
  });

  await check('단어 → 카드로 마우스 이동해도 카드 유지 → 저장', async () => {
    const box = await page.locator('lingo-lens-root .save').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
    await page.waitForTimeout(400);
    assert.ok(await card.isVisible(), 'card hidden while moving to it');
    await page.locator('lingo-lens-root .save').click();
    await page.waitForFunction(
      () => document.querySelector('lingo-lens-root').shadowRoot.querySelector('.save').textContent.includes('저장됨'),
    );
    const { wordbook } = await sw.evaluate(() => chrome.storage.local.get('wordbook'));
    assert.equal(wordbook.length, 1);
    assert.equal(wordbook[0].word, '天気');
    assert.equal(wordbook[0].reading, 'てんき');
    assert.equal(wordbook[0].meaning, '날씨');
    assert.equal(wordbook[0].sentence, '今日は天気が本当に良いです。');
    assert.equal(wordbook[0].original, '오늘은 날씨가 정말 좋습니다.');
  });

  await check('빈 곳으로 마우스 이동 → 카드 닫힘', async () => {
    await page.mouse.move(950, 700, { steps: 5 });
    await card.waitFor({ state: 'hidden', timeout: 2000 });
    assert.equal(await page.evaluate(() => CSS.highlights.has('lingo-lens-hover')), false);
  });

  await check('일본어 단어 분할(Intl.Segmenter): 公園 호버', async () => {
    const pt = await centerOf(page, '#p2', '公園');
    await page.mouse.move(pt.x, pt.y, { steps: 4 });
    await card.waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await page.locator('lingo-lens-root .word').textContent(), '公園');
    await page.mouse.move(950, 700, { steps: 3 });
    await card.waitFor({ state: 'hidden', timeout: 2000 });
  });

  // ── 카드 안 문장: 단어별 풀이와 원문 짝 ─────────────
  const tip = page.locator('lingo-lens-root .tip');
  const cardWord = (text) => page.locator('lingo-lens-root .sentence .w', { hasText: new RegExp(`^${text}$`) });
  /** 원문에 친 블록들의 글자. '|'로 잇고, 카드 안 단어의 짝이면 앞에 '*'를 붙인다 */
  const originalMarks = async (expected) => {
    const read = () =>
      page.evaluate(() => {
        const marks = document.querySelector('lingo-lens-root').shadowRoot.querySelectorAll('.original mark');
        return [...marks].map((m) => (m.className === 'on' ? '*' : '') + m.textContent).join('|');
      });
    let got = await read();
    for (const until = Date.now() + 5000; got !== expected && Date.now() < until; got = await read()) await page.waitForTimeout(50);
    assert.equal(got, expected);
  };
  const hoverPageWord = async (selector, word) => {
    const pt = await centerOf(page, selector, word);
    await page.mouse.move(pt.x, pt.y, { steps: 4 });
    await card.waitFor({ state: 'visible', timeout: 3000 });
  };
  const hoverCardWord = async (word) => {
    const box = await cardWord(word).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
  };
  const closeCard = async () => {
    await page.mouse.move(950, 700, { steps: 3 });
    await card.waitFor({ state: 'hidden', timeout: 2000 });
  };

  await check('호버한 단어의 짝을 원문에 표시 (公園 → 공원에서)', async () => {
    await hoverPageWord('#p2', '公園');
    await originalMarks('공원에서');
    assert.equal(await page.locator('lingo-lens-root .original').textContent(), '저는 공원에서 친구와 산책했습니다.');
  });

  await check('카드 문장 속 단어에 호버 → 읽기·뜻과 그 단어의 원문 짝', async () => {
    await hoverCardWord('友達');
    await tip.waitFor({ state: 'visible', timeout: 2000 });
    await page.waitForFunction(() => {
      const root = document.querySelector('lingo-lens-root').shadowRoot;
      return root.querySelector('.tip-reading').textContent === 'ともだち' && root.querySelector('.tip-meaning').textContent === '친구';
    });
    await originalMarks('*친구와');
    assert.equal(await page.locator('lingo-lens-root .word').textContent(), '公園'); // 카드의 주인공은 그대로
    // 풀이는 단어를 가리지 않고 화면 안에 있다
    const [t, w] = [await tip.boundingBox(), await cardWord('友達').boundingBox()];
    assert.ok(t.y + t.height <= w.y || t.y >= w.y + w.height, 'tip covers the word');
    assert.ok(t.x >= 0 && t.x + t.width <= 1000, 'tip outside viewport');
    await page.screenshot({ path: `${OUT}/card-word.png` });
  });

  await check('뜻이 안 맞으면 어절 번역으로(私 → 저는), する는 앞말의 짝으로', async () => {
    await hoverCardWord('私');
    await originalMarks('*저는');
    await hoverCardWord('しました');
    await originalMarks('*산책했습니다');
  });

  await check('문장에서 벗어나면 풀이가 닫히고 처음 단어의 짝으로 돌아옴', async () => {
    const box = await page.locator('lingo-lens-root .meaning').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    await tip.waitFor({ state: 'hidden', timeout: 2000 });
    await originalMarks('공원에서');
    await closeCard();
  });

  await check('여러 문장이면 해당하는 원문 문장만 보이고 누르면 전체', async () => {
    await hoverPageWord('#p4', '歩');
    await originalMarks('걸었습니다');
    const rest = page.locator('lingo-lens-root .original .rest');
    assert.equal((await rest.textContent()).trim(), '비가 그쳤습니다.');
    assert.equal(await rest.isVisible(), false);
    const box = await page.locator('lingo-lens-root .original').boundingBox();
    await page.mouse.move(box.x + 5, box.y + 5, { steps: 4 });
    await page.mouse.down();
    await page.mouse.up();
    assert.equal(await rest.isVisible(), true);
    await closeCard();
  });

  await check('풀이와 블록이 바뀌어도 카드 안 글자가 움직이지 않음 (두 줄 문장)', async () => {
    const layout = () =>
      page.evaluate(() => {
        const root = document.querySelector('lingo-lens-root').shadowRoot;
        const rects = (el) => [...el.getClientRects()].map((r) => [r.left, r.top, r.width, r.height].map(Math.round));
        return { card: rects(root.querySelector('.card')), words: [...root.querySelectorAll('.w')].map(rects), original: rects(root.querySelector('.original')) };
      });
    await hoverPageWord('#p5', '紅葉');
    await originalMarks('단풍이');
    const before = await layout();
    await page.screenshot({ path: `${OUT}/card-page-word.png` });
    for (const [word, mark] of [['桜', '*벚꽃이'], ['美しいです', '*아름답습니다'], ['紅葉', '*단풍이']]) {
      await hoverCardWord(word);
      await originalMarks(mark);
      assert.deepEqual(await layout(), before, `${word}에서 배치가 바뀜`);
      if (word === '桜') await page.screenshot({ path: `${OUT}/card-inner-word.png` });
    }
    assert.equal(await page.locator('lingo-lens-root .word').textContent(), '紅葉');
    await closeCard();
  });

  // ── 제목 단어의 한자 한 글자 ─────────────────────────
  const kanji = (i) => page.locator('lingo-lens-root .word .k').nth(i);
  /** 제목의 i번째 한자에 호버. at: 단어 안에서의 자리(4時의 時는 0번째 한자이고 1번째 글자) */
  const hoverKanji = async (i, at = i) => {
    const box = await kanji(i).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
    await page.waitForFunction(
      (n) => {
        const root = document.querySelector('lingo-lens-root').shadowRoot;
        return root.querySelector('.k.on')?.dataset.i === String(n) && root.querySelector('.tip-detail').textContent;
      },
      at,
      { timeout: 5000 },
    );
  };
  const tipText = async () => ({
    reading: await page.locator('lingo-lens-root .tip-reading').textContent(),
    meaning: await page.locator('lingo-lens-root .tip-meaning').textContent(),
    detail: await page.locator('lingo-lens-root .tip-detail').textContent(),
  });

  await check('제목 단어의 한자 하나씩 호버 → 그 글자의 뜻과 읽는 법 (紅葉 → 紅, 葉)', async () => {
    await hoverPageWord('#p5', '紅葉');
    await originalMarks('단풍이');
    await hoverKanji(0);
    assert.deepEqual(await tipText(), { reading: 'こう', meaning: '붉을 홍', detail: '음독 コウ·ク   훈독 べに·くれない·あか(い)' });
    await page.screenshot({ path: `${OUT}/card-kanji-1.png` });
    await hoverKanji(1);
    assert.deepEqual(await tipText(), { reading: 'よう', meaning: '잎 엽', detail: '음독 ヨウ   훈독 は' });
    await page.screenshot({ path: `${OUT}/card-kanji-2.png` });
    await originalMarks('단풍이'); // 단어의 원문 짝은 그대로
    assert.equal(await page.locator('lingo-lens-root .word').textContent(), '紅葉');
    const [t, k] = [await tip.boundingBox(), await kanji(1).boundingBox()];
    assert.ok(t.y + t.height <= k.y || t.y >= k.y + k.height, 'tip covers the kanji');
    // 한자에서 문장 속 단어로 옮기면 그 단어의 풀이로 바뀐다
    await hoverCardWord('桜');
    await originalMarks('*벚꽃이');
    assert.equal((await tipText()).detail, '');
    await closeCard();
  });

  await check('글자로 나눌 수 없는 읽기(今日)는 억지로 나누지 않고, 활용형은 문맥대로(歩 → ある)', async () => {
    await hoverPageWord('#p1', '今日');
    await originalMarks('오늘은');
    await hoverKanji(0);
    assert.deepEqual(await tipText(), { reading: '', meaning: '이제 금', detail: '음독 コン·キン   훈독 いま' });
    await closeCard();
    await hoverPageWord('#p4', '歩');
    await originalMarks('걸었습니다');
    await hoverKanji(0);
    assert.equal((await tipText()).reading, 'ある');
    await closeCard();
  });

  await check('숫자와 단위는 한 단어로 묶어 바뀐 소리로 읽음 (4|時 → 4時 よじ, 二人 → ふたり)', async () => {
    await page.evaluate(() => {
      const p = Object.assign(document.createElement('p'), { id: 'num', textContent: '친구 둘이서 4시에 만났습니다.' });
      document.querySelector('#p1').before(p);
    });
    await page.waitForFunction(() => document.querySelector('#num').textContent === '友達と二人で4時に会いました。', null, { timeout: 5000 });
    await hoverPageWord('#num', '時');
    await originalMarks('4시에');
    assert.equal(await page.locator('lingo-lens-root .word').textContent(), '4時');
    await page.waitForFunction(() => document.querySelector('lingo-lens-root').shadowRoot.querySelector('.reading').textContent === 'よじ');
    for (const [word, reading, mark] of [['二人', 'ふたり', '*둘이서'], ['4時', 'よじ', '*4시에']]) {
      await hoverCardWord(word);
      await originalMarks(mark);
      assert.equal((await tipText()).reading, reading);
    }
    await page.screenshot({ path: `${OUT}/card-number.png` });
    await hoverKanji(0, 1);
    assert.equal((await tipText()).reading, 'じ');
    await closeCard();
    await page.evaluate(() => document.querySelector('#num').remove());
  });

  await check('화면 오른쪽 끝에서도 카드와 풀이가 잘리지 않음', async () => {
    await page.evaluate(() => (document.querySelector('#p5').style.marginLeft = '520px'));
    await hoverPageWord('#p5', '桜');
    await originalMarks('벚꽃이');
    for (const word of ['紅葉', '美しいです', '春']) {
      await hoverCardWord(word);
      await page.waitForFunction(
        (w) => document.querySelector('lingo-lens-root').shadowRoot.querySelector('.w.on')?.textContent === w,
        word,
      );
      for (const box of [await card.boundingBox(), await tip.boundingBox()]) {
        assert.ok(box.x >= 0 && box.x + box.width <= 1000 && box.y >= 0 && box.y + box.height <= 760, `${word}: ${JSON.stringify(box)}`);
      }
      if (word === '美しいです') await page.screenshot({ path: `${OUT}/card-right-edge.png` });
    }
    await closeCard();
    await page.evaluate(() => (document.querySelector('#p5').style.marginLeft = ''));
  });

  await check('짝이 확실하지 않으면 원문에 표시하지 않음', async () => {
    await hoverPageWord('#p3', '詳');
    await page.locator('lingo-lens-root .sentence .w').first().waitFor();
    await page.waitForTimeout(600);
    await originalMarks('');
    await closeCard();
  });

  await check('가나만 있는 단어는 읽기 없음, 중국어는 병음', async () => {
    const pt = await centerOf(page, '#link', 'こちら');
    await page.mouse.move(pt.x, pt.y, { steps: 4 });
    await card.waitFor({ state: 'visible', timeout: 3000 });
    await page.waitForFunction(
      () => document.querySelector('lingo-lens-root').shadowRoot.querySelector('.meaning').textContent === '이쪽',
    );
    assert.equal(await page.locator('lingo-lens-root .reading').textContent(), '');
    await page.mouse.move(950, 700, { steps: 3 });
    await card.waitFor({ state: 'hidden', timeout: 2000 });
    assert.equal(await sw.evaluate(() => reading('学习', 'zh')), 'xué xí');
    assert.equal(await sw.evaluate(() => reading('學習', 'zh-Hant')), 'xué xí');
    assert.equal(await sw.evaluate(() => reading('食べた', 'ja')), 'たべた');
    // 문장째 나누면 활용형이 붙어 있고 읽기가 문맥을 따른다
    const split = (text) => sw.evaluate(async (t) => (await units(t)).map((u) => `${t.slice(u.start, u.end)}:${u.reading}`), text);
    assert.equal((await sw.evaluate(() => kanji({ word: '银行', at: 1, lang: 'zh' }))).reading, 'háng');
    assert.deepEqual(await split('4月に歩いていました。'), ['4月:しがつ', 'に:に', '歩いて:あるいて', 'いました:いました']);
  });

  await check('드래그 선택 → 구절 뜻 카드', async () => {
    const a = await centerOf(page, '#p2', '公園');
    const b = await centerOf(page, '#p2', '友達');
    await page.mouse.move(a.left, a.y);
    await page.mouse.down();
    await page.mouse.move(b.right, b.y, { steps: 6 });
    await page.mouse.up();
    await card.waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await page.locator('lingo-lens-root .word').textContent(), '公園で友達');
    await page.keyboard.press('Escape');
    await card.waitFor({ state: 'hidden', timeout: 2000 });
  });

  await check('스크롤하면 아래 문단도 번역', async () => {
    await page.evaluate(() => document.querySelector('#far').scrollIntoView());
    await page.waitForFunction(() => document.querySelector('#far').textContent === 'ずっと下にある文です。', null, { timeout: 5000 });
    await page.evaluate(() => scrollTo(0, 0));
  });

  await check('FAB 다시 클릭 → 원문 복원(링크 포함)', async () => {
    await fab.click();
    await page.waitForFunction(() => document.querySelector('#p1').textContent === '오늘은 날씨가 정말 좋습니다.');
    assert.equal(await page.textContent('#link'), '여기');
    assert.equal(await page.textContent('#far'), '아주 아래에 있는 문장입니다.');
    assert.equal(await page.textContent('#dyn'), '동적으로 추가된 문장입니다.');
    assert.equal(await fab.getAttribute('data-state'), 'idle');
  });

  await check('이미 만든 언어쌍은 팝업(활성화 없음)으로도 켜짐', async () => {
    const res = await sendToggle();
    assert.equal(res.status, 'active');
    await page.waitForFunction(() => document.querySelector('#p1').textContent.includes('天気'));
    const off = await sendToggle();
    assert.equal(off.status, 'idle');
  });

  await check('단축키 Alt+Shift+T 토글', async () => {
    await page.mouse.click(950, 700);
    await page.keyboard.press('Alt+Shift+KeyT');
    await page.waitForFunction(() => document.querySelector('#p1').textContent.includes('天気'));
    await page.keyboard.press('Alt+Shift+KeyT');
    await page.waitForFunction(() => document.querySelector('#p1').textContent.startsWith('오늘은'));
  });

  await check('단축키 변경(Alt+K) → 새 키로 토글, 이전 키는 무시, 버튼 툴팁 갱신', async () => {
    await sw.evaluate(() => chrome.storage.sync.set({ hotkey: 'Alt+KeyK' }));
    await page.waitForFunction(() => document.querySelector('lingo-lens-root').shadowRoot.querySelector('.fab').title.includes('(Alt+K)'));
    await page.keyboard.press('Alt+Shift+KeyT');
    await page.waitForTimeout(500);
    assert.equal(await page.textContent('#p1'), '오늘은 날씨가 정말 좋습니다.');
    await page.keyboard.press('Alt+KeyK');
    await page.waitForFunction(() => document.querySelector('#p1').textContent.includes('天気'));
    await page.keyboard.press('Alt+KeyK');
    await page.waitForFunction(() => document.querySelector('#p1').textContent.startsWith('오늘은'));
    await sw.evaluate(() => chrome.storage.sync.remove('hotkey'));
  });

  await check('Alt 모드: Alt 없이 호버하면 카드 안 뜸, Alt 누르면 뜸', async () => {
    await sw.evaluate(() => chrome.storage.sync.set({ hoverMode: 'alt' }));
    await fab.click();
    await page.waitForFunction(() => document.querySelector('#p1').textContent.includes('天気'));
    const pt = await centerOf(page, '#p1', '天気');
    await page.mouse.move(pt.x, pt.y, { steps: 4 });
    await page.waitForTimeout(700);
    assert.equal(await card.isVisible(), false);
    await page.keyboard.down('Alt');
    await page.mouse.move(pt.x + 1, pt.y, { steps: 2 });
    await card.waitFor({ state: 'visible', timeout: 3000 });
    await page.keyboard.up('Alt');
    await sw.evaluate(() => chrome.storage.sync.set({ hoverMode: 'hover' }));
    await page.keyboard.press('Escape');
    await fab.click();
  });

  // ── 학습 언어로 된 페이지: 번역 없이 읽기 모드 ─────────────
  const ja = await ctx.newPage();
  ja.on('pageerror', (e) => errors.push(`ja pageerror: ${e.message}`));
  await ja.goto(`${BASE}/ja.html`);
  await check('일본어 페이지 → 읽기 모드(본문 유지) + 호버 뜻', async () => {
    await ja.locator('lingo-lens-root .fab').click();
    await ja.locator('lingo-lens-root .toast').waitFor({ state: 'visible' });
    assert.match(await ja.locator('lingo-lens-root .toast').textContent(), /번역 없이/);
    assert.equal(await ja.textContent('#j1'), '猫が窓の外を見ています。');
    const pt = await centerOf(ja, '#j1', '窓');
    await ja.mouse.move(pt.x, pt.y, { steps: 4 });
    await ja.locator('lingo-lens-root .card').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await ja.locator('lingo-lens-root .word').textContent(), '窓');
    await ja.waitForFunction(
      () => document.querySelector('lingo-lens-root').shadowRoot.querySelector('.meaning').textContent === '창문',
    );
    assert.equal(await ja.locator('lingo-lens-root .original-box').isVisible(), false);
    // 읽기 모드에도 카드 안 단어 풀이는 나온다
    const word = await ja.locator('lingo-lens-root .sentence .w', { hasText: '猫' }).boundingBox();
    await ja.mouse.move(word.x + word.width / 2, word.y + word.height / 2, { steps: 6 });
    await ja.waitForFunction(
      () => document.querySelector('lingo-lens-root').shadowRoot.querySelector('.tip-meaning').textContent === '고양이',
    );
    await ja.locator('lingo-lens-root .save').click();
    await ja.screenshot({ path: `${OUT}/reading-mode.png` });
  });

  // ── 자동 번역: 처음 보는 사이트(127.0.0.1 ≠ localhost)라 첫 클릭까지 기다렸다가 시작 ──────
  await sw.evaluate(() => chrome.storage.sync.set({ autoTranslate: true }));
  const auto = await ctx.newPage();
  auto.on('pageerror', (e) => errors.push(`auto pageerror: ${e.message}`));
  await auto.goto(`${BASE.replace('localhost', '127.0.0.1')}/ko.html`);
  await check('자동 번역 on → 버튼 숨김, 활성화 없으면 대기 후 첫 클릭에 번역', async () => {
    await auto.locator('lingo-lens-root').waitFor({ state: 'attached' });
    await auto.waitForTimeout(800);
    assert.equal(await auto.locator('lingo-lens-root .fab').isVisible(), false);
    assert.equal(await auto.locator('lingo-lens-root .toast').isVisible(), false);
    assert.equal(await auto.textContent('#p1'), '오늘은 날씨가 정말 좋습니다.');
    await auto.mouse.click(950, 700);
    await auto.waitForFunction(() => document.querySelector('#p1').textContent.includes('天気'), null, { timeout: 5000 });
  });
  await check('자동 번역: 이미 만든 언어쌍이면 열자마자 번역', async () => {
    await auto.reload();
    await auto.waitForFunction(() => document.querySelector('#p1').textContent.includes('天気'), null, { timeout: 5000 });
  });
  await sw.evaluate(() => chrome.storage.sync.set({ autoTranslate: false }));
  await auto.close();

  // ── 팝업 ──────────────────────────────────────────────
  const popup = await ctx.newPage();
  popup.on('pageerror', (e) => errors.push(`popup pageerror: ${e.message}`));
  await popup.setViewportSize({ width: 340, height: 600 });
  await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
  await check('팝업 단어장에 저장한 단어 표시(최신순)', async () => {
    await popup.waitForSelector('#wordbook li');
    const words = await popup.$$eval('#wordbook li strong', (els) => els.map((e) => e.textContent));
    assert.deepEqual(words, ['窓', '天気']);
    assert.deepEqual(await popup.$$eval('#wordbook .wb-reading', (els) => els.map((e) => e.textContent)), ['まど', 'てんき']);
    assert.equal(await popup.textContent('#wbCount'), '(2)');
    assert.equal(await popup.inputValue('#targetLang'), 'ja');
  });
  await check('팝업 언어 목록 = Translator API 지원 언어 39개, 별칭 정규화', async () => {
    assert.equal(await popup.locator('#targetLang option').count(), 39);
    assert.equal(await popup.locator('#sourceLang option').count(), 40); // + 자동 감지
    assert.deepEqual(await popup.evaluate(() => ['nb-NO', 'iw', 'zh-TW', 'pt-BR'].map(LL.normalizeLang)), ['no', 'he', 'zh-Hant', 'pt']);
  });
  await check('팝업 설정 변경 → storage.sync 반영', async () => {
    await popup.click('summary');
    await popup.selectOption('#targetLang', 'en');
    const s = await sw.evaluate(() => chrome.storage.sync.get('targetLang'));
    assert.equal(s.targetLang, 'en');
    await popup.selectOption('#targetLang', 'ja');
  });
  await check('팝업 단축키 입력: 수식키 없으면 거부, 조합을 누르면 저장', async () => {
    assert.equal(await popup.inputValue('#hotkey'), 'Alt+Shift+T');
    assert.match(await popup.textContent('#hint'), /단축키\(Alt\+Shift\+T\)/);
    await popup.click('#hotkey');
    await popup.keyboard.press('KeyL');
    assert.match(await popup.textContent('#hint'), /Ctrl, Alt/);
    await popup.keyboard.press('Control+Shift+KeyL');
    await popup.waitForFunction(async () => (await chrome.storage.sync.get('hotkey')).hotkey === 'Ctrl+Shift+KeyL');
    assert.equal(await popup.inputValue('#hotkey'), 'Ctrl+Shift+L');
    await popup.click('#hotkey');
    await popup.keyboard.press('Escape');
    assert.equal(await popup.inputValue('#hotkey'), 'Ctrl+Shift+L');
    await sw.evaluate(() => chrome.storage.sync.remove('hotkey'));
  });
  await check('단어 삭제', async () => {
    await popup.locator('#wordbook li').first().locator('.wb-del').click();
    await popup.waitForFunction(() => document.querySelectorAll('#wordbook li').length === 1);
  });
  await popup.screenshot({ path: `${OUT}/popup.png`, fullPage: true });

  await check('콘솔/페이지 에러 없음', async () => {
    assert.deepEqual(errors, []);
  });

  if (errors.length) console.log('ERRORS:', errors);
  console.log(results.join('\n'));
  console.log(`\n${results.filter((r) => r.startsWith('PASS')).length}/${results.length} passed`);
  await ctx.close();
  server.close();
  fs.rmSync(EXT, { recursive: true, force: true });
  process.exitCode = results.every((r) => r.startsWith('PASS')) ? 0 : 1;
})();
