//-- Background (service worker)

import "../setup";
import "./storage.bgc";
import "./scripting.bgc";
import "./history.bgc";
import "./metrics.bgc";
import "./user.bgc";
import "./translate-page.bgc";
import "./selected-text.bgc";
import { clearReaderOnClose } from "./reader.bgc";

import { installOrUpdateAppActions } from "./install.bgc";
import { initActiveTabWatcher } from "./tabs.bgc";
import { initContextMenu } from "./contextMenu.bgc";
import { listenProxyConnection, listenProxyRequestActions } from "./httpProxy.bgc";

chrome.tabs.onRemoved.addListener(clearReaderOnClose);
initContextMenu();
initActiveTabWatcher();
installOrUpdateAppActions();
listenProxyRequestActions();
listenProxyConnection();
