import React from "react";
import { observer } from "mobx-react";
import { getMessage } from "@/i18n";
import { getTranslator, ProviderCodeName, Translator } from "@/providers";
import { Icon } from "../icon";
import { settingsStore } from "../settings/settings.storage";

interface LanguagePairsProps {
  provider: ProviderCodeName;
  from: string;
  to: string;
  inputId?: string;
  onSelect(from: string, to: string): void;
}

export const LanguagePairs = observer(({ provider, from, to, inputId, onSelect }: LanguagePairsProps) => {
  const translator = getTranslator(provider);
  const pairs = settingsStore.data.languagePairs ?? [];
  const selected = pairs.find(([source, target]) => source === from && target === to);
  const action = getMessage(selected ? "remove_language_pair" : "save_language_pair");
  const title = action + " · " + translator.getLangPairTitle(from, to);
  const available = pairs.filter(([source, target]) => translator.canTranslate(source, target));

  return <div className="language-pairs" role="group" aria-label={getMessage("language_pairs")}>
    <button type="button" id={inputId} aria-label={title} title={title} onClick={() => {
      if (selected) settingsStore.data.languagePairs = pairs.filter(pair => pair !== selected);
      else settingsStore.data.languagePairs = [...pairs, [from, to]];
    }}><Icon small material={selected ? "star" : "star_border"}/>{!available.length && action}</button>
    {available.map(([source, target]) =>
      <button type="button" key={source + ":" + target} title={translator.getLangPairTitle(source, target)}
        aria-label={translator.getLangPairTitle(source, target)} aria-current={from === source && to === target || undefined}
        onClick={() => onSelect(source, target)}>{Translator.getLangPairTitleShort(source, target)}</button>
    )}
  </div>;
});
