import "./header.scss";
import React from "react";
import { observer } from "mobx-react";
import { websiteURL } from "@/config";
import { getUrlParams, navigate } from "@/navigation";
import { getLanguageName, getMessage } from "@/i18n";
import { getTranslator } from "@/providers";
import { userStore } from "@/pro";
import { activeTabStorage } from "@/background/tabs.bgc";
import { translateActivePageAction } from "@/background/translate-page.bgc";
import { pageTranslationStorage } from "@/user-script/page-translator";
import { QuickSearch } from "./quick-search";
import { Icon } from "../icon";
import { useProLiteBannerNotification } from "./hooks/use-pro-lite-banner-notification";

export const Header = observer(() => {
  const { page } = getUrlParams();
  const paid = userStore.isProActive && userStore.isPaidUser;
  const proTitle = getMessage(paid ? "account_pro" : "pro_upgrade_button_label");
  useProLiteBannerNotification();
  return <header className="app-header">
    <div className="brand-bar">
      <div className="brand">
        <a className="brand-home" href={websiteURL} target="_blank" rel="noreferrer"
          aria-label={getMessage("xtranslate_website")} title={getMessage("xtranslate_website")}>
          <img src="assets/icons/48.png" alt="" width="24" height="24"/>XTranslate
        </a>
        <button className="pro-link" title={proTitle} aria-label={proTitle}
          onClick={() => void navigate({ page: "settings", section: "account" })}>
          {!paid && <Icon small material="auto_awesome"/>}Pro
        </button>
      </div>
      <QuickSearch/>
      <button className="header-icon" aria-label={getMessage("tab_settings")} title={getMessage("tab_settings")}
        aria-current={page === "settings" || page === "popup" ? "page" : undefined}
        onClick={() => void navigate({ page: "settings" })}><Icon material="tune"/></button>
    </div>
    <nav className="primary-nav">
      {(["translate", "history"] as const).map(id => <button key={id} aria-current={page === id ? "page" : undefined}
        onClick={() => void navigate({ page: id })}>
        <Icon small material={id === "translate" ? "translate" : "history"}/>
        {getMessage(id === "translate" ? "tab_text_input" : "tab_history")}
      </button>)}
    </nav>
  </header>;
});

export const SiteTranslation = observer(() => {
  const tab = activeTabStorage.get();
  const site = URL.parse(tab.url);
  if (!site || !["https:", "http:", "file:"].includes(site.protocol)) return null;
  const { alwaysTranslatePages, langTo, provider } = pageTranslationStorage.get();
  const active = alwaysTranslatePages.includes(site.origin);
  const translator = getTranslator(provider);
  const lang = <bdi>{getLanguageName(langTo, translator?.langTo[langTo])}</bdi>;
  return <button className="site-action" aria-pressed={active} onClick={async () => {
    await translateActivePageAction({ action: "toggle" });
    window.close();
  }}>
    <Icon small material="language"/>
    <span>{active ? <>
      {getMessage("stop_page_translation")}
      <small><bdi>{translator?.title ?? provider}</bdi> · {lang}</small>
    </> : getMessage(site.protocol === "file:" ? "always_local_files" : "always_this_site", { lang })}</span>
    <bdi className="site-domain">{site.hostname}</bdi>
  </button>;
});
