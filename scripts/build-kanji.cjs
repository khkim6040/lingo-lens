// 한자 풀이 데이터 src/vendor/kanji/kanji.json을 만든다. 익스텐션 실행에는 필요 없고, 원본이 바뀌었을 때만 다시 돌린다.
//
// 재료 (라이선스는 src/vendor/kanji/NOTICE.md)
//   kanjidic                  EDRDG KANJIDIC (EUC-JP). Debian/Ubuntu의 kanjidic 패키지: /usr/share/edict/kanjidic
//   hanja.txt                 libhangul 한자 훈음. libhangul-data 패키지: /usr/share/libhangul/hanja/hanja.txt
//   JPShinjitaiCharacters.txt OpenCC 신자체 → 구자체. npm opencc-data의 data/
//
// 실행: node scripts/build-kanji.cjs <kanjidic> <hanja.txt> <JPShinjitaiCharacters.txt>
const fs = require('node:fs');
const path = require('node:path');

const [kanjidicPath, hanjaPath, shinjitaiPath] = process.argv.slice(2);
const linesOf = (text) => text.split('\n').filter((l) => l && !l.startsWith('#'));

const hanja = linesOf(fs.readFileSync(hanjaPath, 'utf8')).map((l) => l.split(':')); // [음, 한자, 뜻]

// ── 훈음: 한자 → Map(음 → 새김[]) ───────────────────────
const hunum = new Map();
const sameAs = new Map(); // 駄 → 馱
for (const [sound, ch, glosses] of hanja) {
  if (!/^[가-힣]$/.test(sound) || [...ch].length !== 1 || !glosses) continue; // 엽:葉:잎 엽, 세대 엽
  const variant = glosses.match(/^(\p{sc=Han})의 *(俗|略|本|古|同)字/u);
  if (variant) sameAs.set(ch, variant[1]);
  const list = glosses
    .replace(/\(.*?\)/g, '') // 살(구입할) 구
    .split(',')
    .map((g) => g.trim().replace(new RegExp(` ${sound}$`), '')) // 음이 빠진 항목(강:強:강할)도 있다
    .filter((g) => /^[가-힣 ]+$/.test(g)); // '毀의 俗字' 같은 설명은 뺀다
  if (!list.length) continue;
  if (!hunum.has(ch)) hunum.set(ch, new Map());
  hunum.get(ch).set(sound, [...new Set(list)]);
}

// ── 어느 음이 주된 음인지 ───────────────────────────────
// 글자 항목은 음의 가나다순이라 순서에 뜻이 없다. 같은 파일의 단어 항목(전차:電車)에서 음마다 몇 번 쓰이는지 센다
const uses = new Map();
for (const [sounds, word] of hanja) {
  const chars = [...word];
  if (chars.length < 2 || chars.length !== sounds.length) continue;
  chars.forEach((ch, i) => {
    if (!uses.has(ch)) uses.set(ch, new Map());
    uses.get(ch).set(sounds[i], (uses.get(ch).get(sounds[i]) ?? 0) + 1);
  });
}

// hanja.txt는 한국에서 쓰는 자형으로 실려 있다. OpenCC에 없는 일본 자형은 여기서 잇는다
const shinjitai = new Map(linesOf(fs.readFileSync(shinjitaiPath, 'utf8')).map((l) => l.split('\t')));
const KOREAN_FORM = {
  飲: '飮', 既: '旣', 教: '敎', 娯: '娛', 尚: '尙', 清: '淸', 青: '靑', 挿: '揷', 毀: '毁', 惧: '懼', 缶: '罐',
};
const formsOf = (ch) => [ch, KOREAN_FORM[ch], ...(shinjitai.get(ch)?.split(' ') ?? []), sameAs.get(ch)].filter((f) => hunum.has(f));

// 손으로 고친 훈음. 잘못 적은 음이 들어가지 않게 hanja.txt에 있는 음인지 확인한다
const JAPANESE_ONLY = '働'; // 일본에서 만든 글자라 hanja.txt에 없다
const fixes = new Map();
const problems = [];
for (const entry of linesOf(fs.readFileSync(path.join(__dirname, 'hunum-fixes.txt'), 'utf8')).flatMap((l) => l.split('|'))) {
  const [ch, ...rest] = entry.trim().split(' ');
  const text = rest.join(' ');
  const known = formsOf(ch).flatMap((f) => [...hunum.get(f).keys()]);
  const sounds = text.split(', ').flatMap((p) => p.split(' ').at(-1).split('·'));
  const wrong = JAPANESE_ONLY.includes(ch) ? [] : sounds.filter((s) => !known.includes(s));
  if (fixes.has(ch) || wrong.length) problems.push(`${entry} (자료의 음: ${known})`);
  fixes.set(ch, text);
}
if (problems.length) throw new Error(`hunum-fixes.txt에서 겹치거나 음이 다른 줄:\n${problems.join('\n')}`);

/** 두음법칙으로 바뀐 음(락 → 낙, 률 → 율, 녀 → 여)의 본음. 본음이 따로 없으면 그대로 */
function baseSound(sound, all) {
  const code = sound.charCodeAt(0) - 0xac00;
  const [NIEUN, RIEUL, IEUNG] = [2, 5, 11];
  const initial = Math.floor(code / 588);
  const beforeI = [2, 3, 6, 7, 12, 17, 20].includes(Math.floor((code % 588) / 28)); // ㅑㅒㅕㅖㅛㅠㅣ 앞에서만 ㅇ이 된다
  const bases = initial === NIEUN && !beforeI ? [RIEUL] : initial === IEUNG && beforeI ? [RIEUL, NIEUN] : [];
  return bases.map((i) => String.fromCharCode(0xac00 + i * 588 + (code % 588))).find((b) => all.includes(b)) ?? sound;
}

const MAX_SOUNDS = 2;
const MIN_SHARE = 0.05; // 단어의 5%도 쓰이지 않는 음(葉의 섭, 度의 탁)은 뺀다

function meaningOf(ch) {
  if (fixes.has(ch)) return fixes.get(ch);
  const [form] = formsOf(ch);
  if (!form) return '';
  const all = [...hunum.get(form).keys()];
  const count = new Map(all.map((s) => [s, 0]));
  for (const [s, n] of uses.get(form) ?? []) {
    const base = baseSound(s, all);
    if (count.has(base)) count.set(base, count.get(base) + n);
  }
  const total = [...count.values()].reduce((a, b) => a + b, 0);
  const sounds = all
    .filter((s) => baseSound(s, all) === s)
    .sort((a, b) => count.get(b) - count.get(a))
    .filter((s, i) => i === 0 || count.get(s) >= total * MIN_SHARE)
    .slice(0, MAX_SOUNDS);
  // 새김은 첫 번째 것만 쓴다. 뒤로 갈수록 드문 뜻이다(行: 다닐, 길귀신, 오행, 그릇 얄긋거릴 …)
  const [a, b] = sounds.map((s) => hunum.get(form).get(s)[0]);
  if (a === b) return `${a} ${sounds.join('·')}`; // 아닐 불·부
  return sounds.map((s, i) => `${[a, b][i]} ${s}`).join(', '); // 풍류 악, 즐거울 락
}

// ── KANJIDIC ───────────────────────────────────────────
const out = {};
for (const line of linesOf(new TextDecoder('euc-jp').decode(fs.readFileSync(kanjidicPath)))) {
  const [ch, , ...fields] = line.replace(/\{.*$/, '').trim().split(/\s+/);
  const nameAt = fields.findIndex((f) => /^T\d$/.test(f)); // T1 뒤는 이름에만 쓰는 읽기
  const readings = (nameAt < 0 ? fields : fields.slice(0, nameAt)).filter((f) => /^[\p{sc=Hiragana}\p{sc=Katakana}ー.-]+$/u.test(f));
  const isOn = (r) => /\p{sc=Katakana}/u.test(r);
  const clean = (list) => [...new Set(list.map((r) => r.replaceAll('-', '')))].join(' ');
  out[ch] = [clean(readings.filter(isOn)), clean(readings.filter((r) => !isOn(r))), meaningOf(ch)];
}

const file = path.join(__dirname, '..', 'src', 'vendor', 'kanji', 'kanji.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, `{\n${Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}\n`);
const total = Object.keys(out).length;
console.log(`${total}자, 훈음 있음 ${Object.values(out).filter((v) => v[2]).length}자, ${(fs.statSync(file).size / 1024).toFixed(0)}KB`);
