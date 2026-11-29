// Text-to-speech system APIs

import { settingsStore } from "@/components/settings/settings.storage";

export interface SystemTTSVoice extends SpeechSynthesisVoice {
}

export interface SpeakSystemTTSParams {
  lang?: string;
  voiceIndex?: number;
  speed?: number; /* 0-1, default: 0.75*/
  onStart?(): void;
  onPause?(): void;
  onResume?(): void;
  onEnd?(): void;
}

export function ttsEngine() {
  return speechSynthesis;
}

export function speakSystemTTS(text: string, params: SpeakSystemTTSParams = {}): SpeechSynthesisUtterance {
  const {
    voiceIndex = settingsStore.data.systemTTSEngineVoiceIndex,
    speed = 0.75,
    onStart, onPause, onResume, onEnd,
  } = params;

  const voices = ttsEngine().getVoices();
  const preferred = voices[voiceIndex];
  const lang = params.lang?.replaceAll("_", "-").toLowerCase();
  const candidates = preferred ? [preferred, ...voices] : voices;
  const voice = lang ? candidates.find(v => v.lang.toLowerCase().replaceAll("_", "-") === lang)
    ?? candidates.find(v => v.lang.toLowerCase().split(/[-_]/)[0] === lang.split("-")[0]) : preferred;
  const utterance = new SpeechSynthesisUtterance(text);
  if (lang) utterance.lang = lang;
  if (voice) utterance.voice = voice;
  utterance.rate = speed;
  utterance.onstart = onStart;
  utterance.onpause = onPause;
  utterance.onresume = onResume;
  utterance.onend = onEnd;

  ttsEngine().cancel();
  ttsEngine().speak(utterance);

  return utterance;
}

export async function getTTSVoices(): Promise<SystemTTSVoice[]> {
  return new Promise((resolve) => {
    // for some reason `speechSynthesis.getVoices()` not available immediately
    const voices = speechSynthesis.getVoices();
    if (voices.length) {
      resolve(voices);
    } else {
      speechSynthesis.onvoiceschanged = () => {
        resolve(speechSynthesis.getVoices());
      };
    }
  });
}
