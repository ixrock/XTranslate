import * as styles from "./popup.module.scss"

import React, { CSSProperties } from "react";
import { computed, makeObservable } from "mobx";
import { observer } from "mobx-react";
import { materialIcons } from "@/config";
import { cssNames, prevDefault } from "@/utils";
import { toCssColor } from "@/utils/toCssColor";
import { TranslatePayload } from "@/extension";
import { freeTrialStorage, getAllLanguages, getTranslator, getTranslators, getXTranslatePro, isRTL, ITranslationError, ITranslationResult, LangTo, ProviderCodeName } from "@/providers";
import { Icon } from "../icon";
import { userStore } from "@/pro";
import { sendMetric } from "@/background/metrics.bgc";
import { settingsStore } from "../settings/settings.storage";
import { LanguagePairs } from "../select-language/language-pairs";
import { cardColors, themeStore } from "../theme-manager/theme.storage";
import { isFavorite } from "../user-history/favorites.storage";
import { getLocale, getMessage } from "@/i18n";
import { saveToFavoritesAction } from "@/background/history.bgc";
import { CopyToClipboardIcon } from "../copy-to-clipboard-icon";
import { SummaryExample } from "./summary-example";
import { openTranslationWindow } from "@/background/tabs.bgc";
import { Tooltip } from "@/components/tooltip";
import { Button } from "@/components/button";

export interface PopupProps extends React.HTMLProps<any> {
  previewMode?: boolean;
  showSummaryExample?: boolean;
  isSummarizing?: boolean;
  changingPair?: boolean;
  onContentResize?(): void;
  lastParams: TranslatePayload | undefined;
  translation: ITranslationResult | undefined;
  error: Partial<ITranslationError> | undefined;
  summarized?: string;
  onProviderChange?(name: ProviderCodeName): void;
  onPairChange?(from: string, to: string): void;
  summarize?(evt: React.MouseEvent): Promise<void>;
  aiDemoTranslation?: boolean;
  aiDemoTranslationRequest?(evt: React.MouseEvent): void;
}

@observer
export class Popup extends React.Component<PopupProps> {
  private elemRef = React.createRef<HTMLDivElement>();
  private resize?: ResizeObserver;

  componentDidMount() {
    if (this.props.onContentResize) {
      this.resize = new ResizeObserver(this.props.onContentResize);
      this.resize.observe(this.elem);
    }
  }

  componentWillUnmount() { this.resize?.disconnect(); }

  static get translationMock(): ITranslationResult {
    return {
      vendor: settingsStore.data.vendor,
      langFrom: "en",
      langTo: settingsStore.data.langTo,
      translation: getMessage("popup_demo_translation"),
      dictionary: [
        {
          wordType: getMessage("popup_demo_dictionary_noun"),
          meanings: [
            {
              word: getMessage("popup_demo_dictionary_values"),
              translation: []
            }
          ]
        }
      ]
    }
  }

  constructor(props: PopupProps) {
    super(props);
    makeObservable(this);
  }

  get elem() {
    return this.elemRef.current;
  }

  get settings() {
    return settingsStore.data;
  }

  get isFavorite() {
    return !this.props.previewMode && isFavorite(this.translation);
  }

  get isVisible() {
    const { summarized, error } = this.props;
    return this.props.changingPair || (error ?? this.translation ?? summarized);
  }

  get translation(): ITranslationResult | undefined {
    if (this.props.previewMode) {
      return Popup.translationMock;
    }
    return this.props.translation;
  }

  get popupStyle(): CSSProperties {
    const {
      bgcMain, bgcLinear, bgcSecondary,
      borderRadius, fontFamily, fontSize, textColor,
      borderWidth, borderStyle, borderColor,
      textShadowRadius, textShadowColor, textShadowOffsetX, textShadowOffsetY,
      boxShadowColor, boxShadowBlur, boxShadowInner
    } = themeStore.data;

    const palette = themeStore.data.palette;
    const preset = Boolean(palette && palette !== "custom");
    const display = this.settings.displayMode;
    const colorScheme = palette === "auto" ? (display === "day" ? "light" : display === "night" ? "dark" : "light dark") : palette;
    const tone = (key: keyof typeof cardColors.light) => `light-dark(${cardColors.light[key]}, ${cardColors.dark[key]})`;

    return {
      colorScheme: preset ? colorScheme : undefined,
      background: preset ? tone("surface") : bgcLinear
        ? `linear-gradient(180deg, ${toCssColor(bgcMain)}, ${toCssColor(bgcSecondary)})`
        : toCssColor(bgcMain),
      borderRadius: borderRadius,
      fontFamily: fontFamily,
      fontSize: fontSize + "px",
      color: preset ? tone("text") : toCssColor(textColor),
      border: borderWidth ? [
        borderWidth + "px",
        borderStyle,
        preset ? tone("edge") : toCssColor(borderColor)
      ].join(" ") : "",
      textShadow: (textShadowRadius || textShadowOffsetX || textShadowOffsetY) ? [
        textShadowOffsetX + "px",
        textShadowOffsetY + "px",
        textShadowRadius + "px",
        toCssColor(textShadowColor)
      ].join(" ") : "",
      boxShadow: boxShadowBlur ? [
        boxShadowInner ? "inset" : "",
        0, 0, boxShadowBlur + "px",
        preset ? tone("shadow") : toCssColor(boxShadowColor)
      ].join(" ") : ""
    };
  }

  @computed get resultStyles(): CSSProperties {
    let { maxHeight, maxWidth, minHeight, minWidth } = themeStore.data;
    return {
      direction: isRTL(getLocale()) ? "rtl" : "ltr",
      maxWidth: !maxWidth ? "" : Math.max(maxWidth, minWidth),
      maxHeight: !maxHeight ? "" : Math.max(maxHeight, minHeight),
      minWidth: minWidth,
      minHeight: minHeight,
    }
  }

  toggleFavorites = () => {
    return saveToFavoritesAction({
      item: this.translation,
      isFavorite: !this.isFavorite,
      source: "popup",
    });
  };

  renderSaveToFavoritesIcon() {
    if (!this.settings.showSaveToFavoriteIcon || !this.translation) {
      return;
    }
    return (
      <Icon
        className={styles.icon}
        material={this.isFavorite ? materialIcons.favorite : materialIcons.unfavorite}
        onClick={this.toggleFavorites}
        aria-label={getMessage(this.isFavorite ? "history_unmark_as_favorite" : "history_mark_as_favorite")}
        tooltip={getMessage(this.isFavorite ? "history_unmark_as_favorite" : "history_mark_as_favorite")}
      />
    )
  }

  renderCopyTranslationIcon(content: string | ITranslationResult) {
    if (!this.settings.showCopyTranslationIcon) {
      return;
    }
    return (
      <CopyToClipboardIcon
        className={styles.icon}
        content={content}
        tooltip={getMessage("popup_copy_translation_title")}
      />
    )
  }

  renderSummarizeIcon() {
    if (!this.settings.showPopupSummarizeIcon) {
      return;
    }

    return (
      <Icon
        className={styles.icon}
        material={materialIcons.summarize}
        disabled={this.props.isSummarizing}
        aria-label={getMessage("summarize_button")}
        tooltip={getMessage("summarize_button")}
        onClick={prevDefault(this.props.summarize)}
      />
    );
  }

  private onProviderChange = (evt: React.ChangeEvent<HTMLSelectElement>) => {
    this.props?.onProviderChange?.(evt.target.value as ProviderCodeName);
  };

  renderLanguagePairs() {
    const { lastParams, onPairChange } = this.props;
    if (!this.isVisible || !lastParams || !onPairChange) return;
    return <LanguagePairs compact provider={lastParams.provider} from={lastParams.from} to={lastParams.to}
      translation={this.translation} onSelect={onPairChange}/>;
  }

  renderProviderSelectIcon(): React.ReactNode {
    if (!this.settings.showProviderSelectIcon) {
      return;
    }

    const providerName = this.translation?.vendor ?? this.props.lastParams?.provider;
    const provider = getTranslator(providerName);
    const providerIconTooltipId = "xtranslate-select-provider-icon";
    return (
      <div className={styles.providerSelect} id={providerIconTooltipId}>
        <Icon
          small interactive
          svg={providerName}
          className={styles.providerSelectIcon}
        />
        <Tooltip
          following
          anchorId={providerIconTooltipId}
          children={getMessage("popup_select_provider_title")}
        />
        <select
          value={providerName}
          onChange={this.onProviderChange}
          aria-label={getMessage("popup_select_provider_title")}
          title={provider?.title}
        >
          {getTranslators().map(({ name, title, isAvailable }) => {
            if (!isAvailable()) return;
            return <option key={name} value={name}>{title}</option>
          })}
        </select>
      </div>
    );
  }

  renderFreeTrialActionsOrUpgradeToProSuggestion() {
    const { aiDemoTranslation, previewMode, aiDemoTranslationRequest } = this.props;
    const freeTrial = freeTrialStorage.get();
    const { finished, showBanner, todayRemain } = freeTrial;

    if (userStore.isProActive || previewMode || !showBanner) {
      return null;
    }

    const openLogin = () => {
      window.open(getXTranslatePro().loginUrl, "_blank");
      void sendMetric("promo_free_ai_login_clicked", {});
    };

    const hideBanner = () => {
      freeTrial.showBanner = false;
      void sendMetric("promo_free_ai_hide_banner", {});
    };

    return (
      <div className={styles.freeTrialDemo}>
        {aiDemoTranslation && (
          <div>
            {getMessage("pro_self_improve_with_ai_free_remain_today", {
              count: todayRemain,
            })}
          </div>
        )}
        {!finished && !aiDemoTranslation && (
          <>
            <span>{getMessage("pro_self_improve_with_ai_suggestion")}</span>
            <Button
              outline
              label={getMessage("pro_self_improve_with_ai_action_label")}
              onClick={aiDemoTranslationRequest}
            />
          </>
        )}
        {finished && (
          <div className={styles.freeTrialExhausted}>
            <Icon
              small material="close"
              className={styles.closeIcon}
              onClick={prevDefault(hideBanner)}
            />
            <span>{getMessage("pro_self_improve_with_ai_free_exausted_total")}</span>
            <span>
              {getMessage("pro_self_improve_with_ai_login", {
                loginLink: v => <Button outline onClick={openLogin}>{v}</Button>
              })}
            </span>
          </div>
        )}
        <div className={styles.aiFeatureDetails}>
          {getMessage("pro_self_ad_features")}
        </div>
      </div>
    );
  }

  renderResult(): React.ReactNode {
    if (!this.translation) return;
    let { translation, transcription, dictionary = [], vendor, langFrom, langTo, langDetected } = this.translation;
    if (langDetected) langFrom = langDetected;

    const translator = getTranslator(vendor);
    const directionResults = isRTL(langTo) ? "rtl" : "ltr";
    const longText = (this.translation.originalText?.length ?? 0) >= 280;
    const trial = this.renderFreeTrialActionsOrUpgradeToProSuggestion();
    const reader = !this.props.previewMode && (<Icon material="open_in_new" small className={styles.icon} aria-label={getMessage("open_in_window")} tooltip={getMessage("open_in_window")} onClick={() => void openTranslationWindow({
              params: { page: "translate", from: langFrom, to: langTo, provider: vendor, text: this.translation.originalText },
              translation: this.translation, summary: this.props.summarized,
            })}/>);

    return (
      <div className={styles.translationResult} style={this.resultStyles}>
        <div className={styles.translation}>
          <div className={styles.value} style={{ direction: directionResults }}>
            <span>{translation}</span>
            {transcription ? <i className={styles.transcription}>{" "}[{transcription}]</i> : null}
          </div>
          <div className={styles.icons}>
            {this.settings.showTextToSpeechIcon && <Icon className={styles.icon} material={materialIcons.ttsPlay} size={24}
              aria-label={getMessage("listen_translation")} tooltip={getMessage("listen_translation")} disabled={this.props.previewMode}
              onClick={() => void translator.speak(translation, langTo)}/>}
            {longText && this.renderSummarizeIcon()}
            {this.renderSaveToFavoritesIcon()}
            {this.renderCopyTranslationIcon(this.translation)}
            {this.renderProviderSelectIcon()}
            {longText && reader}
            {(this.props.previewMode || !longText || trial || this.settings.showTextToSpeechIcon) && <details className={styles.moreActions}>
              <summary aria-label={getMessage("more_actions")} title={getMessage("more_actions")}><Icon small material="more_horiz"/></summary>
              <div className={styles.additionalActions}>
                {this.settings.showTextToSpeechIcon && <button type="button" disabled={this.props.previewMode}
                  onClick={() => void translator.speak(this.translation.originalText, langFrom)}>{getMessage("listen_original")}</button>}
                {!longText && this.settings.showPopupSummarizeIcon && <button type="button" onClick={this.props.summarize} disabled={this.props.isSummarizing}>{getMessage("summarize_button")} · Pro</button>}
                {!longText && reader}
                {trial}
              </div>
            </details>}
          </div>
        </div>
        {dictionary.length > 0 && <details><summary>{getMessage("dictionary_title")}</summary>{dictionary.map(({ wordType, meanings }) =>
          <div key={wordType} className={styles.dictionary} style={{ direction: directionResults }}>
            <div className={styles.wordType}>{wordType}</div>
            <div className={styles.wordMeanings}>
              {meanings.map((meaning, i, list) => {
                const translation = meaning.translation.join(", ");
                const examples: React.ReactNode = meaning.examples?.map((example, i) => <div key={i}>{example.join(" - ")}</div>);
                return (
                  <React.Fragment key={i}>
                    {meaning.word && <div className={styles.dictWord}>{meaning.word}</div>}
                    {translation && (
                      <div className={styles.dictTranslation}>
                        {translation}{" "}
                        {examples && <Icon small material="info_outline" tooltip={examples}/>}
                      </div>
                    )}
                  </React.Fragment>
                )
              })}
            </div>
          </div>
        )}</details>}
        {this.renderSummarized()}
        {this.props.showSummaryExample && <SummaryExample/>}
        {this.props.isSummarizing && <Icon svg="spinner"/>}
        {
          this.settings.showTranslatedFrom && (
            <div className={styles.translatedFrom}>
              {getMessage("translated_from", {
                lang: getAllLanguages()[langFrom as LangTo]
              })}
              {` (${translator.title})`}
            </div>
          )
        }
      </div>
    );
  }

  renderError() {
    const { error } = this.props;
    if (!error) return;
    return (
      <div className={styles.translationError}>
        <div className={styles.errorInfo}>
          {error.message && (
            <div>
              <Icon material="error_outline" className={styles.errorIcon}/>{" "}
              {getMessage("translation_data_failed")}
            </div>
          )}
          {error.message}
        </div>
        <div className={styles.icons}>
          {this.renderProviderSelectIcon()}
        </div>
      </div>
    )
  }

  renderSummarized() {
    const { summarized } = this.props;
    if (!summarized) return;

    return (
      <div className={styles.translationResult} style={this.resultStyles}>
        <div className={styles.translation}>
          <strong>{getMessage("summary_title")}</strong>
          <span className={styles.value} dir={isRTL(this.translation?.langTo ?? this.props.lastParams?.to) ? "rtl" : "ltr"}>
            {summarized}
          </span>
          <div className={styles.icons}>
            {this.renderCopyTranslationIcon(summarized)}
          </div>
        </div>
      </div>
    )
  }

  render() {
    const { popupPosition } = this.settings;
    const { previewMode, error, className, style: customStyle } = this.props;
    const hasAutoPosition = popupPosition === "";
    const popupClass = cssNames(styles.Popup, className, popupPosition, {
      [styles.visible]: this.isVisible,
      [styles.fixedPos]: !previewMode && !hasAutoPosition,
      [styles.previewMode]: previewMode,
    });

    return (
      <div
        className={popupClass} tabIndex={-1}
        onKeyDown={this.props.onKeyDown}
        style={{ ...this.popupStyle, ...(customStyle ?? {}) }}
        ref={this.elemRef}
      >
        <div inert={previewMode || undefined} dir={this.resultStyles.direction} style={{ maxWidth: this.resultStyles.maxWidth }}>
          {this.renderLanguagePairs()}
          {this.props.changingPair && <Icon svg="spinner"/>}
          {this.renderResult() ?? this.renderSummarized()}
          {error && this.renderError()}
        </div>
      </div>
    );
  }
}
