import React from "react";
import { observer } from "mobx-react";
import { action, IObservableArray } from "mobx";
import { getMessage } from "@/i18n";
import { ReactSelect, ReactSelectOption } from "@/components/select";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Notifications } from "@/components/notifications";

export interface SettingsUrlListProps {
  inputId?: string;
  originsOnly?: boolean;
  urlList: IObservableArray<string>;
  title: string;
  infoTooltip?: React.ReactNode;
}

export const SettingsUrlList = observer(({ urlList, title, infoTooltip, inputId, originsOnly }: SettingsUrlListProps) => {
  return (
    <div className="SettingsEditUrlList flex gaps align-center" style={{ width: "100%" }}>
      {infoTooltip && (
        <Icon material="info_outline" tooltip={infoTooltip}/>
      )}
      <span>{inputId ? null : title} ({urlList.length})</span>
      <ReactSelect
        inputId={inputId}
        aria-label={title}
        value={null}
        className="box grow"
        menuNowrap={false}
        closeMenuOnSelect={false}
        placeholder={getMessage("settings_select_edit_list")}
        noOptionsMessage={() => getMessage("settings_select_empty_list")}
        options={urlList.map(value => ({ value, label: value }))}
        formatOptionLabel={({ value: url }: ReactSelectOption<string>) => <SettingsUrlListFormatLabel list={urlList} pageUrl={url}/>}
      />
      <Button
        primary
        label={getMessage("settings_select_add_url")}
        onClick={() => addListUrl({ list: urlList, title, originsOnly })}
      />
    </div>
  )
});

export const SettingsUrlListFormatLabel = (props: { pageUrl: string, list: IObservableArray<string> }) => {
  const { pageUrl, list } = props;

  const removeItem = action(() => {
    const index = list.indexOf(pageUrl);
    if (index > -1) list.splice(index, 1);
  });

  return (
    <div className="page-url-exception flex gaps align-center">
      <span className="box grow">{pageUrl}</span>
      <Icon small material="clear" onClick={removeItem}/>
    </div>
  )
};

export const addListUrl = action((params: { list: IObservableArray<string>, title: string, originsOnly?: boolean }) => {
  const pageUrl = window.prompt(params.title);
  if (pageUrl) {
    try {
      const url = new URL(pageUrl);
      const pageAddr = params.originsOnly ? url.origin : url.href;
      const alreadyExists = params.list.find(url => pageAddr === url);
      if (!alreadyExists) params.list.push(pageAddr);
    } catch (err) {
      Notifications.error(`${getMessage("settings_select_add_url_error")}: ${pageUrl}`);
    }
  }
});
