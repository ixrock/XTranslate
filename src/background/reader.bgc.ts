import { createIsomorphicAction, getURL, MessageType } from "@/extension";
import type { ITranslationResult } from "@/providers";
import type { TranslationPageParams } from "@/navigation";

export interface ReaderContent {
  params: TranslationPageParams;
  translation?: ITranslationResult;
  summary?: string;
}

function readerKey(tabId: number) { return "reader:" + tabId; }

export function clearReaderOnClose(tabId: number) {
  void chrome.storage.session.remove(readerKey(tabId));
}

export const openReader = createIsomorphicAction({
  messageType: MessageType.OPEN_READER,
  async handler(content: ReaderContent) {
    const win = await chrome.windows.create({ url: "about:blank", type: "popup", width: 650, height: 700, focused: true });
    const tab = win.tabs[0];
    try {
      await chrome.storage.session.set({ [readerKey(tab.id)]: content });
      await chrome.tabs.update(tab.id, { url: getURL("options.html?page=translate&reader=1") });
    } catch (error) {
      await chrome.windows.remove(win.id);
      throw error;
    }
  },
});

export async function readOpenedContent(): Promise<ReaderContent | undefined> {
  const tab = await chrome.tabs.getCurrent();
  if (!tab?.id) return;
  const key = readerKey(tab.id);
  const content = (await chrome.storage.session.get(key))[key] as ReaderContent;
  await chrome.storage.session.remove(key);
  return content;
}
