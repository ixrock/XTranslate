import "./pro-user-info.scss";
import React from "react";
import { observer } from "mobx-react";
import { formatTime, cssNames } from "@/utils";
import { formatNumber, getIntlLocale, getMessage } from "@/i18n";
import { Tooltip } from "@/components/tooltip";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { userStore } from "@/pro";
import { SummaryExample } from "../popup/summary-example";

export const ProUserInfo = observer(ProUserInfoRaw);

export function ProUserInfoRaw() {
  const {
    user,
    subscription,
    isProActive,
    remainTextTokens,
    remainSecondsTTSRoughly,
    pricePerMonth,
    apiProvider,
    isProExpired,
  } = userStore;

  const accountLink = <a className="pro-account-link" href={user ? apiProvider.billingPageUrl : apiProvider.loginUrl}
    target="_blank" rel="noreferrer">
    {getMessage(user ? "open_xtranslate_account" : "sign_in_to_xtranslate")}<Icon material="open_in_new" size={14}/>
  </a>;

  const offer = !(isProActive && userStore.isPaidUser) && <div className="pro-offer">
    <p>{getMessage("pro_version_ai_summarize_feature")}</p>
    <SummaryExample>
      <Button primary href={apiProvider.subscribePageUrl} target="_blank" id="subscribe-pro"
        label={getMessage("pro_upgrade_button_label")}/>
      {userStore.pricing?.MONTHLY_LITE?.priceCentsUSD > 0 && <Tooltip anchorId="subscribe-pro" following>
        {getMessage("pro_upgrade_button_tooltip", { pricePerMonth })}
      </Tooltip>}
    </SummaryExample>
  </div>;

  if (isProActive || isProExpired) {
    const expirationDate = new Date(subscription.periodEnd).toLocaleString(getIntlLocale());

    const subscriptionActiveTooltip = (
      <>
        <p>
          {getMessage("pro_user_subscription", {
            plan: subscription.planType,
            periodEnd: expirationDate,
          })}
        </p>
        <p>
          {getMessage("pro_user_remain_text_tokens", {
            tokens: formatNumber({ value: remainTextTokens })
          })}
        </p>
        <p>
          {
            getMessage("pro_user_remain_tts_seconds_approx", {
              timeRange: formatTime(remainSecondsTTSRoughly),
            })
          }
        </p>
      </>
    );

    const subscriptionDeactivatedTooltip = (
      <>
        {getMessage("pro_user_subscription_inactive", {
          plan: subscription.planType,
          status: subscription.cycleStatus,
          periodEnd: expirationDate,
        })}
      </>
    );

    const subscriptionInfoTooltip = isProActive
      ? subscriptionActiveTooltip
      : subscriptionDeactivatedTooltip;

    return (
      <div className="ProUserInfo flex column">
        <div className="pro-greeting">
          {getMessage("pro_user_welcome_back", {
            username: <em>{user?.username}</em>,
          })}
        </div>
        <div className="flex align-center">
          <div>
            {getMessage("pro_user_status", {
              status: (
                <b className={cssNames("pro-status", { active: isProActive, expired: isProExpired })}>
                  {getMessage(`pro_user_status_${subscription.status}`)}
                </b>
              )
            })}
          </div>
        </div>
        <div className="subscription-details">{subscriptionInfoTooltip}</div>
        {accountLink}
        {offer}
      </div>
    )
  }

  return <div className="ProUserInfo flex column">{accountLink}{offer}</div>;
}
