import "./header.scss";
import React from "react";
import { observer } from "mobx-react";
import { getUrlParams, navigate } from "@/navigation";
import { getMessage } from "@/i18n";
import { userStore } from "@/pro";
import { activeTabStorage } from "@/background/tabs.bgc";
import { translateActivePageAction } from "@/background/translate-page.bgc";
import { pageTranslationStorage } from "@/user-script/page-translator";
import { QuickSearch } from "./quick-search";
import { Icon } from "../icon";
import { useProLiteBannerNotification } from "./hooks/use-pro-lite-banner-notification";
import { getDisplayMode, getNextDisplayMode, settingsStore } from "../settings/settings.storage";

export const Header = observer(() => {
  const { page } = getUrlParams();
  const paid = userStore.isProActive && userStore.isPaidUser;
  const proTitle = getMessage(paid ? "account_pro" : "pro_upgrade_button_label");
  const mode = getDisplayMode(settingsStore.data.displayMode);
  const nextMode = getNextDisplayMode(mode);
  const themeNames = { auto: "theme_system", day: "theme_light", night: "theme_dark" } as const;
  const themeTitle = `${getMessage("settings_title_appearance")} · ${getMessage(themeNames[mode])} → ${getMessage(themeNames[nextMode])}`;
  useProLiteBannerNotification();
  return <header className="app-header">
    <div className="brand-bar">
      <div className="brand"><img src="assets/icons/48.png" alt="" width="28" height="28"/>XTranslate
        <button className="pro-link" title={proTitle} aria-label={proTitle}
          onClick={() => void navigate({ page: "settings", section: "account" })}>
          {!paid && <Icon small material="auto_awesome"/>}Pro
        </button>
      </div>
      <QuickSearch/>
      <button className="header-icon" title={themeTitle} aria-label={themeTitle}
        onClick={() => settingsStore.data.displayMode = nextMode}><Icon material={{ auto: "brightness_auto", day: "light_mode", night: "dark_mode" }[mode]}/></button>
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
  const origin = site.origin;
  const active = pageTranslationStorage.get().alwaysTranslatePages.includes(origin);
  return <button className="site-action" aria-pressed={active} onClick={async () => {
    await translateActivePageAction({ action: "toggle" });
    window.close();
  }}><Icon small material="language"/><span>{getMessage(site.protocol === "file:" ? "always_local_files" : "always_this_site")}</span><span className="site-domain">{site.hostname}</span></button>;
});
