import { createStorage } from "../storage";
import { createIsomorphicAction, getActiveTab, getURL, MessageType } from "../extension";
import type { TranslationWindowState } from "../navigation";

export const activeTabStorage = createStorage("active_tab", {
  defaultValue: {
    tabId: 0,
    title: "",
    url: "",
  },
});

export function initActiveTabWatcher() {
  chrome.tabs.onActivated.addListener(onTabActivated);
  chrome.tabs.onUpdated.addListener(onTabUpdated);
  chrome.tabs.onRemoved.addListener(clearWindowState);

  return () => {
    chrome.tabs.onActivated.removeListener(onTabActivated);
    chrome.tabs.onUpdated.removeListener(onTabUpdated);
    chrome.tabs.onRemoved.removeListener(clearWindowState);
  };
}

async function onTabActivated() {
  await activeTabStorage.load();

  const { id: tabId, title, url } = await getActiveTab();
  activeTabStorage.merge({ tabId, title, url });
}

async function onTabUpdated(updatedTabId: number, { url, title }: chrome.tabs.OnUpdatedInfo) {
  await activeTabStorage.load();

  const activeTab = activeTabStorage.get();

  if (activeTab.tabId === updatedTabId) {
    if (url) activeTab.url = url;
    if (title) activeTab.title = title;
  }
}

function clearWindowState(tabId: number) {
  void chrome.storage.session.remove("translation-window:" + tabId);
}

export const openTranslationWindow = createIsomorphicAction({
  messageType: MessageType.OPEN_TRANSLATION_WINDOW,
  async handler(state?: TranslationWindowState) {
    const url = getURL("options.html?page=translate");
    const win = await chrome.windows.create({ url: state ? "about:blank" : url, type: "popup", width: 650, height: 700, focused: true });
    if (!state) return;
    // Store the result before loading the page. Opening this window can immediately close the toolbar popup.
    const tabId = win.tabs[0].id;
    try {
      await chrome.storage.session.set({ ["translation-window:" + tabId]: state });
      await chrome.tabs.update(tabId, { url: url + "&reader=1" });
    } catch (error) {
      clearWindowState(tabId);
      await chrome.windows.remove(win.id).catch(() => { /* the user already closed it */ });
      throw error;
    }
  },
});
