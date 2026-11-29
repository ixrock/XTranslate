import React from "react";
import "./language-pairs.scss";
import { observer } from "mobx-react";
import { getMessage } from "@/i18n";
import { getTranslator, type ITranslationResult, ProviderCodeName, Translator } from "@/providers";
import { Icon } from "../icon";
import { editLanguagePairs, getLanguagePairs, type LanguagePair } from "./language-pairs.storage";

interface LanguagePairsProps {
  provider: ProviderCodeName;
  from: string;
  to: string;
  translation?: ITranslationResult;
  allowSaveAuto?: boolean;
  inputId?: string;
  compact?: boolean;
  onSelect(from: string, to: string): void;
}

export const LanguagePairs = observer(({ provider, from, to, translation, allowSaveAuto, inputId, compact, onSelect }: LanguagePairsProps) => {
  const translator = getTranslator(provider);
  const pairs = getLanguagePairs();
  const detected = from === "auto" ? translation?.langDetected : undefined;
  const pairFrom = detected ?? from;
  const pairTo = detected ? translation.langTo ?? to : to;
  const canSave = (allowSaveAuto || pairFrom !== "auto") && pairFrom !== pairTo && translator.canTranslate(pairFrom, pairTo);
  const saved = pairs.some(([source, target]) => source === pairFrom && target === pairTo);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const trigger = React.useRef<HTMLButtonElement>(null);
  const listId = React.useId();
  const label = getMessage("language_pairs");
  const current = translator.getLangPairTitle(from, to);
  const saveLabel = getMessage(saved ? "saved_item" : detected ? "save_item" : "save_language_pair");
  const saveTitle = saveLabel + " · " + translator.getLangPairTitle(pairFrom, pairTo);

  function close() {
    setOpen(false);
    setQuery("");
    trigger.current?.focus({ preventScroll: true });
  }

  function setSaved(pair: LanguagePair, save: boolean) {
    trigger.current?.focus({ preventScroll: true });
    void editLanguagePairs({ pair, save });
  }

  const needle = query.trim().toLowerCase();
  const visible = needle ? pairs.filter(([source, target]) =>
    (source + " " + target + " " + translator.getLangPairTitle(source, target)).toLowerCase().includes(needle)) : pairs;
  return <div className="language-pairs" role="group" aria-label={label}
    onKeyDown={e => {
      if (!open) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") e.stopPropagation();
    }}>
    <button type="button" ref={trigger} id={inputId} aria-expanded={open} aria-controls={listId}
      aria-label={compact ? label + " · " + current : undefined} title={compact ? label + " · " + current : undefined}
      onClick={() => open ? close() : setOpen(true)}>
      <Icon small material={compact ? "translate" : "star_border"}/>
      {compact ? <bdi dir="ltr">{Translator.getLangPairTitleShort(from, to)}</bdi> : label + " (" + pairs.length + ")"}
      <Icon small material={open ? "expand_less" : "expand_more"}/>
    </button>
    {canSave && (!compact || open || detected) && <button type="button" disabled={saved} title={saveTitle}
      onClick={() => setSaved([pairFrom, pairTo], true)}>
      <Icon small material={saved ? "check" : "add"}/>{saveLabel}
      {detected && <> <bdi dir="ltr">{Translator.getLangPairTitleShort(pairFrom, pairTo)}</bdi></>}
    </button>}
    <div id={listId} hidden={!open} className="pair-list">
      {open && <>
        {(pairs.length > 8 || query) && <input type="search" value={query} onChange={e => setQuery(e.target.value)}
          aria-label={getMessage("history_icon_tooltip_search")} placeholder={getMessage("history_icon_tooltip_search")}/>}
        {visible.length ? <ul>{visible.map(([source, target]) => {
          const title = translator.getLangPairTitle(source, target);
          const active = source === from && target === to;
          return <li key={source + ":" + target}>
            <button type="button" aria-current={active || undefined} disabled={!translator.canTranslate(source, target)}
              onClick={() => { close(); if (!active) onSelect(source, target); }}>
              <bdi>{title}</bdi>{active && <Icon small material="check"/>}
            </button>
            <button type="button" title={getMessage("remove_language_pair") + " · " + title}
              aria-label={getMessage("remove_language_pair") + " · " + title}
              onClick={() => setSaved([source, target], false)}>
              <Icon small material="close"/>
            </button>
          </li>;
        })}</ul> : <small role="status">{getMessage(needle ? "no_results" : "settings_select_empty_list")}</small>}
      </>}
    </div>
  </div>;
});
