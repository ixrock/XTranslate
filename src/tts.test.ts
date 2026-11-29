import { speakSystemTTS } from "./tts";

jest.mock("@/components/settings/settings.storage", () => ({
  settingsStore: { data: { systemTTSEngineVoiceIndex: 0 } },
}), { virtual: true });

const voices = ["en-GB", "ru-RU", "en-US"].map(lang => ({ lang }));

beforeEach(() => {
  Object.assign(globalThis, {
    SpeechSynthesisUtterance: class { constructor(public text: string) {} },
    speechSynthesis: { getVoices: () => voices, cancel: jest.fn(), speak: jest.fn() },
  });
});

it.each([
  ["ru", "ru-RU"],
  ["en-US", "en-US"],
  ["en", "en-GB"],
  ["de", undefined],
  [undefined, "en-GB"],
])("selects a system voice for %s", (lang, expected) => {
  const utterance = speakSystemTTS("sample", { lang });
  expect(utterance.voice?.lang).toBe(expected);
  expect(utterance.lang).toBe(lang?.toLowerCase());
});

it("passes the language to the engine when its voice list is still empty", () => {
  jest.spyOn(speechSynthesis, "getVoices").mockReturnValue([]);
  const utterance = speakSystemTTS("bonjour", { lang: "fr" });
  expect(utterance.lang).toBe("fr");
  expect(speechSynthesis.speak).toHaveBeenCalledWith(utterance);
});
