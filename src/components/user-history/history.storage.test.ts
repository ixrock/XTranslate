import { generateId, getHistoryItemId, historyStorage, importHistory, toHistoryItem } from "./history.storage";
import { ProviderCodeName } from "../../providers/providers";

jest.mock("@/storage", () => ({
  createStorage: (_key: string, options: { defaultValue: unknown }) => ({ get: () => options.defaultValue }),
}), { virtual: true });
jest.mock("@/utils/downloadFile", () => ({}), { virtual: true });
jest.mock("@/providers/translator", () => ({}), { virtual: true });

it("imports legacy objects and tuple exports as separate providers for the same language pair", () => {
  const id = generateId("around", "en", "ru");
  importHistory({ vendor: "google", date: 1, from: "en", to: "ru", text: "around", tr: "вокруг", dict: [] });
  importHistory([2, "bing", "en", "ru", "around", "около", "", []]);
  const records = historyStorage.get().translations[id];
  expect(toHistoryItem(records.google).translation).toBe("вокруг");
  expect(toHistoryItem(records.bing).translation).toBe("около");
  expect(getHistoryItemId({ vendor: ProviderCodeName.GOOGLE, originalText: "around", langFrom: "en", langTo: "ru", translation: "вокруг" })).toBe(id);
});
