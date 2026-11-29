import { createIsomorphicAction, MessageType } from "@/extension";
import { createStorage } from "@/storage";
import { removeFromExternalStorage, writeToExternalStorage } from "@/background/storage.bgc";
import { settingsStore, type SettingsStorageModel } from "../settings/settings.storage";

export type LanguagePair = [from: string, to: string];
const key = "language_pairs";
const synced = createStorage<LanguagePair[] | null>(key, { area: "sync", defaultValue: null });
const local = createStorage<LanguagePair[] | null>(key, { area: "local", defaultValue: null });

export function loadLanguagePairs() {
  return Promise.all([synced.load(), local.load()]);
}

export function getLanguagePairs(): LanguagePair[] {
  return local.get() ?? synced.get() ?? settingsStore.data.languagePairs ?? [];
}

type Edit = { pair: LanguagePair; save: boolean } | { replace: LanguagePair[] };

export const editLanguagePairs = createIsomorphicAction({
  messageType: MessageType.EDIT_LANGUAGE_PAIRS,
  handler: (edit: Edit) => navigator.locks.request(key, async () => {
    const [cloud, device] = await Promise.all([
      chrome.storage.sync.get<{ language_pairs?: LanguagePair[]; settings?: SettingsStorageModel }>([key, "settings"]),
      chrome.storage.local.get<{ language_pairs?: LanguagePair[] }>(key),
    ]);
    let pairs = device[key] ?? cloud[key] ?? cloud.settings?.languagePairs ?? [];
    if ("replace" in edit) {
      if (!Array.isArray(edit.replace) || !edit.replace.every(pair =>
        Array.isArray(pair) && pair.length === 2 && pair.every(code => typeof code === "string" && code.length))) {
        throw new Error("Invalid language pairs");
      }
      pairs = [...new Map(edit.replace.map(pair => [JSON.stringify(pair), pair])).values()];
    } else {
      const index = pairs.findIndex(([from, to]) => from === edit.pair[0] && to === edit.pair[1]);
      if (edit.save === (index !== -1)) return;
      if (edit.save) pairs.push(edit.pair);
      else pairs.splice(index, 1);
    }
    // A large collection must not prevent Chrome from saving the user's other synced preferences.
    try {
      await writeToExternalStorage({ key, area: "sync", state: pairs });
    } catch (error) {
      if (!/quota|max_write_operations/i.test(String(error))) throw error;
      await writeToExternalStorage({ key, area: "local", state: pairs });
      return;
    }
    if (device[key]) await removeFromExternalStorage({ key, area: "local" });
  }),
});
