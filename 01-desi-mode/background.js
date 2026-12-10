// Shows how many words were swapped on the current tab as a badge.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "desi-count" || !sender.tab) return;
  const tabId = sender.tab.id;
  const text = msg.count > 999 ? "999+" : msg.count > 0 ? String(msg.count) : "";
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#FF7A00" });
  chrome.action.setBadgeText({ tabId, text });
});
