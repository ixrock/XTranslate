import "./settings.scss";
import React from "react";
import { observer } from "mobx-react";
import { getMessage } from "@/i18n";
import { getUrlParams, navigate, type NavigationParams } from "@/navigation";
import { Icon } from "../icon";
import { Popup } from "../popup";
import { catalog, pageTranslationDefaults } from "./catalog";
import { settingGroups, type Setting, type SettingGroup } from "./catalog-types";
import { settingsStore } from "./settings.storage";
import { pageTranslationStorage } from "@/user-script/page-translator";

export interface SettingsRoute extends NavigationParams { section?: SettingGroup; setting?: string }
export const groupIds = Object.keys(settingGroups) as SettingGroup[];
export function settingTitle(item: Setting) {
  return [item.context && getMessage(item.context), getMessage(item.label)].filter(Boolean).join(" · ");
}

export function focusSetting(id: string) {
  const row = document.getElementById("setting-" + id);
  if (!row) return;
  const target = document.getElementById("control-" + id) ?? row.querySelector<HTMLElement>("input:not([type=hidden]),select,button,a[href],[tabindex='0']");
  (target ?? row).focus({ preventScroll: true });
  row.scrollIntoView({ block: "center" });
}

const SettingRow = observer(({ item, selected }: { item: Setting; selected: boolean }) => {
  React.useEffect(() => {
    if (selected) focusSetting(item.id);
  }, [item, selected]);
  const id = "control-" + item.id;
  return <div id={"setting-" + item.id} className="setting-row" tabIndex={-1} data-selected={selected || undefined}>
    <label htmlFor={id}>{settingTitle(item)}</label>
    <div className="setting-control">{item.control(id)}</div>
  </div>;
});

export const Settings = observer(() => {
  const route = getUrlParams<SettingsRoute>();
  const legacyPdfLink = route.section === "pages" && route.setting === "customPdfViewer";
  const section = route.page === "popup" || legacyPdfLink ? "card" : route.section;
  if (!groupIds.includes(section)) return <main className="settings-home">
    <h1>{getMessage("tab_settings")}</h1>
    {groupIds.map(id => <button key={id} onClick={() => void navigate({ page: "settings", section: id })}>
      <Icon material={settingGroups[id].icon}/><span>{getMessage(settingGroups[id].label)}</span><Icon small material="chevron_right"/>
    </button>)}
  </main>;
  return <SettingsSection key={section} section={section} target={route.setting}/>;
});

const SettingsSection = observer(({ section, target }: { section: SettingGroup; target?: string }) => {
  const entries = catalog[section];
  const selectedAdvanced = entries.some(item => item.id === target && item.advanced);
  const [expanded, setExpanded] = React.useState(false);
  const storedExpanded = section === "card" ? settingsStore.data.showPopupAdvancedCustomization :
    section === "pages" ? pageTranslationStorage.get().showMore : expanded;
  const open = storedExpanded || selectedAdvanced;
  const toggle = () => {
    if (selectedAdvanced) void navigate({ page: "settings", section });
    if (section === "card") settingsStore.data.showPopupAdvancedCustomization = !open;
    else if (section === "pages") pageTranslationStorage.get().showMore = !open;
    else setExpanded(!open);
  };
  const renderEntry = (item: Setting) => <SettingRow key={item.id} item={item} selected={item.id === target}/>;
  return <main className="settings-section">
    <button className="back-link" onClick={() => void navigate({ page: "settings" })}>‹ {getMessage("tab_settings")}</button>
    <h1>{getMessage(settingGroups[section].label)}</h1>
    {section === "translate" && <>
      <section className="page-translation-defaults" aria-labelledby="page-translation-heading">
        <header>
          <h2 id="page-translation-heading">{getMessage("settings_title_full_page_translation")}</h2>
          <button onClick={() => void navigate({ page: "settings", section: "pages" })}>
            {getMessage(settingGroups.pages.label)}<Icon small material="chevron_right"/>
          </button>
        </header>
        <div className="page-translation-fields">{pageTranslationDefaults.map(renderEntry)}</div>
      </section>
      <h2>{getMessage("text_and_selections")}</h2>
    </>}
    {section === "card" && <div className="card-preview"><Popup previewMode translation={null} error={null} lastParams={null}/></div>}
    {entries.filter(item => !item.advanced).map(renderEntry)}
    {entries.some(item => item.advanced) && <>
      <button className="advanced-toggle" aria-expanded={open} onClick={toggle}>
        <Icon small material={open ? "expand_less" : "expand_more"}/>{getMessage("advanced_settings")}
      </button>
      {open && entries.filter(item => item.advanced).map(renderEntry)}
    </>}
  </main>;
});
