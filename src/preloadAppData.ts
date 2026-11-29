/**
 * Preload app's base settings and all required data before initial rendering.
 */

import { i18nInit } from "./i18n";
import { createLogger, LoggerColor } from "./utils/createLogger";
import { settingsStore } from "./components/settings/settings.storage";
import { loadLanguagePairs } from "./components/select-language/language-pairs.storage";
import { themeStore } from "./components/theme-manager/theme.storage";
import { favoritesStorage } from "./components/user-history/favorites.storage";
import { pageTranslationStorage } from "@/user-script/page-translator";

export async function preloadAppData(...extras: Promise<any>[]) {
  const logger = createLogger({ systemPrefix: `[PRELOAD]`, prefixColor: LoggerColor.INFO_SYSTEM });
  const loadingTimer = logger.time("preloadAppData()");

  try {
    loadingTimer.start();
    await Promise.all([
      i18nInit(),
      settingsStore.load(),
      loadLanguagePairs(),
      themeStore.load(),
      favoritesStorage.load(),
      pageTranslationStorage.load(),
      ...extras,
    ]);
    loadingTimer.stop();
  } catch (error) {
    logger.error(`data fetching failed: ${error}`);
  }
}
