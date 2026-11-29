import React from "react";
import { runInAction } from "mobx";
import { getMessage, type LocalizationKey } from "@/i18n";
import { base64Encode } from "@/utils";
import { ColorPicker } from "../color-picker";
import type { Setting } from "../settings/catalog-types";
import { settingsStore, isDarkDisplayMode } from "../settings/settings.storage";
import { cardColors, customFont, themeStore, type CardPalette } from "./theme.storage";

const advanced = true;
type NumberKey = "fontSize" | "boxShadowBlur" | "textShadowRadius" | "textShadowOffsetX" | "textShadowOffsetY" |
  "borderWidth" | "borderRadius" | "minWidth" | "minHeight" | "maxWidth" | "maxHeight";
type ColorKey = "bgcMain" | "bgcSecondary" | "boxShadowColor" | "textColor" | "textShadowColor" | "borderColor";

function numeric(key: NumberKey, label: LocalizationKey, context: LocalizationKey, min: number, max: number): Setting {
  return { id: key, label, context, keywords: key === "boxShadowBlur" ? ["box_shadow_blur"] : undefined, advanced: key !== "fontSize", control: id =>
    <input id={id} type="number" min={min} max={max} value={themeStore.data[key]} onChange={evt => {
      if (evt.target.validity.valid && Number.isFinite(evt.target.valueAsNumber)) themeStore.data[key] = evt.target.valueAsNumber;
    }}/>
  };
}

function presetColors() {
  const { palette } = themeStore.data;
  if (!palette || palette === "custom") return;
  const dark = palette === "dark" || (palette === "auto" && isDarkDisplayMode(settingsStore.data.displayMode, matchMedia("(prefers-color-scheme: dark)").matches));
  const colors = cardColors[dark ? "dark" : "light"];
  return { bgcMain: colors.surface, bgcLinear: false, textColor: colors.text, borderColor: colors.edge, boxShadowColor: colors.shadow };
}

function useCustomColors() {
  const colors = presetColors();
  if (colors) Object.assign(themeStore.data, colors, { palette: "custom" });
}

function color(key: ColorKey, label: LocalizationKey, context: LocalizationKey): Setting {
  return { id: key, label, context, advanced, control: id =>
    <ColorPicker position={{ right: true, bottom: true }} id={id} label={getMessage(context) + " · " + getMessage(label)} value={{ ...themeStore.data, ...presetColors() }[key]} onChange={v => { useCustomColors(); themeStore.data[key] = v; }}/>
  };
}

async function importFont(file?: File) {
  if (!file) return;
  const fontDataBase64 = base64Encode(await file.arrayBuffer());
  const fileName = file.name.replace(/\.[^.]+$/, "");
  runInAction(() => {
    customFont.set({ fontDataBase64, fileName, type: file.type });
    themeStore.data.fontFamily = fileName;
  });
}

export const appearanceSettings: Setting[] = [
  { id: "cardPalette", label: "settings_title_appearance", control: id => <select id={id} value={themeStore.data.palette ?? "custom"} onChange={e => themeStore.data.palette = e.target.value as CardPalette}>
    <option value="auto">{getMessage("theme_system")}</option><option value="light">{getMessage("theme_light")}</option>
    <option value="dark">{getMessage("theme_dark")}</option><option value="custom">{getMessage("theme_custom")}</option></select> },
  numeric("fontSize", "text_size", "sub_header_text", 10, 50),
  color("bgcMain", "background_color", "sub_header_background"),
  { id: "bgcLinear", label: "background_linear_gradient", context: "sub_header_background", advanced, control: id =>
    <input id={id} type="checkbox" checked={presetColors() ? false : themeStore.data.bgcLinear} onChange={e => { useCustomColors(); themeStore.data.bgcLinear = e.target.checked; }}/> },
  color("bgcSecondary", "secondary_background", "sub_header_background"),
  numeric("boxShadowBlur", "text_shadow_size", "card_shadow", 0, 100),
  color("boxShadowColor", "box_shadow_color", "card_shadow"),
  { id: "boxShadowInner", label: "box_shadow_inner", context: "card_shadow", advanced, control: id =>
    <input id={id} type="checkbox" checked={themeStore.data.boxShadowInner} onChange={e => themeStore.data.boxShadowInner = e.target.checked}/> },
  color("textColor", "text_color", "sub_header_text"),
  { id: "fontFamily", label: "text_font_family", advanced, control: id =>
    <select id={id} value={themeStore.data.fontFamily} onChange={e => themeStore.data.fontFamily = e.target.value}>
      {Array.from(new Set([...themeStore.bundledFonts.map(f => f.familyName), customFont.get().fileName, themeStore.data.fontFamily])).filter(Boolean).map(f => <option key={f}>{f}</option>)}
    </select> },
  { id: "customFont", label: "custom_font_select", advanced, control: id =>
    <input id={id} type="file" accept=".ttf,.otf,.woff,.woff2" onChange={e => void importFont(e.target.files?.[0])}/> },
  numeric("textShadowRadius", "text_shadow_size", "type_shadow", 0, 100),
  numeric("textShadowOffsetX", "text_shadow_offset_x", "type_shadow", -100, 100),
  numeric("textShadowOffsetY", "text_shadow_offset_y", "type_shadow", -100, 100),
  color("textShadowColor", "text_shadow_color", "type_shadow"),
  numeric("borderWidth", "border_width", "sub_header_border", 0, 25),
  { id: "borderStyle", label: "border_style", context: "sub_header_border", advanced, control: id =>
    <select id={id} value={themeStore.data.borderStyle} onChange={e => themeStore.data.borderStyle = e.target.value}>
      {themeStore.borderStyle.map(v => <option key={v}>{v}</option>)}
    </select> },
  color("borderColor", "border_color", "sub_header_border"),
  numeric("borderRadius", "border_radius", "sub_header_border", 0, 50),
  numeric("minWidth", "box_size_min_width", "sub_header_box_size", 0, 500),
  numeric("minHeight", "box_size_min_height", "sub_header_box_size", 0, 500),
  numeric("maxWidth", "box_size_max_width", "sub_header_box_size", 0, 500),
  numeric("maxHeight", "box_size_max_height", "sub_header_box_size", 0, 500),
  { id: "resetTheme", label: "reset_to_default_button_text", context: "settings_title_appearance", advanced, control: id =>
    <button id={id} type="button" onClick={() => themeStore.reset()}>{getMessage("reset_to_default_button_text")}</button> },
];
