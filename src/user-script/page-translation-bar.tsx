import "./page-translation-bar.scss";
import React from "react";
import { createPortal } from "react-dom";
import { observer } from "mobx-react";
import { Icon } from "@/components/icon";
import { ReactSelect } from "@/components/select";
import { SelectProvider } from "@/components/select-provider";
import { settingsStore } from "@/components/settings/settings.storage";
import { getIntlLocale, getLanguageName, getLocale, getMessage } from "@/i18n";
import { getTranslator, isRTL, ProviderCodeName } from "@/providers";
import { userStore } from "@/pro";
import { pageTranslationStorage } from "./page-translator";

export const pageBarTag = "xtranslate-page-toolbar";

interface PageBarProps {
  cssUrl: string;
  onProviderChange(provider: ProviderCodeName): void;
  onStop(): void;
}

export const PageTranslationBar = observer(({ cssUrl, onProviderChange, onStop }: PageBarProps) => {
  const [shadow] = React.useState(() => document.createElement(pageBarTag).attachShadow({ mode: "closed" }));
  const [collapsed, setCollapsed] = React.useState(false);
  React.useLayoutEffect(() => {
    // Keep the bar in document flow, including on sites with a narrow or scrolling body.
    document.body.before(shadow.host);
    return () => shadow.host.remove();
  }, [shadow]);
  React.useLayoutEffect(() => { shadow.host.toggleAttribute("collapsed", collapsed); }, [shadow, collapsed]);

  const settings = pageTranslationStorage.get();
  const translator = getTranslator(settings.provider);
  const rtl = isRTL(getLocale());
  const proLabel = getMessage("pro_upgrade_button_label");
  const displayMode = settingsStore.data.displayMode;
  const colorScheme = displayMode === "day" ? "light" : displayMode === "night" ? "dark" : "light dark";

  function language(field: "langFrom" | "langTo") {
    const source = field === "langFrom";
    const other = source ? settings.langTo : settings.langFrom;
    const options = Object.entries(translator[field]).map(([value, fallback]) => ({
      value,
      label: value === "auto" ? getMessage("auto_detect_language") : getLanguageName(value, fallback),
      isDisabled: value === other,
    }));
    return <ReactSelect className="bar-select" options={options} value={options.find(option => option.value === settings[field])}
      aria-label={getMessage(source ? "page_source_language" : "page_target_language")}
      menuPlacement="bottom" noOptionsMessage={() => getMessage("no_results")}
      onChange={option => { settings[field] = option.value; }}/>;
  }

  return createPortal(<>
    <link rel="stylesheet" href={cssUrl}/>
    <section aria-label={getMessage("settings_title_full_page_translation")} className="page-bar"
      lang={getIntlLocale()} dir={rtl ? "rtl" : "ltr"} translate="no" style={{ colorScheme }}
      onKeyDown={event => event.stopPropagation()}>
      <button className="bar-brand" aria-expanded={!collapsed} aria-label={getMessage("translation_bar")}
        title={getMessage("translation_bar")} onClick={() => setCollapsed(!collapsed)}>
        <Icon colorful svg="logo" size={20}/><strong>XTranslate</strong>
        <Icon material={collapsed ? "expand_more" : "expand_less"} size={14}/>
      </button>
      {!collapsed && <>
        <div className="bar-languages">
          {language("langFrom")}<Icon small material={rtl ? "arrow_back" : "arrow_forward"}/>{language("langTo")}
        </div>
        <SelectProvider className="bar-select bar-provider" inputId="page-provider" aria-label={getMessage("page_translation_provider")}
          value={settings.provider} filter={p => p.isAvailable() && p.canTranslateFullPage()} onChange={onProviderChange}
          menuPlacement="bottom"/>
        {!userStore.isProActive && <button className="bar-pro" aria-label={proLabel}
          title={proLabel} onClick={() => userStore.openSubscribePage()}>
          <span>{proLabel}</span><b>Pro</b>
        </button>}
        <label className="bar-visibility">
          <input type="checkbox" checked={settings.showTranslationBar !== false} onChange={e => { settings.showTranslationBar = e.target.checked; }}/>
          {getMessage("show_translation_bar")}
        </label>
        <button className="bar-stop" onClick={onStop}><Icon small material="undo"/>{getMessage("stop_page_translation")}</button>
      </>}
    </section>
  </>, shadow);
});
