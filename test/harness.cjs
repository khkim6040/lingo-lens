// E2E와 스토어 스크린샷 스크립트가 같이 쓰는 준비 코드: mock을 끼운 익스텐션 사본, 로컬 사이트 서버.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '..');

/**
 * 익스텐션 사본을 만들고 content script 맨 앞에 mock-ai.js(와 before 파일들)를 끼워 넣는다.
 * UI 언어는 OS를 따라가고 macOS에선 플래그로 못 바꾸므로, 기본 로케일(en)을 locale 문구로 덮어 UI 언어를 고정한다.
 */
function buildTestExtension({ locale = 'ko', before = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lingo-lens-test-'));
  for (const f of ['manifest.json', 'src', 'icons']) fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
  fs.cpSync(path.join(ROOT, '_locales', locale), path.join(dir, '_locales', 'en'), { recursive: true });
  const injected = [...before, path.join(__dirname, 'mock-ai.js')].map((file) => {
    fs.copyFileSync(file, path.join(dir, path.basename(file)));
    return path.basename(file);
  });
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  mf.content_scripts[0].js.unshift(...injected);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(mf, null, 2));
  return dir;
}

/** root의 HTML을 서빙한다. localhost는 보안 컨텍스트라 Translator API 조건(SecureContext)을 만족한다 */
function serveSite(root) {
  const server = http.createServer((req, res) => {
    const file = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** selector 요소의 childIndex번째 텍스트 노드에서 needle이 차지하는 화면 좌표 */
function centerOf(page, selector, needle, childIndex = 0) {
  return page.evaluate(
    ([sel, n, ci]) => {
      const el = document.querySelector(sel);
      const tn = [...el.childNodes].filter((c) => c.nodeType === 3)[ci];
      const i = tn.nodeValue.indexOf(n);
      if (i < 0) throw new Error(`"${n}" not in "${tn.nodeValue}"`);
      const r = document.createRange();
      r.setStart(tn, i);
      r.setEnd(tn, i + n.length);
      const b = r.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, left: b.left + 2, right: b.right - 2 };
    },
    [selector, needle, childIndex],
  );
}

module.exports = { ROOT, buildTestExtension, serveSite, centerOf };
