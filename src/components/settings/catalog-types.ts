import type { ReactNode } from "react";
import type { LocalizationKey } from "@/i18n";

export const settingGroups = {
  translate: { label: "tab_text_input", icon: "translate" },
  pages: { label: "pages_pdf", icon: "web" },
  card: { label: "selection_card", icon: "select_all" },
  voice: { label: "settings_title_tts", icon: "volume_up" },
  shortcuts: { label: "keyboard_shortcuts", icon: "keyboard" },
  history: { label: "history_data", icon: "history" },
  interface: { label: "app_interface", icon: "tune" },
  account: { label: "account_pro", icon: "account_circle" },
} as const satisfies Record<string, { label: LocalizationKey; icon: string }>;

export type SettingGroup = keyof typeof settingGroups;

export interface Setting {
  id: string;
  label: LocalizationKey;
  context?: LocalizationKey;
  keywords?: LocalizationKey[];
  advanced?: boolean;
  control(id: string): ReactNode;
}
