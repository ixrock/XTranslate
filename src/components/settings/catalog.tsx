import React from "react";
import { observer } from "mobx-react";
import { availableLocales, getLocale, getMessage, setLocale, type Locale, type LocalizationKey } from "@/i18n";
import { getTranslator, googleApiDomain, googleApiDomains, ProviderCodeName, XTranslateProTTSVoice } from "@/providers";
import { userStore } from "@/pro";
import { getHotkey, parseHotkey, type Hotkey } from "@/utils/parseHotkey";
import { FullPageContextMenuMode, pageTranslationStorage, setPageTranslationProvider } from "@/user-script/page-translator";
import { getManifest } from "@/extension";
import { navigate } from "@/navigation";
import { openTranslationWindow } from "@/background/tabs.bgc";
import { ProUserInfo } from "../app/pro-user-info";
import { Footer } from "../app/footer";
import { exportSettingsDialogState } from "../app/export-settings-dialog";
import { appearanceSettings } from "../theme-manager/theme-manager";
import { SelectLanguage } from "../select-language";
import { LanguagePairs } from "../select-language/language-pairs";
import { ReactSelect } from "../select";
import { SelectProvider } from "../select-provider";
import { SelectVoice } from "../select-tts-voice";
import { SettingsUrlList } from "./settings_url_list";
import { fullPageTranslateHotkey, getDisplayMode, popupHotkey, popupSkipInjectionUrls, settingsStore, type PopupPosition, type SettingsStorageModel } from "./settings.storage";
import { type Setting, type SettingGroup } from "./catalog-types";

type Flag = { [K in keyof SettingsStorageModel]: SettingsStorageModel[K] extends boolean ? K : never }[keyof SettingsStorageModel];
function flag(key: Flag, label: LocalizationKey, advanced = false): Setting {
  return { id: key, label, advanced, control: id =>
    <input id={id} type="checkbox" checked={settingsStore.data[key]} onChange={evt => settingsStore.data[key] = evt.target.checked}/> };
}

type NumberKey = "textInputTranslateDelayMs" | "safeTranslationLimit" | "historyPageSize";

const NumberSetting = observer(({ id, field, min }: { id: string; field: NumberKey; min: number }) => {
  const [draft, setDraft] = React.useState<string>();
  return <input id={id} type="number" min={min} max={field === "historyPageSize" ? 100000 : undefined}
    step={field === "textInputTranslateDelayMs" ? 100 : 1}
    value={draft ?? settingsStore.data[field]} onBlur={() => setDraft(undefined)} onChange={({ target }) => {
      if (target.validity.valid && Number.isFinite(target.valueAsNumber)) {
        settingsStore.data[field] = target.valueAsNumber;
        setDraft(undefined);
      } else {
        // Keep partial input while typing a value that satisfies the step or minimum.
        setDraft(target.value);
      }
    }}/>;
});

function numberField(key: NumberKey, label: LocalizationKey, min = 0): Setting {
  return { id: key, label, control: id => <NumberSetting id={id} field={key} min={min}/> };
}

function language(field: "source" | "target" | "reverse", page = false): Setting {
  const originalLabel = { source: "source_lang_placeholder", target: "target_lang_placeholder", reverse: "reverse_translate_select_placeholder" } as const;
  const label: LocalizationKey = field === "reverse" ? "text_reverse_language" : `${page ? "page" : "text"}_${field}_language`;
  return { id: (page ? "page-" : "") + field, label,
    keywords: [originalLabel[field], "favorites_lang_title", page ? "web_pages" : "text_and_selections"], control: id => {
    const data = page ? pageTranslationStorage.get() : settingsStore.data;
    const provider = page ? pageTranslationStorage.get().provider : settingsStore.data.vendor;
    return <SelectLanguage inputId={id} field={field} provider={provider} from={data.langFrom} to={data.langTo}
      onChange={({ langFrom, langTo }) => Object.assign(data, { langFrom, langTo })}/>;
  }};
}

function favoriteLanguages(direction: "source" | "target"): Setting {
  return { id: "favorites-" + direction, label: `shared_favorite_${direction}_languages`, advanced: true,
    keywords: ["favorites_lang_title", direction === "source" ? "source_lang_placeholder" : "target_lang_placeholder", "web_pages", "text_and_selections"], control: id => {
    const provider = settingsStore.data.vendor;
    const translator = getTranslator(provider);
    const languages = direction === "source" ? translator.langFrom : translator.langTo;
    const option = (value: string) => ({ value, label: languages[value] ?? value });
    return <ReactSelect inputId={id} className="favorite-languages" isMulti closeMenuOnSelect={false} menuNowrap={false}
      placeholder={getMessage("history_icon_tooltip_search")} noOptionsMessage={() => getMessage("no_results")}
      options={Object.keys(languages).filter(code => code !== "auto").map(option)}
      value={settingsStore.getFavorites(provider, direction).map(option)}
      onChange={selected => settingsStore.setFavorites(provider, direction, selected.map(item => item.value))}/>;
  }};
}

function provider(page = false): Setting {
  return { id: page ? "page-provider" : "provider", label: page ? "page_translation_provider" : "text_translation_provider",
    keywords: ["settings_translation_provider_select_title", page ? "web_pages" : "text_and_selections"], control: id =>
    <SelectProvider inputId={id} value={page ? pageTranslationStorage.get().provider : settingsStore.data.vendor}
      filter={t => t.isAvailable() && (!page || t.canTranslateFullPage())} onChange={next => {
      if (next === ProviderCodeName.XTRANSLATE_PRO && !userStore.isProActive) { userStore.showSubscribeDialog(); return; }
      if (page) setPageTranslationProvider(next);
      else settingsStore.setProvider(next);
    }}/> };
}

function shortcut(id: string, hotkey: Hotkey, onChange: (hk: Hotkey) => void) {
  return <input id={id} readOnly value={parseHotkey(hotkey).title} onKeyDown={e => {
    if (e.key === "Tab" || e.key === "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (parseHotkey(e).code) onChange(getHotkey(e));
  }}/>;
}

const positions = {
  "": "popup_position_auto", "left top": "popup_position_left_top", "right top": "popup_position_right_top",
  "left bottom": "popup_position_left_bottom", "right bottom": "popup_position_right_bottom",
} as const;

function positionOptions() {
  return Object.entries(positions).map(([key, label]) => <option key={key} value={key}>{getMessage(label)}</option>);
}

function pageFlag(key: "showTranslationBar" | "showOriginalOnHover" | "showTranslationOnHover" | "showTranslationInDOM" | "letterCaseAutoCorrection", label: LocalizationKey, advanced = true): Setting {
  return { id: key, label, advanced, control: id =>
    <input id={id} type="checkbox" checked={pageTranslationStorage.get()[key] ?? pageTranslationStorage.defaultValue[key]}
      onChange={evt => pageTranslationStorage.get()[key] = evt.target.checked}/> };
}

const VoiceDemo = observer(({ provider }: { provider: ProviderCodeName }) => {
  const [sample, setSample] = React.useState(provider === ProviderCodeName.BING ? "Quick brown fox jumps over the lazy dog" : "Hello world");
  return <div className="voice-demo">
    <input aria-label={getMessage("tts_play_demo_sound_edit")} value={sample} onChange={evt => setSample(evt.target.value)}/>
    <button type="button" onClick={() => void getTranslator(provider).playSpeech(sample, undefined, provider !== ProviderCodeName.XTRANSLATE_PRO)}>{getMessage("tts_play_demo_sound")}</button>
  </div>;
});

export const pageTranslationDefaults = [language("target", true), provider(true)];

function extensionShortcut(): Setting[] {
  const commands = chrome.commands;
  if (!commands || !("openShortcutSettings" in commands) || typeof commands.openShortcutSettings !== "function") return [];
  const open = commands.openShortcutSettings;
  return [{ id: "openExtension", label: "quick_access_configure_link", control: id =>
    <button id={id} onClick={() => open()}>{getMessage("keyboard_shortcuts")}</button> }];
}

export const catalog: Record<SettingGroup, Setting[]> = {
  translate: [
    language("source"), language("target"), provider(), language("reverse"), favoriteLanguages("source"), favoriteLanguages("target"),
    { id: "languagePairs", label: "language_pairs", keywords: ["text_and_selections"], advanced: true, control: id => {
      const data = settingsStore.data;
      return <LanguagePairs allowSaveAuto inputId={id} provider={data.vendor} from={data.langFrom} to={data.langTo}
        onSelect={(langFrom, langTo) => Object.assign(data, { langFrom, langTo })}/>;
    }},
    flag("textInputAutoTranslateEnabled", "input_auto"), numberField("textInputTranslateDelayMs", "typing_delay_ms"),
    flag("rememberLastText", "remember_last_typed_text"), numberField("safeTranslationLimit", "selection_limit"),
    { id: "googleDomain", label: "google_domain", advanced: true, control: id => {
      const options = googleApiDomains.map(({ domain: value, title: label }) => ({ value, label }));
      return <ReactSelect inputId={id} options={options} value={options.find(o => o.value === googleApiDomain.get())}
        onChange={o => googleApiDomain.set(o.value)}/>;
    }},
  ],
  pages: [
    ...pageTranslationDefaults, language("source", true),
    pageFlag("showTranslationBar", "show_translation_bar", false),
    { id: "alwaysTranslatePages", label: "settings_title_full_page_always_translate", control: id =>
      <SettingsUrlList inputId={id} originsOnly urlList={pageTranslationStorage.get().alwaysTranslatePages} title={getMessage("settings_title_full_page_always_translate")}/> },
    { id: "contextMenuMode", label: "show_in_context_menu", control: id => <select id={id} value={pageTranslationStorage.get().contextMenuMode}
      onChange={e => pageTranslationStorage.get().contextMenuMode = e.target.value as FullPageContextMenuMode}>
      {Object.values(FullPageContextMenuMode).map(v => <option key={v} value={v}>{getMessage(`show_in_context_menu_mode_${v}`)}</option>)}</select> },
    pageFlag("showOriginalOnHover", "settings_title_full_page_show_original_onmouseover"),
    pageFlag("showTranslationOnHover", "settings_title_full_page_show_translation_onmouseover"),
    pageFlag("showTranslationInDOM", "settings_title_full_page_show_replace_texts"), pageFlag("letterCaseAutoCorrection", "case_auto"),
  ],
  card: [
    flag("showIconNearSelection", "display_icon_near_selection"), flag("showPopupAfterSelection", "display_popup_after_text_selected"),
    flag("showPopupOnClickBySelection", "display_on_click_by_selected_text"), flag("showPopupOnDoubleClick", "display_popup_on_double_click"),
    ...appearanceSettings,
    { id: "popupPosition", label: "popup_position_title", control: id => <select id={id} value={settingsStore.data.popupPosition} onChange={e =>
      settingsStore.data.popupPosition = e.target.value as PopupPosition}>{positionOptions()}</select> },
    { id: "iconPosition", label: "icon_position", advanced: true, control: id => {
      const pos = settingsStore.data.iconPosition;
      const value = [pos.left && "left", pos.right && "right", pos.top && "top", pos.bottom && "bottom"].filter(Boolean).join(" ");
      return <select id={id} value={value} onChange={e => {
        settingsStore.data.iconPosition = Object.fromEntries(e.target.value.split(" ").filter(Boolean).map(k => [k, true]));
      }}>{positionOptions()}</select>;
    }},
    flag("showTextToSpeechIcon", "show_tts_icon_inside_popup", true), flag("showSaveToFavoriteIcon", "show_save_as_favorite_icon", true),
    flag("showProviderSelectIcon", "show_select_provider_icon_in_popup", true), flag("showCopyTranslationIcon", "show_copy_translation_icon", true),
    flag("showPopupSummarizeIcon", "setting_popup_summarize_action_icon", true), flag("showTranslatedFrom", "show_detected_language_block", true),
    { id: "skipUrls", label: "skip_popup_inject_for_pages", advanced: true, control: id =>
      <SettingsUrlList inputId={id} urlList={popupSkipInjectionUrls.get()} title={getMessage("skip_popup_inject_for_pages")} infoTooltip={getMessage("skip_popup_inject_for_pages_info")}/> },
  ],
  voice: [
    flag("autoPlayText", "auto_play_tts"), flag("useSpeechSynthesis", "use_chrome_tts"),
    { id: "systemVoice", label: "tts_default_system_voice", control: id => <SelectVoice inputId={id} currentIndex={settingsStore.data.systemTTSEngineVoiceIndex}
      onChange={v => settingsStore.data.systemTTSEngineVoiceIndex = v}/> },
    { id: "systemDemo", label: "tts_play_demo_sound", context: "tts_default_system_voice", control: () => <VoiceDemo provider={ProviderCodeName.BING}/> },
    { id: "proVoice", label: "pro_voice", control: id => userStore.isProActive ?
      <select id={id} value={userStore.data.ttsVoice} onChange={e => userStore.data.ttsVoice = e.target.value as XTranslateProTTSVoice}>
        {Object.entries(XTranslateProTTSVoice).map(([title, voice]) => <option key={voice} value={voice}>{title}</option>)}
      </select> : <button id={id} onClick={() => userStore.openSubscribePage()}>{getMessage("pro_upgrade_button_label")}</button> },
    { id: "proDemo", label: "tts_play_demo_sound", context: "pro_voice", control: () =>
      userStore.isProActive ? <VoiceDemo provider={ProviderCodeName.XTRANSLATE_PRO}/> : <button onClick={() => userStore.openSubscribePage()}>{getMessage("pro_upgrade_button_label")}</button> },
  ],
  shortcuts: [
    flag("showPopupOnHotkey", "display_popup_on_hotkey"),
    { id: "popupHotkey", label: "selection_card", context: "keyboard_shortcuts", control: id => shortcut(id, popupHotkey.get().hotkey, hotkey => popupHotkey.set({ hotkey })) },
    { id: "fullPageHotkeyEnabled", label: "translate_page_by_hotkey", control: id =>
      <input id={id} type="checkbox" checked={fullPageTranslateHotkey.get().enabled} onChange={e => fullPageTranslateHotkey.merge({ enabled: e.target.checked })}/> },
    { id: "fullPageHotkey", label: "settings_title_full_page_translation", context: "keyboard_shortcuts", control: id =>
      shortcut(id, fullPageTranslateHotkey.get().hotkey, hotkey => fullPageTranslateHotkey.merge({ hotkey })) },
    ...extensionShortcut(),
    { id: "findShortcut", label: "quick_search", control: () => <kbd>{navigator.platform.includes("Mac") ? "⌘ K" : "Ctrl K"}</kbd> },
  ],
  history: [
    flag("historyEnabled", "keep_history"), flag("historySaveWordsOnly", "history_settings_save_words_only"), numberField("historyPageSize", "history_page_size", 10),
    { id: "historyFiles", label: "history_icon_tooltip_imp_exp", context: "tab_history", control: id =>
      <button id={id} onClick={() => void navigate({ page: "history", tools: "files" })}>{getMessage("history_icon_tooltip_imp_exp")}</button> },
    { id: "clearHistory", label: "history_button_clear", control: id =>
      <button id={id} onClick={() => void navigate({ page: "history", tools: "clear" })}>{getMessage("history_button_clear")}</button> },
    { id: "backup", label: "import_export_settings", control: id =>
      <button id={id} onClick={() => exportSettingsDialogState.set(true)}>{getMessage("history_icon_tooltip_imp_exp")}</button> },
  ],
  interface: [
    { id: "displayMode", label: "interface_theme", keywords: ["settings_title_appearance", "use_dark_theme", "theme_dark", "theme_light", "theme_system"], control: id =>
      <select id={id} value={getDisplayMode(settingsStore.data.displayMode)} onChange={e => settingsStore.data.displayMode = getDisplayMode(e.target.value)}>
        <option value="auto">{getMessage("theme_system")}</option><option value="day">{getMessage("theme_light")}</option><option value="night">{getMessage("theme_dark")}</option></select> },
    { id: "locale", label: "interface_language", control: id => <select id={id} value={getLocale()} onChange={e => void setLocale(e.target.value as Locale)}>
      {Object.entries(availableLocales).map(([v, l]) => <option key={v} value={v}>{l.native}</option>)}</select> },
    { id: "detach", label: "open_in_window", control: id => <button id={id} onClick={() => void openTranslationWindow()}>{getMessage("open_in_window")}</button> },
  ],
  account: [
    { id: "subscription", label: "subscription", control: () => <ProUserInfo/> },
    { id: "share", label: "share_with_friends", control: () => <Footer/> },
    { id: "version", label: "app_version", control: () => <span>{getManifest().version}</span> },
  ],
};
