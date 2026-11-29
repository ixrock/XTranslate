import "./input-translation.scss";
import React, { Fragment } from "react";
import isEqual from "lodash/isEqual";
import { comparer, action, makeObservable, observable, reaction, type IReactionDisposer } from "mobx";
import { observer } from "mobx-react";
import { getTranslator, getXTranslatePro, isRTL, type ITranslationError, type ITranslationResult, ProviderCodeName, Translator } from "@/providers";
import { getUrlParams, takeTranslationWindowState, type TranslationPageParams } from "@/navigation";
import { createStorage } from "@/storage";
import { getMessage } from "@/i18n";
import { materialIcons } from "@/config";
import { saveToFavoritesAction } from "@/background/history.bgc";
import { getSelectedTextAction } from "@/background/selected-text.bgc";
import { openTranslationWindow } from "@/background/tabs.bgc";
import { sendMetric } from "@/background/metrics.bgc";
import { userStore } from "@/pro";
import { getTranslationResultText } from "../copy-to-clipboard-icon";
import { isFavorite } from "../user-history/favorites.storage";
import { SelectLanguage } from "../select-language";
import { SelectProvider } from "../select-provider";
import { Icon } from "../icon";
import { Spinner } from "../spinner";
import { settingsStore } from "../settings/settings.storage";
import { SummaryExample } from "../popup/summary-example";

const lastInputText = createStorage<string>("last_input_text");
const compactSummaryLength = 280;

function focusSourceText(input: HTMLTextAreaElement | null) {
  input?.focus();
}

@observer
export class InputTranslation extends React.Component {
  private stopRoute: IReactionDisposer;
  private stopAuto: IReactionDisposer;
  private stopDefaults: IReactionDisposer;
  private autoTimer?: ReturnType<typeof setTimeout>;
  private copyTimer?: ReturnType<typeof setTimeout>;
  private revision = 0;
  private pendingTranslation?: Promise<void>;
  private initialized = false;
  private lastRoute = 0;

  @observable.ref params: TranslationPageParams;
  @observable.ref translation?: ITranslationResult;
  @observable.ref error?: ITranslationError;
  @observable summarized = "";
  @observable isLoading = false;
  @observable isSummarizing = false;
  @observable showExample = false;
  @observable copied = false;
  @observable.ref speech?: { side: "source" | "target" };
  @observable isPaused = false;

  constructor(props: object) {
    super(props);
    makeObservable(this);
    const { vendor, langFrom, langTo } = settingsStore.data;
    this.params = { page: "translate", provider: vendor, from: langFrom, to: langTo, text: "" };
  }

  componentDidMount() {
    this.stopRoute = reaction(() => getUrlParams<TranslationPageParams & { reader?: string }>(), route => {
      if (route.page === "translate") void this.restore(route);
    }, { fireImmediately: true, equals: comparer.structural });
    this.stopDefaults = reaction(() => [settingsStore.data.vendor, settingsStore.data.langFrom, settingsStore.data.langTo] as const,
      ([provider, from, to]) => { if (!this.params.text) this.update({ provider, from, to }); }, { equals: comparer.structural });
    this.stopAuto = reaction(() => [this.params, settingsStore.data.textInputAutoTranslateEnabled, settingsStore.data.textInputTranslateDelayMs, getUrlParams().page],
      () => this.scheduleTranslation());
  }

  componentWillUnmount() {
    this.stopRoute();
    this.stopAuto();
    this.stopDefaults();
    this.revision++;
    this.lastRoute++;
    clearTimeout(this.autoTimer);
    clearTimeout(this.copyTimer);
    if (this.speech) getTranslator(this.params.provider).stopSpeaking();
  }

  private async restore(route: TranslationPageParams & { reader?: string }) {
    if (this.initialized && route.text === undefined && !route.reader) return;
    const ticket = ++this.lastRoute;
    const revision = this.revision;
    const alreadyInitialized = this.initialized;
    this.initialized = true;
    const reader = route.reader && await takeTranslationWindowState();
    if (ticket !== this.lastRoute || revision !== this.revision) return;
    if (reader) {
      this.update(reader.params);
      this.translation = reader.translation;
      this.summarized = reader.summary ?? "";
      return;
    }
    if (route.reader && alreadyInitialized) return;
    if (route.text !== undefined) {
      const { provider, from, to, text } = route;
      this.update({ provider: provider ?? this.params.provider, from: from ?? this.params.from, to: to ?? this.params.to, text });
      return;
    }
    const [, selected] = await Promise.all([lastInputText.load(), getSelectedTextAction()]);
    if (ticket !== this.lastRoute || revision !== this.revision) return;
    const text = selected || (settingsStore.data.rememberLastText && lastInputText.get()) || "";
    if (text) this.update({ text });
  }

  private scheduleTranslation() {
    clearTimeout(this.autoTimer);
    if (getUrlParams().page === "translate" && settingsStore.data.textInputAutoTranslateEnabled && this.params.text.trim() && !this.translation) {
      this.autoTimer = setTimeout(() => void this.translate(), settingsStore.data.textInputTranslateDelayMs);
    }
  }

  @action.bound
  update(change: Partial<TranslationPageParams>) {
    const next = { ...this.params, ...change };
    if (isEqual(next, this.params)) return;
    if (this.speech) getTranslator(this.params.provider).stopSpeaking();
    this.revision++;
    this.params = next;
    this.pendingTranslation = undefined;
    this.translation = undefined;
    this.error = undefined;
    this.summarized = "";
    this.speech = undefined;
    this.isLoading = this.isSummarizing = this.showExample = this.copied = this.isPaused = false;
  }

  onProviderChange = (provider: ProviderCodeName) => {
    if (provider === ProviderCodeName.XTRANSLATE_PRO && !userStore.isProActive) {
      userStore.showSubscribeDialog();
      return;
    }
    const { from: langFrom, to: langTo } = this.params;
    const langs = getTranslator(provider).getSupportedLanguages({ langFrom, langTo });
    this.update({ provider, from: langs.langFrom, to: langs.langTo });
    settingsStore.setProvider(provider);
    Object.assign(settingsStore.data, langs);
  };

  private translateText(text: string) {
    this.update({ text });
    return this.translate();
  }

  translate() {
    if (!this.params.text.trim() || this.translation) return;
    if (!this.pendingTranslation) this.pendingTranslation = this.requestTranslation();
    return this.pendingTranslation;
  }

  private async requestTranslation() {
    const { provider, from, to, text } = this.params;
    const revision = this.revision;
    this.isLoading = true;
    this.error = undefined;
    try {
      const result = await getTranslator(provider).translate({ from, to, text: text.trim(), mode: "lookup" });
      if (revision !== this.revision) return;
      this.translation = result;
      void sendMetric("translate_used", { source: "translate_tab", provider, lang_from: from, lang_to: to });
    } catch (error) {
      if (revision !== this.revision) return;
      this.error = error;
      void sendMetric("translate_error", { source: "translate_tab", provider, lang_from: from, lang_to: to, error: String(error?.message ?? error) });
    } finally {
      if (revision === this.revision) {
        this.isLoading = false;
        this.pendingTranslation = undefined;
      }
    }
  }

  private async speak(side: "source" | "target") {
    const { provider, from } = this.params;
    const translator = getTranslator(provider);
    if (this.speech?.side === side) {
      this.isPaused = !this.isPaused;
      translator.pauseSpeaking();
      return;
    }
    const text = side === "source" ? this.params.text : this.translation?.translation;
    if (!text) return;
    const lang = side === "source" ? this.translation?.langDetected ?? from : this.translation.langTo;
    const playback = this.speech = { side };
    this.isPaused = false;
    const reset = () => { if (this.speech === playback) this.speech = undefined; };
    try {
      const media = await translator.speak(text, lang);
      if (this.speech !== playback) return;
      if (media) {
        media.addEventListener("end", reset, { once: true });
        media.addEventListener("ended", reset, { once: true });
        media.addEventListener("error", reset, { once: true });
        if (this.isPaused) translator.pauseSpeaking(false);
      } else reset();
    } catch { reset(); }
  }

  private speechButton(side: "source" | "target") {
    const label = getMessage(side === "source" ? "listen_original" : "listen_translation");
    return <button className="workspace-action" title={label} aria-label={label} aria-pressed={this.speech?.side === side && !this.isPaused}
      onClick={() => void this.speak(side)}>
      <Icon small material={this.speech?.side === side && !this.isPaused ? "pause" : "volume_up"}/>{getMessage("tts_button")}
    </button>;
  }

  summarize = async () => {
    if (!this.params.text.trim() || this.isSummarizing) return;
    if (!userStore.isProActive) { this.showExample = !this.showExample; return; }
    this.isSummarizing = true;
    this.error = undefined;
    const revision = this.revision;
    try {
      const result = await getXTranslatePro().summarize({ text: this.params.text, targetLang: this.params.to });
      if (revision === this.revision) this.summarized = result;
    } catch (err) {
      if (revision === this.revision) this.error = err;
    } finally {
      if (revision === this.revision) this.isSummarizing = false;
    }
  };

  private copy = async () => {
    const revision = this.revision;
    try {
      await navigator.clipboard.writeText(getTranslationResultText(this.translation));
      if (revision !== this.revision) return;
      this.copied = true;
      clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => this.copied = false, 2000);
    } catch (error) { this.error = error; }
  };

  renderTranslationResult() {
    const { langTo, langDetected, translation, originalText, transcription, dictionary = [], spellCorrection, sourceLanguages, vendor } = this.translation;
    const translator = getTranslator(vendor);
    const favorite = isFavorite(this.translation);
    return <section className="result-card" aria-label={getMessage("result_text")}>
      <div className="card-heading"><span>{getMessage("result_text")}</span><small>{Translator.getLangPairTitleShort(langDetected, langTo)}</small></div>
      <p className="value" dir={isRTL(langTo) ? "rtl" : "ltr"}>{translation}</p>
      {transcription && <p className="transcription">[{transcription}]</p>}
      <div className="result-actions">
        <button className="workspace-action primary" onClick={this.copy}><Icon small material={this.copied ? "check" : materialIcons.copyTranslation}/>{getMessage(this.copied ? "copied_action" : "copy_action")}</button>
        {this.speechButton("target")}
        <button className="workspace-action" aria-pressed={favorite} onClick={() => void saveToFavoritesAction({ item: this.translation, isFavorite: !favorite, source: "translate_tab" })}>
          <Icon small material={favorite ? "bookmark" : "bookmark_border"}/>{getMessage(favorite ? "saved_item" : "save_item")}
        </button>
        {vendor === ProviderCodeName.XTRANSLATE_PRO && <button className="workspace-action" title={getMessage("popup_download_tts_icon_title")}
          aria-label={getMessage("popup_download_tts_icon_title")} onClick={() => translator.downloadAudio(originalText, langDetected)}><Icon small material="audio_file"/></button>}
      </div>
        {spellCorrection ? (
          <div className="spell-correction">
            {getMessage("spell_correction", {
              suggestion: (
                <button type="button" key="correction" className="link" onClick={() => this.translateText(spellCorrection)}>
                  {spellCorrection}
                </button>
              )
            })}
          </div>
        ) : null}
        {sourceLanguages?.length > 0 && (
          <div className="source-languages">
            {`${getMessage("translate_also_from")}: `}
            {sourceLanguages.map(lang => {
              if (lang === langDetected) return; // skip language for current results
              return (
                <button type="button" key={lang} className="link" onClick={() => this.update({ from: lang })}>
                  {translator.langFrom[lang]}
                </button>
              )
            })}
          </div>
        )}
        {dictionary.length > 0 && <details className="dictionary"><summary>{getMessage("dictionary_title")}</summary><table>
          <tbody>
          {dictionary.map(({ wordType, meanings }) => {
            return (
              <Fragment key={wordType}>
                <tr>
                  <td className="word-type" colSpan={2}>{wordType}</td>
                </tr>
                {meanings.map(meaning => {
                  const examples: React.ReactNode = meaning.examples
                    ? meaning.examples.map((example, index) => <p key={index}>{example.join(" - ")}</p>)
                    : "";
                  return (
                    <tr key={meaning.word}>
                      <td className="word">
                        <button type="button" className="link" onClick={action(() => {
                          this.update({ from: langTo, to: langDetected, text: meaning.word });
                          void this.translate();
                        })}>
                          {meaning.word}
                        </button>{" "}
                        {examples && <Icon small material="info_outline" tooltip={examples}/>}
                      </td>
                      <td className="word-meanings">
                        {meaning.translation.map((word, i, list) => {
                          const last = i === list.length - 1;
                          return [
                            <button key={i} type="button" className="link" onClick={() => this.translateText(word)}>{word}</button>,
                            !last ? ", " : null
                          ];
                        })}
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            )
          })}
          </tbody>
        </table></details>}

    </section>;
  }

  render() {
    const { provider, from, to, text } = this.params;
    const canTranslate = Boolean(text.trim());
    return <main className="InputTranslation">
      <SelectLanguage provider={provider} from={from} to={to} translation={this.translation} onChange={({ langFrom, langTo }) => {
        this.update({ from: langFrom, to: langTo });
        if (provider === settingsStore.data.vendor) Object.assign(settingsStore.data, { langFrom, langTo });
      }}/>
      <section className="source-card">
        <div className="card-heading"><label htmlFor="source-text">{getMessage("original_text")}</label>
          <button className="quiet-icon" title={getMessage("open_in_window")} aria-label={getMessage("open_in_window")}
            onClick={() => void openTranslationWindow({ params: this.params, translation: this.translation, summary: this.summarized })}><Icon small material="open_in_new"/></button></div>
        <textarea id="source-text" dir="auto" ref={getUrlParams().page === "translate" ? focusSourceText : null}
          rows={3} value={text} placeholder={getMessage("text_field_placeholder")}
          onChange={e => {
            this.update({ text: e.target.value });
            const text = e.target.value;
            if (settingsStore.data.rememberLastText) void lastInputText.load().then(() => {
              if (this.params.text === text && settingsStore.data.rememberLastText) lastInputText.set(text);
            });
          }}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void this.translate(); }
          }}/>
        <div className="source-actions">
          {!this.translation && (!settingsStore.data.textInputAutoTranslateEnabled || this.error) && <button className="workspace-action primary"
            disabled={!canTranslate || this.isLoading} aria-keyshortcuts="Enter" onClick={() => void this.translate()}>
            {getMessage("translate_button")} <kbd>Enter</kbd>
          </button>}
          {canTranslate && this.speechButton("source")}
          <div className="provider-row"><SelectProvider aria-label={getMessage("settings_translation_provider_select_title")} value={provider}
            onChange={this.onProviderChange} filter={p => p.isAvailable()}/></div>
        </div>
      </section>
      <div className="result-region" aria-live="polite" aria-busy={this.isLoading || this.isSummarizing}>
        {(this.isLoading || this.isSummarizing) && <Spinner center/>}
        {this.translation && this.renderTranslationResult()}
        {this.summarized && <section className="result-card"><h2>{getMessage("summary_title")}</h2><p dir={isRTL(to) ? "rtl" : "ltr"}>{this.summarized}</p></section>}
        {this.error && <p role="alert" className="translation-error">{this.error.message ?? String(this.error)}</p>}
      </div>
      {canTranslate && <div className={text.length >= compactSummaryLength ? "summary-action featured" : "summary-action"}>
        <button className="workspace-action" onClick={this.summarize} disabled={this.isSummarizing}><Icon small material="auto_awesome"/>{getMessage("summarize_button")} <small>Pro</small></button>
        {this.showExample && <SummaryExample/>}
      </div>}
    </main>;
  }
}
