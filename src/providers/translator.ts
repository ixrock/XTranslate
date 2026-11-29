// Base class for all translation providers
import GoogleLanguagesList from "@/providers/google.json"
import BingLanguagesList from "@/providers/bing.json"

import type React from "react";
import { observable, action } from "mobx";
import { autoBind, copyCase, CopyCaseParams, createLogger, downloadFile } from "../utils";
import { isOptionsPage, ProxyRequestPayload, ProxyResponseType } from "../extension";
import { ProviderCodeName } from "./providers";
import { getMessage } from "../i18n";
import { speakSystemTTS, ttsEngine } from "../tts";
import { settingsStore } from "../components/settings/settings.storage";
import { proxyRequest } from "../background/httpProxy.bgc";
import { getTranslationFromHistoryAction, saveToHistoryAction } from "../background/history.bgc";
import { MetricSourceEnv, sendMetric } from "../background/metrics.bgc";
import { pageTranslationStorage } from "@/user-script/page-translator";

export type LangFrom = keyof typeof GoogleLanguagesList.from & keyof typeof BingLanguagesList.from;
export type LangTo = Exclude<keyof typeof GoogleLanguagesList.to & keyof typeof BingLanguagesList.from, "auto">;

export interface ProviderLanguagesApiMap {
  from: { [locale: string]: string; auto?: string };
  to?: { [locale: string]: string };
}

export type TranslateMode = "auto" | "lookup" | "page";

export interface TranslateClientContext {
  request_id?: string;
  page_id?: string;
  segment_ids?: string[];
  visible_only?: boolean;
}

export interface TranslateParams {
  from: string;
  to: string;
  text?: string;
  texts?: string[]; // for multi-translate
  mode?: TranslateMode;
  client?: TranslateClientContext;
  internal?: boolean;
}

export interface TranslateBatchResult {
  translation: string[];
  detectedLang?: string;
}

export interface TranslatorParams {
  languages: ProviderLanguagesApiMap;
}

export abstract class Translator {
  protected static playbackId = 0;
  static readonly instances = observable.map<ProviderCodeName, Translator>([], { deep: false });
  static readonly providers = observable.map<ProviderCodeName, { new(): Translator }>([], { deep: false });

  static register(name: ProviderCodeName, ctor: { new(): Translator }) {
    this.providers.set(name, ctor);
  };

  abstract name: ProviderCodeName; // registered code name, e.g. "google"
  abstract title: string; // human readable name, e.g. "Google"
  abstract publicUrl: string; // public translation service page
  abstract apiUrl: string; // service api url
  public langFrom: Record<string, string> = {} as Record<LangFrom, string>;
  public langTo: Record<string, string> = {} as Record<LangTo, string>;
  public audio: HTMLAudioElement;
  public audioDataUrl = "";
  protected logger = createLogger({ systemPrefix: "[TRANSLATOR]" });

  protected constructor({ languages: { from: langFrom, to: langTo } }: TranslatorParams) {
    autoBind(this);

    const { auto, ...langToFallback } = langFrom;
    this.langFrom = langFrom;
    this.langTo = langTo ?? langToFallback;

    this.translate = new Proxy(this.translate, {
      apply: async (translate, callContext, [params]: [TranslateParams]): Promise<ITranslationResult> => {
        return this.#handleSingleTranslation(translate, params);
      }
    });
    this.translateMany = new Proxy(this.translateMany, {
      apply: async (translateManyInstance, callContext, [params]: [TranslateParams]): Promise<string[]> => {
        return this.#handleMultiTranslation(translateManyInstance, params);
      }
    });
  }

  abstract translate(params: TranslateParams): Promise<ITranslationResult>;

  async translateMany(params: TranslateParams): Promise<string[]> {
    this.logger.error(`translation for multi texts is not implemented for ${this.title}`);
    return [];
  }

  async translateBatch(params: TranslateParams): Promise<TranslateBatchResult> {
    return {
      translation: await this.translateMany(params),
    };
  }

  protected async request<Response>(payload: ProxyRequestPayload): Promise<Response> {
    const response = await proxyRequest<Response>(payload);

    if (isTranslationError(response)) {
      throw response;
    }
    return response as Response;
  }

  async #handleMultiTranslation(
    instanceFunc: (params: TranslateParams) => Promise<string[]>,
    params: TranslateParams,
  ): Promise<string[]> {
    const translations = await Reflect.apply(instanceFunc, this, [params]);
    return this.normalizeMany(params, translations);
  }

  protected normalizeMany(params: TranslateParams, translations: string[]): string[] {
    const { langTo, langFrom, letterCaseAutoCorrection } = pageTranslationStorage.get();
    let correctedTranslations: string[] | undefined;

    if (letterCaseAutoCorrection) {
      correctedTranslations = translations.map((sentence, index) => {
        const originalText = params.texts?.[index];

        if (!originalText) {
          return sentence;
        }

        const copyCaseParams: CopyCaseParams = {
          fromText: originalText,
          toText: sentence,
          toLocale: langTo,
          fromLocale: langFrom === "auto" ? "und" : langFrom,
        };

        try {
          return copyCase(copyCaseParams);
        } catch (err) {
          this.logger.error(`[CASE-CORRECTION]: failed to copy case for sentence: ${originalText}`, { err, params, copyCaseParams });
          return sentence;
        }
      });
    }

    this.logger.info('GOT MULTI-TRANSLATIONS', { translations, correctedTranslations });
    return correctedTranslations ?? translations;
  }

  async #handleSingleTranslation(
    instanceFunc: (params: TranslateParams) => Promise<ITranslationResult>,
    params: TranslateParams,
  ): Promise<ITranslationResult> {
    let translation = await getTranslationFromHistoryAction({ provider: this.name, ...params }) as ITranslationResult;
    if (translation) translation = this.normalize(translation, params);

    // get result via network
    if (!translation) {
      const getTranslationResult = async (customParams: Partial<TranslateParams> = {}) => {
        const reqParams = { ...params, ...customParams };
        try {
          let result = await Reflect.apply(instanceFunc, this, [reqParams]);
          return this.normalize(result, reqParams);
        } catch (err) {
          throw err;
        }
      };

      translation = await getTranslationResult();

      const reverseTranslationParams = this.swapTranslationCheck(translation);
      if (reverseTranslationParams) {
        translation = await getTranslationResult(reverseTranslationParams);
      }
    }

    // handle final output
    requestIdleCallback(() => this.handleSideEffects(translation));
    return translation;
  }

  protected get metricSource(): MetricSourceEnv {
    return isOptionsPage() ? "translate_tab" : "popup";
  }

  protected handleSideEffects(translation: ITranslationResult): ITranslationResult {
    const { originalText, langDetected } = translation;
    const { autoPlayText, historyEnabled } = settingsStore.data;

    if (autoPlayText) {
      void this.speak(originalText, langDetected);
    }
    if (historyEnabled) {
      void saveToHistoryAction({
        translation,
        source: this.metricSource,
      });
    }

    return translation;
  }

  protected normalize(result: ITranslationResult, params: TranslateParams): ITranslationResult {
    const { from: langFrom, to: langTo, text: originalText } = params;

    return {
      ...result,
      vendor: this.name,
      dictionary: result.dictionary ?? [],
      langFrom,
      langTo,
      originalText,
      langDetected: result.langDetected ?? langFrom,
    };
  }

  protected swapTranslationCheck(translationResult: ITranslationResult): Partial<TranslateParams> | undefined {
    const reverseTargetLang = settingsStore.data.langToReverse
    const { langTo, langFrom, langDetected, originalText, translation } = translationResult;
    const sameText = originalText.trim().toLowerCase() === translation.toLowerCase().trim();
    let swapParamsWith: Partial<TranslateParams>;

    if (langDetected !== langFrom && langFrom !== "auto") {
      swapParamsWith = {
        from: langDetected,
        to: langFrom,
      }
    } else if (reverseTargetLang && sameText) {
      swapParamsWith = {
        from: langTo,
        to: reverseTargetLang,
      }
    }

    if (swapParamsWith) {
      const { from, to } = swapParamsWith;
      this.logger.info(`SWAP-TRANSLATION-RESULT-WITH: from="${from}", to="${to}"`, {
        translationResult,
        reverseTargetLang,
        sameText,
      });
    }

    return swapParamsWith;
  };

  static getLangPairTitleShort(langFrom: string, langTo: string) {
    return [langFrom, langTo].join(' → ').toUpperCase();
  }

  getLangPairTitle(langFrom: string, langTo: string) {
    return [
      this.langFrom[langFrom] ?? langFrom,
      this.langTo[langTo] ?? langTo
    ].join(' → ');
  }

  speakSynth(text: string, lang?: string): SpeechSynthesisUtterance {
    try {
      return speakSystemTTS(text, { lang });
    } catch (err) {
      this.logger.error(`[TTS]: speech synthesis failed to speak: ${err}`);
    }
  }

  speak(text: string, lang?: string, ...args: any[]) {
    return this.playSpeech(text, lang, settingsStore.data.useSpeechSynthesis, ...args);
  }

  async playSpeech(text: string, lang: string | undefined, useSystemVoice: boolean, ...args: any[]): Promise<HTMLAudioElement | SpeechSynthesisUtterance | void> {
    this.stopSpeaking(); // stop previous if any
    const playbackId = Translator.playbackId;
    if (lang === "auto") {
      const detection = await chrome.i18n.detectLanguage(text).catch((): undefined => undefined);
      lang = detection?.languages.find(item => item.language !== "und")?.language;
      if (playbackId !== Translator.playbackId) return;
    }
    if (useSystemVoice) return this.speakSynth(text, lang);

    try {
      const streaming = await this.streamAudio(text, lang, ...args);
      if (playbackId !== Translator.playbackId) return;
      if (streaming) return this.audio;
    } catch (err) {
      this.logger.error(`[TTS]: streaming failed: ${err}`);
    }

    if (playbackId !== Translator.playbackId) return;
    try {
      const audioBinary = await this.getAudioBlob(text, lang, ...args);
      if (playbackId !== Translator.playbackId) return;
      if (!audioBinary) return this.speakSynth(text, lang);

      this.audio = document.createElement("audio");
      this.audio.src = this.audioDataUrl = URL.createObjectURL(audioBinary);
      await this.audio.play();

      void sendMetric("tts_played", {
        source: this.metricSource,
        provider: this.name,
        lang,
      });
      return this.audio;
    } catch (error) {
      if (playbackId !== Translator.playbackId) return;
      void sendMetric("tts_error", {
        error: String(error?.message) ?? "Unknown TTS error",
        source: this.metricSource,
        provider: this.name,
        lang,
      });
      return this.speakSynth(text, lang);
    }
  }

  protected async getAudioBlob(text: string, lang?: string, ...args: any[]): Promise<Blob | undefined> {
    const audioUrl = this.getAudioUrl(text, lang);
    const audioFile = await this.getAudioFile(text, lang, ...args);

    if (!(audioUrl || audioFile)) {
      return;
    }

    return audioFile ?? await this.request<Blob>({
      url: audioUrl,
      responseType: ProxyResponseType.BLOB
    });
  }

  async downloadAudio(text: string, lang?: string, ...args: any[]): Promise<Blob | undefined> {
    const audioBlob = await this.getAudioBlob(text, lang, ...args);
    if (!audioBlob) return;

    const type = audioBlob.type || "audio/mpeg";
    const extension = type === "audio/mpeg" ? "mp3" : (type.split("/")[1] ?? "mp3");
    const sanitizedText = text
      .trim()
      .replace(/\s+/g, " ")
      .replace(/[\\/:*?"<>|\x00-\x1F]/g, "")
      .slice(0, 48)
      .replace(/\s+/g, "_") || "tts";
    const filename = `xtranslate-${this.name}-${lang ?? "auto"}-${sanitizedText}.${extension}`;

    downloadFile(filename, audioBlob, type);
    return audioBlob;
  }

  isSpeaking(): boolean {
    const mediaFile = this.audio && !(this.audio.paused || this.audio.ended);
    return mediaFile ?? ttsEngine().speaking;
  }

  @action
  pauseSpeaking(toggle = true) {
    const pause = () => {
      this.audio?.pause();
      ttsEngine().pause();
    };
    const resume = () => {
      this.audio?.play();
      ttsEngine().resume();
    }
    if (toggle) {
      const isPaused = this.audio ? this.audio.paused : ttsEngine().paused;
      if (isPaused) {
        resume();
      } else {
        pause();
      }
    } else {
      pause();
    }
  }

  stopSpeaking() {
    Translator.playbackId++;
    this.logger.info(`[TTS]: stop speaking`);
    getTranslators().forEach(translator => translator.audio?.pause());
    ttsEngine().cancel();
    URL.revokeObjectURL(this.audioDataUrl);
    this.audio = undefined;
  }

  async getAudioFile(text: string, lang?: string, ...otherParams: any[]): Promise<Blob> {
    return;
  }

  async streamAudio(text: string, lang?: string, ...otherParams: any[]): Promise<boolean> {
    return false;
  }

  getAudioUrl(text: string, lang?: string): string {
    return;
  }

  canTranslate(langFrom: string, langTo: string) {
    return !!(this.langFrom[langFrom] && this.langTo[langTo]);
  }

  canTranslateFullPage(): boolean {
    return Translator.prototype.translateMany !== this.constructor.prototype.translateMany;
  }

  getSupportedLanguages(desired: { langFrom: string, langTo: string }) {
    let { langFrom, langTo } = desired;
    if (!this.langFrom[langFrom]) {
      const firstLangFrom = Object.keys(this.langFrom)[0];
      langFrom = firstLangFrom ?? "auto";
    }
    if (!this.langTo[langTo]) {
      const navLang = navigator.language;
      const firstLangTo = Object.keys(this.langTo)[0];
      langTo = [navLang, navLang.split("-")[0], "en"].find(lang => this.langTo[lang]) ?? firstLangTo;
    }
    return { langFrom, langTo }
  }

  isAvailable(): boolean {
    return true;
  }

  protected setupApiKey(saveKeyCallback: (key: string) => void) {
    const key = window.prompt(getMessage("auth_setup_key_info", { provider: this.title }));
    if (key) saveKeyCallback(key);
  }

  protected sanitizeApiKey(apiKey: string) {
    if (!apiKey) return "";
    const tail = 4;
    return apiKey.substring(0, tail) + "*-*" + apiKey.substring(apiKey.length - tail);
  }
}

export interface ITranslationResult {
  // auto-added normalized fields
  vendor?: ProviderCodeName
  langFrom?: string
  langTo?: string
  originalText?: string

  // should be provided from api response in `translate(params)`
  translation: string
  langDetected?: string
  transcription?: string
  spellCorrection?: string
  dictionary?: ITranslationDictionary[];
  sourceLanguages?: string[]; // all detected languages when "auto-detect" is used
}

export interface ITranslationDictionary {
  wordType: string
  transcription?: string
  meanings: ITranslationDictionaryMeaning[]
}

export interface ITranslationDictionaryMeaning {
  word: string // translation
  translation: string[] // similar words in source lang
  examples?: string[][] // examples in source lang
}

export interface ITranslationError {
  statusCode: number;
  message: React.ReactNode;
}

export function isTranslationResult(data: ITranslationResult | unknown): data is ITranslationResult {
  const result = data as ITranslationResult;
  return !!(getTranslator(result?.vendor) && result?.translation);
}

export function isTranslationError(error: Error | ITranslationError | unknown): error is ITranslationError {
  const httpStatus = (error as ITranslationError)?.statusCode;
  return Number.isInteger(httpStatus) && !(httpStatus >= 200 && httpStatus < 300);
}

export function isRTL(lang: string) {
  return [
    "ar", // arabic
    "he", // hebrew (bing)
    "iw", // hebrew (google)
    "fa", // persian
    "ur", // urdu
  ].includes(lang);
}

export function getAllLanguages(): Record<LangTo, string> {
  const langs = { ...GoogleLanguagesList.from, ...BingLanguagesList.from };
  delete langs.auto;
  return langs;
}

export function getTranslators(): Translator[] {
  return Array.from(Translator.providers.keys()).map(getTranslator);
}

export function getTranslator<T extends Translator>(name: ProviderCodeName): T | undefined {
  const Provider = Translator.providers.get(name);
  if (!Translator.instances.has(name) && Provider) {
    Translator.instances.set(name, new Provider());
  }
  return Translator.instances.get(name) as T;
}

export function getNextTranslator(lastUsedProvider: ProviderCodeName, langFrom: string, langTo: string, reverse = false) {
  let translator: Translator;
  const providers = getTranslators();
  const translators: Translator[] = [];
  const index = providers.findIndex(translator => translator.name === lastUsedProvider);
  const beforeCurrent = providers.slice(0, index);
  const afterCurrent = providers.slice(index + 1);
  if (reverse) {
    translators.push(...beforeCurrent.reverse(), ...afterCurrent.reverse());
  } else {
    translators.push(...afterCurrent, ...beforeCurrent)
  }
  while ((translator = translators.shift())) {
    if (translator.canTranslate(langFrom, langTo) && translator.isAvailable()) {
      return translator;
    }
  }
  return null;
}
