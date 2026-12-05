const $ = (id) => document.getElementById(id);
const CONTENT = chrome.runtime.getManifest().content_scripts[0];
let tab;

init();

async function init() {
  $('unsupported').hidden = 'Translator' in self;
  fillLanguageSelects();

  const s = await LL.loadSettings();
  for (const key of ['targetLang', 'nativeLang', 'sourceLang', 'hoverMode']) $(key).value = s[key];
  $('hoverDelay').value = s.hoverDelay;
  $('showFab').checked = s.showFab;
  bindSettings();

  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await refreshStatus();
  $('toggle').addEventListener('click', onToggle);

  renderWordbook(await LL.getWordbook());
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.wordbook) renderWordbook(changes.wordbook.newValue || []);
  });
  $('export').addEventListener('click', exportCsv);
  $('clear').addEventListener('click', onClear);
}

// ── 번역 켜기/끄기 ─────────────────────────────────────
async function refreshStatus() {
  try {
    setStatus(await chrome.tabs.sendMessage(tab.id, { type: 'LL_GET_STATUS' }));
  } catch {
    setStatus({ status: 'idle' });
  }
}

/** 익스텐션 설치 전에 열려 있던 탭은 content script가 없으므로 주입 후 재시도 */
async function sendWithInject(message) {
  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch {
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: CONTENT.css });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT.js });
    return chrome.tabs.sendMessage(tab.id, message);
  }
}

async function onToggle() {
  const btn = $('toggle');
  btn.disabled = true;
  setHint('');
  try {
    const res = await sendWithInject({ type: 'LL_TOGGLE' });
    setStatus(res);
    if (res?.error) setHint(res.error, true);
  } catch {
    setHint('이 페이지(chrome://, 웹 스토어 등)에서는 사용할 수 없습니다.', true);
  } finally {
    btn.disabled = false;
  }
}

function setStatus(res) {
  const status = res?.status ?? 'idle';
  const el = $('status');
  el.dataset.state = status;
  if (status === 'active') {
    el.textContent = LL.sameLang(res.source, res.target)
      ? `ON · ${res.target} 읽기 모드`
      : `ON · ${res.source} → ${res.target}`;
  } else {
    el.textContent = status === 'starting' ? '준비 중…' : 'OFF';
  }
  $('toggle').textContent = status === 'active' ? '원문으로 되돌리기' : '이 페이지 번역';
}

function setHint(text, isError = false) {
  const hint = $('hint');
  hint.textContent = text;
  hint.classList.toggle('error', isError);
}

// ── 설정 ──────────────────────────────────────────────
function fillLanguageSelects() {
  const opts = (withAuto) =>
    (withAuto ? [['auto', '자동 감지']] : [])
      .concat(LL.LANGUAGES)
      .map(([code, label]) => new Option(`${label} (${code})`, code));
  $('targetLang').append(...opts(false));
  $('nativeLang').append(...opts(false));
  $('sourceLang').append(...opts(true));
}

function bindSettings() {
  for (const key of ['targetLang', 'nativeLang', 'sourceLang', 'hoverMode']) {
    $(key).addEventListener('change', (e) => LL.saveSettings({ [key]: e.target.value }));
  }
  $('hoverDelay').addEventListener('change', (e) => {
    const ms = Math.min(2000, Math.max(0, Number(e.target.value) || 0));
    e.target.value = ms;
    LL.saveSettings({ hoverDelay: ms });
  });
  $('showFab').addEventListener('change', (e) => LL.saveSettings({ showFab: e.target.checked }));
}

// ── 단어장 ────────────────────────────────────────────
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function renderWordbook(list) {
  $('wbCount').textContent = list.length ? `(${list.length})` : '';
  $('wbEmpty').hidden = list.length > 0;
  const ul = $('wordbook');
  ul.replaceChildren(
    ...list.map((w) => {
      const li = el('li');
      const top = el('div', 'wb-top');
      const del = el('button', 'wb-del', '×');
      del.title = '삭제';
      del.addEventListener('click', () => LL.removeWord(w.id));
      top.append(el('strong', '', w.word), el('span', 'wb-meaning', w.meaning || ''), del);
      li.append(top);
      if (w.sentence) li.append(el('div', 'wb-sentence', w.sentence));
      if (w.url) {
        const a = el('a', 'wb-src', safeHost(w.url));
        a.href = w.url;
        a.target = '_blank';
        a.title = w.title || w.url;
        li.append(a);
      }
      return li;
    }),
  );
}

function safeHost(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Anki 등에서 가져오기 좋은 CSV (UTF-8 BOM 포함 → 엑셀에서도 한글/일본어 안 깨짐) */
async function exportCsv() {
  const list = await LL.getWordbook();
  const header = ['word', 'meaning', 'sentence', 'original', 'lang', 'url', 'savedAt'];
  const rows = list.map((w) => [
    w.word,
    w.meaning,
    w.sentence,
    w.original,
    w.lang,
    w.url,
    new Date(w.savedAt).toISOString(),
  ]);
  const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const csv = '﻿' + [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = el('a');
  a.href = url;
  a.download = `lingo-lens-wordbook-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let clearArmed = false;
async function onClear() {
  const btn = $('clear');
  if (!clearArmed) {
    clearArmed = true;
    btn.textContent = '한 번 더 누르면 삭제';
    setTimeout(() => {
      clearArmed = false;
      btn.textContent = '전체 삭제';
    }, 3000);
    return;
  }
  clearArmed = false;
  btn.textContent = '전체 삭제';
  await LL.clearWordbook();
}
