import "./quick-search.scss";
import React from "react";
import { observer } from "mobx-react";
import { getMessage } from "@/i18n";
import { getUrlParams, navigate, type NavigationParams } from "@/navigation";
import { Icon } from "../icon";
import { catalog } from "../settings/catalog";
import { settingGroups } from "../settings/catalog-types";
import { groupIds, settingTitle, type SettingsRoute } from "../settings/settings";
import { fuzzyMatch } from "@/utils/fuzzyMatch";

type Destination = NavigationParams & Pick<SettingsRoute, "section" | "setting"> & { filter?: string };
interface SearchItem { title: string; path?: string; terms?: string; target: Destination }

function searchItems(query: string): SearchItem[] {
  const pages: SearchItem[] = [
    { title: getMessage("tab_text_input"), target: { page: "translate" } },
    { title: getMessage("tab_history"), target: { page: "history" } },
    { title: getMessage("saved_items"), path: getMessage("tab_history"), terms: getMessage("history_show_favorites_only"), target: { page: "history", filter: "saved" } },
    { title: getMessage("tab_settings"), target: { page: "settings" } },
  ];
  const groups: SearchItem[] = groupIds.map(section => ({
    title: getMessage(settingGroups[section].label), path: getMessage("tab_settings"), target: { page: "settings", section },
  }));
  const needle = query.trim().toLowerCase();
  if (!needle) return [...pages, ...groups];
  const settings: SearchItem[] = groupIds.flatMap(section => catalog[section].map(item => ({
    title: settingTitle(item), path: getMessage(settingGroups[section].label),
    terms: [item.id, ...item.keywords?.map(key => getMessage(key)) ?? []].join(" "),
    target: { page: "settings" as const, section, setting: item.id },
  })));
  const score = (item: SearchItem) => {
    const title = item.title.toLowerCase();
    if (title === needle) return 0;
    if (title.startsWith(needle)) return 1;
    if (title.includes(needle)) return 2;
    return 3;
  };
  return [...pages, ...groups, ...settings].filter(item =>
    fuzzyMatch([item.title, item.path, item.terms].filter(Boolean).join(" "), needle, { strict: true })
  ).sort((a, b) => score(a) - score(b));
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
  }, [open, active]);
  function choose(item?: SearchItem) {
    if (!item) return;
    dialog.current.close();
    const route = getUrlParams<SettingsRoute>();
    if (item.target.setting && route.setting === item.target.setting && route.section === item.target.section) {
      document.getElementById("control-" + route.setting)?.focus();
    } else void navigate(item.target);
  }

  return <>
    <button className="header-icon" aria-label={title} title={title + " (" + (navigator.platform.includes("Mac") ? "⌘K" : "Ctrl+K") + ")"} onClick={show}><Icon material="search"/></button>
    <dialog ref={dialog} className="quick-search" aria-label={title} onClose={() => setOpen(false)}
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
