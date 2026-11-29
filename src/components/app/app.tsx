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
import { pageManager } from "./page-manager";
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
    const { Page } = pageManager.getComponents(pageId);
    const direction = isRTL(getLocale()) ? "rtl" : "ltr";

    return (
      <div className="App" style={{ direction }}>
        <DisplayModeSync/>
        <Header/>
        <PageContent page={pageId} viewKey={[filter, tools].join("/")} Page={Page}/>
        {pageId === "translate" && <SiteTranslation/>}
        <Notifications/>
        <ExportSettingsDialog/>
        <AppRateDialog/>
      </div>
    );
  }
}

function PageContent({ page, viewKey, Page }: { page: NavigationParams["page"]; viewKey: string; Page?: React.ComponentType }) {
  const [visited, setVisited] = React.useState(page === "translate");
  React.useEffect(() => { if (page === "translate") setVisited(true); }, [page]);
  const Translate = pageManager.getComponents("translate").Page;
  return <div className="PageContent">
    {(visited || page === "translate") && <div hidden={page !== "translate"}><Translate/></div>}
    {page !== "translate" && (Page ? <Page key={viewKey}/> : <p>Page not found</p>)}
  </div>;
}

// Render app
void App.init();

// Export storage instances to devtools-console (DEBUG-only)
export * as storages from "@/storages";
