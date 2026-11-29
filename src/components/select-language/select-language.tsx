import "./select-language.scss";
import React from "react";
import { action } from "mobx";
import { observer } from "mobx-react";
import { ReactSelect, ReactSelectGroup, ReactSelectOption } from "../select";
import { cssNames } from "@/utils";
import { getTranslator, type ITranslationResult, ProviderCodeName } from "@/providers";
import { getMessage } from "@/i18n";
import { Icon } from "../icon";
import { FavoriteLangDirection, settingsStore } from "../settings/settings.storage";
import { getFlagIcon } from "./flag-icons";
import { LanguagePairs } from "./language-pairs";

export interface SelectLanguageProps {
  provider: ProviderCodeName;
  from: string;
  to: string;
  translation?: ITranslationResult;
  className?: string;
  showReverseTranslation?: boolean;
  field?: "source" | "target" | "reverse";
  inputId?: string;
  onChange(update: SelectLanguageChangeEvent): void;
}

export interface SelectLanguageChangeEvent {
  provider: ProviderCodeName;
  langFrom: string;
  langTo: string;
}

@observer
export class SelectLanguage extends React.Component<SelectLanguageProps> {
  get sourceFavorites(): string[] {
    return settingsStore.getFavorites(this.props.provider, "source")
  }

  get targetFavorites(): string[] {
    return settingsStore.getFavorites(this.props.provider, "target")
  }

  get sourceLanguageOptions(): ReactSelectGroup<string>[] {
    const { from, to, provider } = this.props;
    const { langFrom: sourceLangList } = getTranslator(provider);

    const getOption = (lang: string): ReactSelectOption<string> => {
      return {
        value: lang,
        isDisabled: lang == to,
        isSelected: lang == from,
        label: sourceLangList[lang],
      }
    };

    const sourceLanguageOptions = Object.keys(sourceLangList).map(getOption);

    // return groups with favorites if exists
    if (this.sourceFavorites.length > 0) {
      return [
        { options: this.sourceFavorites.map(getOption), label: getMessage("favorites_lang_title") },
        { options: sourceLanguageOptions, label: getMessage("source_lang_placeholder") },
      ]
    }

    return [
      { options: sourceLanguageOptions }
    ];
  }

  get targetLanguageOptions(): ReactSelectGroup<string>[] {
    const { from, to, provider } = this.props;
    const { langTo: targetLangList } = getTranslator(provider);

    const getOption = (lang: string): ReactSelectOption<string> => {
      return {
        value: lang,
        isDisabled: lang == from,
        isSelected: lang == to,
        label: targetLangList[lang],
      }
    };

    const targetLanguageOptions = Object.keys(targetLangList).map(getOption);

    // return multiple groups when favorites list not empty
    if (this.targetFavorites.length > 0) {
      return [
        { options: this.targetFavorites.map(getOption), label: getMessage("favorites_lang_title") },
        { options: targetLanguageOptions, label: getMessage("target_lang_placeholder") },
      ]
    }

    return [
      { options: targetLanguageOptions },
    ];
  }

  get reverseLanguageOptions(): ReactSelectOption<string>[] {
    const { to: langTo, provider } = this.props;
    const { langToReverse } = settingsStore.data;
    const { langTo: targetLangList } = getTranslator(provider);

    const getOption = (lang: string): ReactSelectOption<string> => {
      return {
        value: lang,
        isDisabled: lang == langTo,
        isSelected: lang == langToReverse,
        label: targetLangList[lang],
      }
    };

    return Object.keys(targetLangList).map(getOption);
  }

  @action
  private onSwap = () => {
    const { from, to } = this.props;
    if (from === "auto") return; // not possible translate to "auto"
    this.onChange({ sourceLang: to, targetLang: from });
  }

  @action
  private onChange = (update: { sourceLang?: string, targetLang?: string } = {}) => {
    const { from, to, provider, onChange } = this.props;
    const { sourceLang = from, targetLang = to } = update;
    onChange({ provider, langFrom: sourceLang, langTo: targetLang });
  }

  @action
  toggleFavorite = (evt: React.MouseEvent, lang: string, sourceType: FavoriteLangDirection) => {
    const isAutoDetect = lang == "auto"
    const isToggleAction = evt.metaKey || (evt.altKey && evt.shiftKey);
    if (isAutoDetect || !isToggleAction) return; // skip: normal select

    // save updated favorite to storage
    settingsStore.toggleFavorite({
      provider: this.props.provider,
      sourceType, lang
    });

    // skip selecting new language (hopefully)
    evt.stopPropagation();
    evt.preventDefault();
  }

  formatLanguageLabel(opts: { lang: string, title: React.ReactNode, sourceType?: FavoriteLangDirection }): React.ReactNode {
    const flagIcon = getFlagIcon(opts.lang);
    return (
      <div
        className={cssNames("language flex gaps align-center", opts.lang)}
        onClick={opts.sourceType ? evt => this.toggleFavorite(evt, opts.lang, opts.sourceType) : undefined}
      >
        {flagIcon && <img width={20} height={15} className="country-icon" src={flagIcon} alt={opts.lang}/>}
        <span>{opts.title}</span>
      </div>
    )
  }

  render() {
    const { className, field, inputId, from: langFrom, to: langTo, provider, showReverseTranslation } = this.props;
    const autoDetectEnabled = langFrom === "auto";
    const translator = getTranslator(provider);
    const { langTo: targetLangList } = translator;
    const initialReverseLang = langTo !== "en" ? "en" : Object.keys(targetLangList).filter(lang => lang !== "auto")[0] /*first*/;
    const reverseLang = settingsStore.data.langToReverse || initialReverseLang;

    const sourceLang = this.sourceLanguageOptions
      .flatMap(group => group.options)
      .find(({ value: lang }) => lang == langFrom);

    const targetLang = this.targetLanguageOptions
      .flatMap(group => group.options)
      .find(({ value: lang }) => lang == langTo);

    return <>
      <div className={cssNames("SelectLanguage flex gaps", className)}>
        {(!field || field === "source") && <div className="flex column box grow">
          <small>{getMessage("source_lang_placeholder")}</small>
          <ReactSelect
            className="Select"
            inputId={inputId}
            aria-label={inputId ? undefined : getMessage("source_lang_placeholder")}
            placeholder={getMessage("source_lang_placeholder")}
            value={sourceLang}
            options={this.sourceLanguageOptions}
            onChange={(opt) => this.onChange({ sourceLang: opt.value })}
            formatOptionLabel={({ label: title, value: lang }) => this.formatLanguageLabel({ lang, title, sourceType: "source" })}
          />
        </div>}

        {!field && !autoDetectEnabled && (
          <Icon
            material="swap_horiz"
            className="swap-icon"
            style={{ alignSelf: "center" }}
            tooltip={getMessage("swap_languages")}
            onClick={this.onSwap}
          />
        )}

        {(!field || field === "target") && <div className="flex column box grow">
          <small>{getMessage("target_lang_placeholder")}</small>
          <ReactSelect
            className="Select"
            inputId={field === "target" ? inputId : undefined}
            aria-label={field === "target" && inputId ? undefined : getMessage("target_lang_placeholder")}
            placeholder={getMessage("target_lang_placeholder")}
            value={targetLang}
            options={this.targetLanguageOptions}
            onChange={opt => this.onChange({ targetLang: opt.value })}
            formatOptionLabel={({ label: title, value: lang }) => this.formatLanguageLabel({ lang, title, sourceType: "target" })}
          />
        </div>}

        {(field === "reverse" || (showReverseTranslation && autoDetectEnabled)) && (
          <>
            <div className="flex column box grow">
              <small>
                {getMessage("reverse_translate_select_placeholder")}
                <Icon
                  small material="info_outline"
                  tooltip={getMessage("reverse_translate_info_tooltip", {
                    targetLang: targetLangList[langTo],
                    reverseLang: targetLangList[reverseLang],
                  })}
                />
              </small>
              <ReactSelect
                className="Select"
                value={this.reverseLanguageOptions.find(opt => opt.value === reverseLang)}
                inputId={inputId}
                aria-label={inputId ? undefined : getMessage("reverse_translate_select_placeholder")}
                options={this.reverseLanguageOptions}
                placeholder={getMessage("reverse_translate_select_placeholder")}
                onChange={({ value }) => settingsStore.data.langToReverse = value}
                formatOptionLabel={({ label, value: lang }) => this.formatLanguageLabel({ lang, title: label })}
              />
            </div>
          </>
        )}
      </div>
      {!field && <LanguagePairs provider={provider} from={langFrom} to={langTo} translation={this.props.translation}
        onSelect={(sourceLang, targetLang) => this.onChange({ sourceLang, targetLang })}/>}
    </>;
  }
}
