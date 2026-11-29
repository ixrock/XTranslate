import React from "react";
import { getMessage } from "@/i18n";
import { getXTranslatePro } from "@/providers";

export function SummaryExample({ children }: React.PropsWithChildren) {
  return <section className="summary-example">
    <strong>{getMessage("summary_example")}</strong>
    <blockquote lang="en" dir="ltr">I read a page every morning. After a month, words that used to slow me down started to look familiar.</blockquote>
    <p>{getMessage("summary_example_text")}</p>
    {children ?? <a href={getXTranslatePro().subscribePageUrl} target="_blank" rel="noreferrer">{getMessage("pro_upgrade_button_label")}</a>}
  </section>;
}
