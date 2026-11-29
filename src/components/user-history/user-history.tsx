import "./user-history.scss";

import React from "react";
import groupBy from "lodash/groupBy";
import orderBy from "lodash/orderBy";
import { action, computed, makeObservable, observable, runInAction } from "mobx";
import { observer } from "mobx-react";
import { fuzzyMatch } from "@/utils";
import { getUrlParams, navigate, type NavigationParams } from "@/navigation";
import { ProviderCodeName } from "@/providers";
import { FileInput, ImportingFile, SearchInput } from "../input";
import { Button } from "../button";
import { settingsStore } from "../settings/settings.storage";
import { pageManager } from "../app/page-manager";
import { exportHistory, HistoryRecord, historyStorage, IHistoryItem, IHistoryItemId, IHistoryStorageItem, importHistory, ProviderHistoryRecord, toHistoryItem } from "./history.storage";
import { Icon } from "../icon";
import { Spinner } from "../spinner";
import { Notifications } from "../notifications";
import { getIntlLocale, getMessage } from "@/i18n";
import { favoritesStorage } from "./favorites.storage";
import { UserHistoryItem } from "./user-history-item";

enum HistoryTimeFrame {
  HOUR = "hour",
  DAY = "day",
  MONTH = "month",
  YEAR = "year",
  ALL = "all",
}

@observer
export class UserHistory extends React.Component {
  public importHistoryInput?: FileInput<string>;

  constructor(props: object) {
    super(props);
    makeObservable(this);
  }

  @observable page = 1;
  @observable searchText = "";
  @observable detailsVisible = observable.set<IHistoryItemId>();
  @observable showSettings = getUrlParams<NavigationParams & { tools?: string }>().tools === "clear";
  @observable showOnlyFavorites = getUrlParams<NavigationParams & { filter?: string }>().filter === "saved";
  @observable showImportExport = getUrlParams<NavigationParams & { tools?: string }>().tools === "files";
  @observable clearTimeFrame = HistoryTimeFrame.HOUR;
  @observable isLoaded = false;

  async componentDidMount() {
    await Promise.all([historyStorage.load(), favoritesStorage.load()]);
    this.isLoaded = true;
  }

  @computed get pageSize() {
    return this.page * settingsStore.data.historyPageSize;
  }

  @computed get items(): HistoryRecord<IHistoryItem> {
    const items: HistoryRecord<IHistoryItem> = {};
    const { translations } = historyStorage.toJS();
    const { favorites } = favoritesStorage.toJS();

    // convert history items to runtime format (instead of more compressed storage-type format)
    Object.entries(translations).forEach(([itemId, translationsByVendor]) => {
      items[itemId] = Object.fromEntries(
        Object.entries(translationsByVendor).map(([providerName, storageItem]: [ProviderCodeName, IHistoryStorageItem]) => {
          const isFavorite = favorites[itemId]?.[providerName];

          if (this.showOnlyFavorites && !isFavorite) {
            return;
          }

          return [providerName, toHistoryItem(storageItem)];
        }).filter(Boolean)
      );
    });

    return items;
  }

  @computed get itemsListSorted(): ProviderHistoryRecord<IHistoryItem>[] {
    let items: ProviderHistoryRecord<IHistoryItem>[] = Object.values(this.items)
      // has at least one result from translation vendor
      .filter(translation => Object.values(translation).length > 0);

    // handle search-results for render() & exporting data flow
    if (this.searchText.trim()) {
      items = items.filter(group => Object.values(group).some(item =>
        fuzzyMatch(item.text, this.searchText) || fuzzyMatch(item.translation, this.searchText)));
    }

    return orderBy(
      items,
      translation => Math.max(...Object.values(translation).map(item => item.date)),
      "desc", // latest on top
    )
  }

  @computed get itemsGroupedByDay(): Map<number/*day*/, ProviderHistoryRecord<IHistoryItem>[]> {
    const items = this.itemsListSorted
      .slice(0, this.pageSize)
      // skip: might be empty after manual removing (to avoid invalid-date in lodash.groupBy)
      .filter(translations => Object.values(translations).length > 0);

    // group items per day
    const itemsPerDay = groupBy(items, translations => {
      const creationTimes = Object.values(translations).map(item => item.date);
      if (!creationTimes.length) return;
      const latestTime = Math.max(...creationTimes);
      return new Date(new Date(latestTime).toDateString()).getTime(); // reset to beginning of the day
    });

    return new Map(
      Object.entries(itemsPerDay).map(([date, translations]) => [+date, translations])
    );
  }

  @computed get hasMore(): boolean {

    return this.itemsListSorted.length > this.pageSize;
  }

  private highlightSearch = (value: string): React.ReactNode => {
    const match = this.searchText && fuzzyMatch(value, this.searchText);
    if (!match) return value;
    const pattern = new RegExp("(" + match.matchedWords.join("|") + ")", "giu");
    return value.split(pattern).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part);
  };

  exportHistory(format: "json" | "csv") {
    const itemsFlat = this.itemsListSorted.map(results => Object.values(results)).flat();

    exportHistory(format, itemsFlat);
  }

  toggleDetails(itemId: IHistoryItemId) {
    const { detailsVisible: map } = this;
    if (map.has(itemId)) {
      map.delete(itemId);
    } else {
      map.add(itemId);
    }
  }

  @action
  clearItemsByTimeFrame = () => {
    let items: { id: IHistoryItemId, date: number }[] = this.itemsListSorted
      .map((translation: ProviderHistoryRecord<IHistoryItem>) => ({
        id: Object.values(translation)[0].id,
        date: Math.max(...Object.values(translation).map(item => item.date)),
      }));

    const latestEntryTime = new Date(Math.max(...items.map(({ date }) => date)));
    const { translations } = historyStorage.get();

    switch (this.clearTimeFrame) {
    case HistoryTimeFrame.ALL:
      return historyStorage.reset();

    case HistoryTimeFrame.HOUR:
      latestEntryTime.setHours(latestEntryTime.getHours(), 0, 0); // reset minutes and seconds
      break;

    case HistoryTimeFrame.DAY:
      latestEntryTime.setHours(0, 0, 0);
      break;

    case HistoryTimeFrame.MONTH:
      latestEntryTime.setHours(0, 0, 0);
      latestEntryTime.setDate(1); // set first day of the month
      break;

    case HistoryTimeFrame.YEAR:
      latestEntryTime.setHours(0, 0, 0);
      latestEntryTime.setMonth(0, 1);
      break;
    }

    items.forEach(item => {
      if (new Date(item.date).getTime() >= latestEntryTime.getTime()) {
        delete translations[item.id];
      }
    });
  }

  renderHistory() {
    if (!this.isLoaded) {
      return <Spinner center/>;
    }

    if (!this.itemsListSorted.length) return <div className="empty-history">
      <Icon material={this.showOnlyFavorites ? "bookmark_border" : "history"}/>
      <p>{getMessage(this.searchText ? "no_results" : this.showOnlyFavorites ? "empty_saved" : "empty_history")}</p>
      {!this.searchText && !this.showOnlyFavorites && !settingsStore.data.historyEnabled && <button onClick={() => void navigate({ page: "settings", section: "history", setting: "historyEnabled" })}>{getMessage("keep_history")}</button>}
    </div>;
    return (
      <div className="history">
        {Array.from(this.itemsGroupedByDay).map(([dayTime, translations]) => {
          return (
            <React.Fragment key={dayTime}>
              <div className="history-date">
                {new Date(dayTime).toLocaleDateString(getIntlLocale(), { day: 'numeric', month: 'long', year: 'numeric' })}
              </div>
              {translations.map((translation: ProviderHistoryRecord<IHistoryItem>) => {
                const historyItems = orderBy(Object.values(translation), 'date', 'desc');
                if (!historyItems.length) {
                  return; // might be empty group after manual items remove
                }
                const groupId = historyItems[0]?.id; // ID is the same for the whole group
                const isOpened = this.detailsVisible.has(groupId);
                const toggleGroup = () => this.toggleDetails(groupId);

                return (
                  <div className="history-group" key={groupId}>
                    <button className="history-summary" aria-expanded={isOpened} onClick={toggleGroup}>
                      <span><span dir="auto">{this.highlightSearch(historyItems[0].text)}</span><strong dir="auto">{this.highlightSearch(historyItems[0].translation)}</strong></span>
                      <small>{historyItems.map(item => item.vendor === "xtranslate_pro" ? "Pro" : item.vendor).join(" · ")}</small>
                      <Icon small material={isOpened ? "expand_less" : "expand_more"}/>
                    </button>
                    {isOpened && historyItems.map(item => (
                      <UserHistoryItem
                        key={item.vendor}
                        item={item}
                        showDetails
                        highlightSearch={this.highlightSearch}
                      />
                    ))}
                  </div>
                )
              })}
            </React.Fragment>
          )
        })}
      </div>
    );
  }

  onImport = async (files: ImportingFile<string>[]) => {
    var items: IHistoryStorageItem[] = [];
    files.forEach(({ file, data, error }) => {
      if (error) {
        return Notifications.error(getMessage("history_import_file_error", {
          fileName: file.name,
          errorInfo: error,
        }));
      }
      try {
        items.push(...JSON.parse(data));
      } catch (err) {
        console.error(`Parsing "${file.name}" has failed:`, err);
      }
    });
    runInAction(() => items.forEach(importHistory));
    Notifications.ok(getMessage("history_import_success", { itemsCount: items.length }));
  }

  renderHeader() {
    return <>
      <div className="history-bar">
        <SearchInput autoFocus showSearchIcon aria-label={getMessage("history_search_input_placeholder")}
          placeholder={getMessage("history_search_input_placeholder")} value={this.searchText}
          onChange={value => { this.searchText = value; this.page = 1; }}/>
        <button aria-label={getMessage("history_data")} title={getMessage("history_data")} onClick={() => void navigate({ page: "settings", section: "history" })}><Icon small material="tune"/></button>
      </div>
      <div className="history-tabs">{[false, true].map(saved => <button key={String(saved)} aria-pressed={this.showOnlyFavorites === saved}
        onClick={() => { this.showOnlyFavorites = saved; this.page = 1; }}>
        {getMessage(saved ? "saved_items" : "history_clear_period_all")}
      </button>)}</div>
      {this.showImportExport && <div className="history-tools">
        <button onClick={() => this.importHistoryInput.selectFiles()}>{getMessage("history_import_entries", { format: "JSON" })}</button>
        {(["json", "csv"] as const).map(format => <button key={format} onClick={() => this.exportHistory(format)}>
          {getMessage("history_export_entries", { format: format.toUpperCase() })}
        </button>)}
      </div>}
      {this.showSettings && <div className="history-tools">
        <select aria-label={getMessage("history_button_clear")} value={this.clearTimeFrame} onChange={e => this.clearTimeFrame = e.target.value as HistoryTimeFrame}>
          {Object.values(HistoryTimeFrame).map(v => <option key={v} value={v}>{getMessage(`history_clear_period_${v}`)}</option>)}
        </select>
        <Button accent label={getMessage("history_button_clear")} onClick={this.clearItemsByTimeFrame}/>
      </div>}
    </>;
  }

  render() {
    return (
      <div className="UserHistory flex column">
        <FileInput
          accept="application/json"
          outputType="text"
          onImport={this.onImport}
          ref={fileInput => {
            this.importHistoryInput = fileInput
          }}
        />
        {this.renderHeader()}
        {this.renderHistory()}
        {this.hasMore && (
          <div className="load-more flex justify-center">
            <Button
              primary label={getMessage("history_button_show_more")}
              onClick={() => this.page++}
            />
          </div>
        )}
      </div>
    );
  }
}

pageManager.registerComponents("history", {
  Page: UserHistory,
});
