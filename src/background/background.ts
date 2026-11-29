//-- Background (service worker)

import "../setup";
import "./storage.bgc";
import "../components/select-language/language-pairs.storage";
import "./scripting.bgc";
import "./history.bgc";
import "./metrics.bgc";
import "./user.bgc";
import "./translate-page.bgc";
import "./selected-text.bgc";

import { installOrUpdateAppActions } from "./install.bgc";
import { initActiveTabWatcher } from "./tabs.bgc";
import { initContextMenu } from "./contextMenu.bgc";
import { listenProxyConnection, listenProxyRequestActions } from "./httpProxy.bgc";

initContextMenu();
initActiveTabWatcher();
installOrUpdateAppActions();
listenProxyRequestActions();
listenProxyConnection();
