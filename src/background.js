// 탭별로 번역이 켜져 있으면 툴바 아이콘에 ON 배지를 단다. (탭 이동 시 Chrome이 배지를 자동으로 지움)
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'LL_STATUS' || sender.tab?.id == null) return;
  const tabId = sender.tab.id;
  const on = msg.status === 'active';
  chrome.action.setBadgeText({ tabId, text: on ? 'ON' : '' });
  if (on) chrome.action.setBadgeBackgroundColor({ tabId, color: '#4f46e5' });
});
