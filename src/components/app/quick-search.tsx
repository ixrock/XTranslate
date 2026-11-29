import "./quick-search.scss";
import React from "react";
import { observer } from "mobx-react";
import { defaultLocale, getLocale, getMessage, messagesMap, type LocalizationKey } from "@/i18n";
import { getUrlParams, navigate, type NavigationParams } from "@/navigation";
import { Icon } from "../icon";
import { catalog } from "../settings/catalog";
import { settingGroups } from "../settings/catalog-types";
import { focusSetting, groupIds, settingTitle, type SettingsRoute } from "../settings/settings";

type Destination = NavigationParams & Pick<SettingsRoute, "section" | "setting"> & { filter?: string };
interface SearchItem { title: string; path?: string; terms?: string; target: Destination }

const searchAliases: Partial<Record<LocalizationKey, LocalizationKey[]>> = {
  selection_card: ["setting_title_popup", "settings_title_appearance"],
  web_pages: ["settings_title_full_page_translation"],
  translate_pdf_selection: ["pdf_use_custom_viewer", "pdf_use_custom_viewer_info", "pages_pdf"],
  settings_title_tts: ["settings_title_voice"],
  card_shadow: ["sub_header_box_shadow"],
  type_shadow: ["text_shadow"],
  selection_limit: ["popup_safe_translation_chars_limit"],
  input_auto: ["text_input_auto_translation_enabled"],
  typing_delay_ms: ["translation_delay"],
  pro_voice: ["pro_select_tts_voice"],
};

function searchTerms(...keys: LocalizationKey[]) {
  const local = messagesMap[getLocale()];
  const english = messagesMap[defaultLocale];
  return keys.flatMap(key => [key, ...(searchAliases[key] ?? [])])
    .flatMap(key => [local?.[key]?.value, english?.[key]?.value]).join(" ");
}

function searchItems(query: string): SearchItem[] {
  const pages: SearchItem[] = [
    { title: getMessage("tab_text_input"), terms: searchTerms("tab_text_input"), target: { page: "translate" } },
    { title: getMessage("tab_history"), terms: searchTerms("tab_history"), target: { page: "history" } },
    { title: getMessage("saved_items"), path: getMessage("tab_history"), terms: searchTerms("saved_items", "history_show_favorites_only"), target: { page: "history", filter: "saved" } },
    { title: getMessage("tab_settings"), terms: searchTerms("tab_settings"), target: { page: "settings" } },
  ];
  const route = getUrlParams<SettingsRoute>();
  const current = route.page === "popup" ? "card" : route.section;
  const sections = groupIds.includes(current) ? [current, ...groupIds.filter(id => id !== current)] : groupIds;
  const items: SearchItem[] = [...pages];
  for (const section of sections) {
    const groupLabel = settingGroups[section].label;
    const path = getMessage(groupLabel);
    const terms = searchTerms(groupLabel);
    items.push({ title: path, path: getMessage("tab_settings"), terms, target: { page: "settings", section } });
    for (const item of catalog[section]) {
      const labels = searchTerms(item.label, ...(item.context ? [item.context] : []), ...(item.keywords ?? []));
      items.push({ title: settingTitle(item), path, terms: [terms, labels, item.id].join(" "),
        target: { page: "settings", section, setting: item.id } });
    }
  }
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  const words = needle.match(/[\p{L}\p{M}\p{N}]+/gu);
  if (!words) return [];
  const score = (item: SearchItem) => {
    const title = item.title.toLowerCase();
    if (title === needle) return 0;
    if (title.startsWith(needle)) return 1;
    if (title.includes(needle)) return 2;
    return 3;
  };
  return items.filter(item => {
    const text = [item.title, item.path, item.terms].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  }).sort((a, b) => score(a) - score(b));
}

export const QuickSearch = observer(() => {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const title = getMessage("quick_search");
  const items = open ? searchItems(query) : [];

  function show() {
    if (dialog.current.open) return;
    setQuery(""); setActive(0); setOpen(true);
    dialog.current.showModal();
    input.current.focus();
  }
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!e.defaultPrevented && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.code === "KeyK") {
        e.preventDefault();
        if (dialog.current.open) dialog.current.close();
        else if (!document.querySelector("dialog[open]")) show();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  React.useEffect(() => {
    if (open) document.getElementById("search-option-" + active)?.scrollIntoView({ block: "nearest" });
  }, [open, active, query]);
  function choose(item?: SearchItem) {
    if (!item) return;
    dialog.current.close();
    const route = getUrlParams<SettingsRoute>();
    if (item.target.setting && route.setting === item.target.setting && route.section === item.target.section) {
      focusSetting(route.setting);
    } else void navigate(item.target);
  }

  return <>
    <button className="header-icon" aria-label={title} title={title + " (" + (navigator.platform.includes("Mac") ? "⌘K" : "Ctrl+K") + ")"} onClick={show}><Icon material="search"/></button>
    <dialog ref={dialog} className="quick-search" aria-label={title} onClose={() => setOpen(dialog.current.open)}
      onKeyDown={e => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) { e.preventDefault(); dialog.current.close(); }
      }}
      onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
      <div className="search-box">
        <div className="search-bar"><Icon material="search"/><input ref={input} type="search" value={query} placeholder={title}
          autoComplete="off" aria-label={title} role="combobox" aria-autocomplete="list" aria-expanded={open}
          aria-controls="search-destinations" aria-activedescendant={items[active] ? "search-option-" + active : undefined}
          onChange={e => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") { e.preventDefault(); choose(items[active]); }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive(i => Math.max(0, Math.min(items.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
            }
          }}/>
          <button aria-label={getMessage("back_button")} onClick={() => dialog.current.close()}>Esc</button>
        </div>
        <div id="search-destinations" role="listbox" aria-label={title} className="search-results">
          {items.map((item, i) => <div key={JSON.stringify(item.target)} role="option" aria-selected={i === active} id={"search-option-" + i}
            onClick={() => choose(item)}><span>{item.title}</span>{item.path && <small>{item.path}</small>}</div>)}
        </div>
        {open && !items.length && <p role="status">{getMessage("no_results")}</p>}
      </div>
    </dialog>
  </>;
});
