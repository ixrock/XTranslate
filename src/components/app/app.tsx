//-- Main window app (options page)

import "./app.scss";
import "@/setup";
import React from "react";
import { createRoot } from "react-dom/client"
import { reaction } from "mobx";
import { observer } from "mobx-react";
import { preloadAppData } from "@/preloadAppData";
import { getManifest } from "@/extension";
import { Header, SiteTranslation } from "./header";
import { DisplayModeSync } from './display-mode'
import { Notifications } from "../notifications";
import { getUrlParams, type NavigationParams } from "@/navigation";
import { InputTranslation } from "../input-translation";
import { UserHistory } from "../user-history";
import { Settings } from "../settings";
import { ExportSettingsDialog } from "./export-settings-dialog";
import { AppRateDialog } from "./app-rate.dialog";
import { isRTL } from "@/providers";
import { getLocale } from "@/i18n";
import { sendMetric } from "@/background/metrics.bgc";
import { userSubscriptionRefreshAction } from "@/background/user.bgc";

@observer
export class App extends React.Component {
  static async init() {
    await preloadAppData(); // preload dependent data before initial app rendering
    void userSubscriptionRefreshAction({ force: true }); // always get latest user-subscription info

    const { name: appName, description: appDescription } = getManifest();
    const toolbarPopup = chrome.extension.getViews({ type: "popup" }).includes(window);
    document.documentElement.dataset.view = toolbarPopup ? "popup" : "page";
    document.title = `${appName} - ${appDescription}`;

    // create DOM placeholder
    const rootElem = document.createElement('div');
    const rootNode = createRoot(rootElem);
    rootElem.id = "XTranslateWindowApp";
    document.body.appendChild(rootElem);

    this.bindPageIdWatcher();
    rootNode.render(<App/>);
  }

  static bindPageIdWatcher() {
    return reaction(() => getUrlParams().page, pageId => {
      void sendMetric("screen_view", { screen_name: pageId })
    }, {
      fireImmediately: true,
    });
  }

  render() {
    const { page: pageId, filter, tools } = getUrlParams<NavigationParams & { filter?: string; tools?: string }>();
    const direction = isRTL(getLocale()) ? "rtl" : "ltr";

    return (
      <div className="App" style={{ direction }}>
        <DisplayModeSync/>
        <Header/>
        <PageContent page={pageId} viewKey={[filter, tools].join("/")}/>
        {pageId === "translate" && <SiteTranslation/>}
        <Notifications/>
        <ExportSettingsDialog/>
        <AppRateDialog/>
      </div>
    );
  }
}

function PageContent({ page, viewKey }: { page: NavigationParams["page"]; viewKey: string }) {
  const [visited, setVisited] = React.useState(page === "translate");
  React.useEffect(() => { if (page === "translate") setVisited(true); }, [page]);
  return <div className="PageContent">
    {(visited || page === "translate") && <div hidden={page !== "translate"}><InputTranslation/></div>}
    {page === "history" && <UserHistory key={viewKey}/>}
    {(page === "settings" || page === "popup") && <Settings/>}
  </div>;
}

// Render app
void App.init();

// Export storage instances to devtools-console (DEBUG-only)
export * as storages from "@/storages";
