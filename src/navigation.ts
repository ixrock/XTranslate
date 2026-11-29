// TODO: use new view-transition API when available:
//  https://developer.chrome.com/blog/view-transitions-in-2025

import { createObservableHistory } from "mobx-observable-history";
import { createTab, getManifest, getURL, isOptionsPage } from "./extension";
import type { ITranslationResult, ProviderCodeName } from "./providers";

export const navigation = createObservableHistory(); // not available in service-worker aka "background page"

export type PageId = "settings" | "popup" | "translate" | "history";
export const defaultPageId: PageId = "settings";

export interface NavigationParams {
  page: PageId;
}

export interface TranslationPageParams extends NavigationParams {
  page: "translate";
  provider: ProviderCodeName;
  from: string; // source language
  to: string; // target language
  text: string;
}

export async function navigate<Params extends NavigationParams>(params: Params | string) {
  const searchParams = typeof params === "string" ? params : `?${new URLSearchParams(Object.entries(params))}`;
  if (isOptionsPage()) {
    navigation.push(searchParams);
  } else {
    const optionsPage = getURL(getManifest().options_ui.page).split("?")[0]; // chrome://%extension-id/options.html
    return createTab(optionsPage + searchParams);
  }
}

export function getUrlParams<Params extends NavigationParams>(withDefaults = true): Params {
  const pageParams = Object.fromEntries(navigation.searchParams.entries()) as unknown as Params;

  if (withDefaults) {
    pageParams.page ??= defaultPageId;
  }

  return pageParams;
}

export function getPageUrlAbs<Params = {}>(params: NavigationParams & Params, withDefaults = true): string {
  if (!params) params = getUrlParams<NavigationParams & Params>(withDefaults);
  return getURL(`/options.html?${new URLSearchParams({ ...params as NavigationParams })}`);
}

export function getTranslationPageUrl(params: Partial<TranslationPageParams>): string {
  return `?${new URLSearchParams({ ...params, page: "translate" })}`;
}

export interface TranslationWindowState {
  params: TranslationPageParams;
  translation?: ITranslationResult;
  summary?: string;
}

export async function takeTranslationWindowState(): Promise<TranslationWindowState | undefined> {
  const tab = await chrome.tabs.getCurrent();
  if (!tab?.id) return;
  const key = "translation-window:" + tab.id;
  const { [key]: state } = await chrome.storage.session.get(key);
  await chrome.storage.session.remove(key);
  return state as TranslationWindowState;
}
