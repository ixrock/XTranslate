import React from "react";
import { IReactionDisposer, reaction } from "mobx";
import { observer } from "mobx-react";
import { getDisplayMode, isDarkDisplayMode, settingsStore } from "../settings/settings.storage";

@observer
export class DisplayModeSync extends React.Component {
  private media = window.matchMedia("(prefers-color-scheme: dark)");
  private stopDisplayModeReaction?: IReactionDisposer;
  private unbindSystemTheme?: () => void;

  componentDidMount() {
    this.bindThemeSync();
  }

  componentWillUnmount() {
    this.stopDisplayModeReaction?.();
    this.unbindSystemTheme?.();
  }

  private bindThemeSync() {
    this.stopDisplayModeReaction = reaction(
      () => settingsStore.data.displayMode,
      this.syncDocumentTheme,
      { fireImmediately: true },
    );

    const onSystemThemeChange = () => {
      this.syncDocumentTheme();
    };

    if (typeof this.media.addEventListener === "function") {
      this.media.addEventListener("change", onSystemThemeChange);
      this.unbindSystemTheme = () => this.media.removeEventListener("change", onSystemThemeChange);
      return;
    }

    this.media.addListener(onSystemThemeChange);
    this.unbindSystemTheme = () => this.media.removeListener(onSystemThemeChange);
  }

  private syncDocumentTheme = () => {
    const displayMode = getDisplayMode(settingsStore.data.displayMode);
    const isDark = isDarkDisplayMode(displayMode, this.media.matches);

    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    document.documentElement.dataset.displayMode = displayMode;
  }

  render(): null { return null; }
}
