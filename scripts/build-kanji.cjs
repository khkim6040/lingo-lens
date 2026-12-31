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

// ── 훈음: 한자 → Map(음 → 새김[]) ───────────────────────
const hunum = new Map();
for (const line of linesOf(fs.readFileSync(hanjaPath, 'utf8'))) {
  const m = line.match(/^([가-힣]):(.):(.+)$/u); // 엽:葉:잎 엽, 세대 엽
  if (!m) continue;
  const [, sound, ch, glosses] = m;
  const list = glosses
    .split(',')
    .map((g) => g.trim())
    .filter((g) => g.endsWith(` ${sound}`)) // '毀의 俗字' 같은 설명은 뺀다
    .map((g) => g.slice(0, -sound.length - 1));
  if (!list.length) continue;
  if (!hunum.has(ch)) hunum.set(ch, new Map());
  hunum.get(ch).set(sound, [...new Set(list)]);
}

// hanja.txt는 한국에서 쓰는 자형으로 실려 있다. OpenCC에 없는 일본 자형은 여기서 잇는다
const shinjitai = new Map(linesOf(fs.readFileSync(shinjitaiPath, 'utf8')).map((l) => l.split('\t')));
const KOREAN_FORM = {
  飲: '飮', 既: '旣', 教: '敎', 娯: '娛', 尚: '尙', 清: '淸', 青: '靑', 挿: '揷', 毀: '毁', 惧: '懼',
};

// ── 한국 음의 우선순위 ──────────────────────────────────
// hanja.txt는 음의 가나다순이라 葉이 '고을이름 섭'부터 나온다. KANJIDIC의 한국 음(W로 시작, 주된 음이 먼저) 순서를 따른다.
const INITIAL = ['g', 'gg', 'n', 'd', 'dd', 'r', 'm', 'b', 'bb', 's', 'ss', '', 'j', 'jj', 'c', 'k', 't', 'p', 'h'];
const VOWEL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'weo', 'we', 'wi', 'yu', 'eu', 'eui', 'i'];
const FINAL = { 0: '', 1: 'g', 4: 'n', 7: 'd', 8: 'l', 16: 'm', 17: 'b', 21: 'ng' };
const jamo = (sound) => {
  const code = sound.charCodeAt(0) - 0xac00;
  return [Math.floor(code / 588), Math.floor((code % 588) / 28), code % 28];
};
const romanize = (sound) => {
  const [i, v, f] = jamo(sound);
  return INITIAL[i] + VOWEL[v] + (FINAL[f] ?? '?');
};
/** 두음법칙으로 바뀐 음(락 → 낙, 록 → 녹)이면 본음이 따로 있는지 */
const hasBaseSound = (sound, all) => {
  const [i, v, f] = jamo(sound);
  const base = INITIAL[i] === 'n' ? ['r'] : INITIAL[i] === '' ? ['r', 'n'] : [];
  return base.some((b) => all.includes(String.fromCharCode(0xac00 + INITIAL.indexOf(b) * 588 + v * 28 + f)));
};

function meaningOf(ch, koreanSounds) {
  const forms = [ch, KOREAN_FORM[ch], ...(shinjitai.get(ch)?.split(' ') ?? [])];
  const sounds = hunum.get(forms.find((f) => hunum.has(f)));
  if (!sounds) return '';
  const all = [...sounds.keys()];
  const rank = (s) => (koreanSounds.includes(romanize(s)) ? koreanSounds.indexOf(romanize(s)) : 99);
  const [sound] = all.filter((s) => !hasBaseSound(s, all)).sort((a, b) => rank(a) - rank(b));
  return `${sounds.get(sound).slice(0, 5).join('·')} ${sound}`; // 잎·세대·성씨 엽
}

// ── KANJIDIC ───────────────────────────────────────────
const out = {};
for (const line of linesOf(new TextDecoder('euc-jp').decode(fs.readFileSync(kanjidicPath)))) {
  const [ch, , ...fields] = line.replace(/\{.*$/, '').trim().split(/\s+/);
  const nameAt = fields.findIndex((f) => /^T\d$/.test(f)); // T1 뒤는 이름에만 쓰는 읽기
  const readings = (nameAt < 0 ? fields : fields.slice(0, nameAt)).filter((f) => /^[\p{sc=Hiragana}\p{sc=Katakana}ー.-]+$/u.test(f));
  const isOn = (r) => /\p{sc=Katakana}/u.test(r);
  const clean = (list) => [...new Set(list.map((r) => r.replaceAll('-', '')))].join(' ');
  const korean = fields.filter((f) => /^W[a-z]+$/.test(f)).map((f) => f.slice(1));
  out[ch] = [clean(readings.filter(isOn)), clean(readings.filter((r) => !isOn(r))), meaningOf(ch, korean)];
}

const file = path.join(__dirname, '..', 'src', 'vendor', 'kanji', 'kanji.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, `{\n${Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}\n`);
const total = Object.keys(out).length;
console.log(`${total}자, 훈음 있음 ${Object.values(out).filter((v) => v[2]).length}자, ${(fs.statSync(file).size / 1024).toFixed(0)}KB`);
