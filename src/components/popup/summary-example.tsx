import React from "react";
import { getMessage } from "@/i18n";
import { getXTranslatePro } from "@/providers";

export function SummaryExample() {
  return <section className="summary-example">
    <strong>{getMessage("summary_example")}</strong>
    <p>{getMessage("summary_example_text")}</p>
    <a href={getXTranslatePro().subscribePageUrl} target="_blank" rel="noreferrer">{getMessage("pro_upgrade_button_label")}</a>
  </section>;
}
