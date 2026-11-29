//-- Injectable content-script (refreshed on every page reload without extension-reload)

import "../setup";
import "./content-script.scss"
import React from "react";
import { createRoot, Root } from "react-dom/client";
import { action, computed, makeObservable, observable, reaction, toJS } from "mobx";
import { observer } from "mobx-react";
import debounce from 'lodash/debounce';
import isEmpty from 'lodash/isEmpty';
import isEqual from 'lodash/isEqual';
import orderBy from 'lodash/orderBy';
import { contentScriptInjectable } from "../config";
import { preloadAppData } from "../preloadAppData";
import { autoBind, disposer, getHotkey, strLengthCodePoints } from "../utils";
import { getManifest, getURL, isExtensionContextAlive, MessageType, onMessage, ProxyResponseType, TranslateFullPagePayload, TranslatePayload } from "../extension";
import { proxyRequest } from "../background/httpProxy.bgc";
import { sendMetric } from "../background/metrics.bgc";
import { fullPageTranslateHotkey, popupHotkey, popupSkipInjectionUrls, settingsStore } from "../components/settings/settings.storage";
import { getNextTranslator, getTranslator, getXTranslatePro, ITranslationError, ITranslationResult, ProviderCodeName } from "../providers";
import { XTranslateIcon } from "./xtranslate-icon";
import { XTranslateTooltip } from "./xtranslate-tooltip";
import { pageTranslationStorage, PageTranslator, setPageTranslationProvider } from "./page-translator";
import { PageTranslationBar, pageBarTag } from "./page-translation-bar";
import { Tooltip } from "@/components/tooltip";
import { Popup } from "../components/popup";
import { Icon } from "@/components/icon";
import { getMessage } from "@/i18n";
import { userSubscriptionRefreshAction } from "@/background/user.bgc";
import { userStore } from "@/pro";

type DOMRectNormalized = Omit<Writeable<DOMRect>, "toJSON" | "x" | "y">;

@observer
export class ContentScript extends React.Component {
  static window: Window;
  static rootElem: HTMLElement;
  static rootNodes: Root[] = [];
  static cssStylesUrl: string;

  static async init(window: Window = globalThis.window.self) {
    // wait for dependent data before first render
    await preloadAppData(
      this.preloadCss(),
      popupSkipInjectionUrls.load(),
      this.preloadPageTranslation(window),
    );

    // skip content-script injection for specific urls to avoid bugs, e.g. for cloudflare captcha iframe checks
    const skipInjection = popupSkipInjectionUrls.get().some(url => window.document.URL.startsWith(url));
    if (skipInjection) return;

    const appElem = window.document.createElement("div");
    appElem.classList.add("XTranslate");
    appElem.style.all = "unset"; // reset possible css-collisions with global page styles

    const shadowRoot = appElem.attachShadow({ mode: "closed" });
    const rootNode = createRoot(shadowRoot);
    const appRootNode = createRoot(appElem);
    window.document.body.appendChild(appElem);
    Tooltip.defaultProps.parentElement = shadowRoot;

    this.window = window;
    this.rootElem = appElem;
    this.rootNodes.push(rootNode, appRootNode);

    appRootNode.render(<link rel="stylesheet" href={this.cssStylesUrl}/>);
    rootNode.render(<ContentScript/>);
  }

  static async preloadPageTranslation(win: Window) {
    await pageTranslationStorage.load();
    const settings = pageTranslationStorage.get();
    const resumePro = win === win.top && settings.provider === ProviderCodeName.XTRANSLATE_PRO
      && settings.alwaysTranslatePages.includes(win.location.origin);
    const subscribed = await userSubscriptionRefreshAction({ force: resumePro });
    if (resumePro && !subscribed && pageTranslationStorage.get().provider === ProviderCodeName.XTRANSLATE_PRO) {
      setPageTranslationProvider(ProviderCodeName.GOOGLE);
    }
  }

  static async preloadCss() {
    const cssStyles = await proxyRequest<string>({
      url: getURL(`${contentScriptInjectable}.css`),
      responseType: ProxyResponseType.TEXT,
    });
    this.cssStylesUrl = URL.createObjectURL(
      new Blob([cssStyles], { type: "text/css" }),
    );
  }

  static get isTopFrame() {
    return this.window === window.top;
  }

  constructor(props: object) {
    super(props);
    makeObservable(this);
    autoBind(this);
  }

  private unmount = disposer();
  public appName = getManifest().name;
  private selection = ContentScript.window.getSelection();
  private popup: Popup;
  private isDblClicked = false;
  private isHotkeyActivated = false;
  private mousePos = { x: 0, y: 0 };
  private mouseTarget: HTMLElement = document.body;
  private pageTranslator = new PageTranslator();
  private pageActionRevision = 0;
  private tooltipRef = React.createRef<HTMLElement>();

  @observable.ref lastParams: TranslatePayload; // last used translation payload
  @observable.ref translation: ITranslationResult;
  @observable.ref error: Partial<ITranslationError>;
  @observable.ref selectionRects: DOMRectNormalized[] = [];
  @observable summarized = "";
  @observable showSummaryExample = false;
  @observable isSummarizing = false;
  private revision = 0;
  @observable popupPosition: React.CSSProperties = {};
  @observable selectedText = "";
  @observable isSelectingText = false;
  @observable isRtlSelection = false;
  @observable isIconVisible = false;
  @observable isLoading = false;
  @observable changingPair = false;
  @observable isFreeTrialUsed = false;

  componentDidMount() {
    this.bindEvents();
    if (ContentScript.isTopFrame) {
      this.unmount.push(
        reaction(() => this.pageTranslator.isEnabled, this.syncPageTranslation, { fireImmediately: true }),
        () => this.pageTranslator.stopAutoTranslation(),
      );
    }
  }

  private bindEvents() {
    const window = ContentScript.window;
    const document = window.document;
    const abortCtrl = new AbortController();
    const signal = abortCtrl.signal;

    // Bind DOM events
    document.addEventListener("selectionchange", this.onSelectionChange, { signal });
    document.addEventListener("mousemove", this.onMouseMove, { signal, capture: true });
    document.addEventListener("mousedown", this.onMouseDown, { signal, capture: true });
    document.addEventListener("dblclick", this.onDoubleClick, { signal, capture: true });
    document.addEventListener("keydown", evt => {
      if (ContentScript.isOutsideRenderRoot(evt.target as HTMLElement)) this.onKeyDown(evt);
    }, { signal, capture: true });
    window.addEventListener("scroll", this.updatePopupPositionLazy, { signal });
    window.addEventListener("resize", this.updatePopupPositionLazy, { signal });

    this.unmount.push(
      function unmountDOM() {
        const { rootNodes, rootElem } = ContentScript;
        rootNodes.forEach(node => node.unmount());
        rootElem.parentElement.removeChild(rootElem);
      },
      function unbindDOMEvents() {
        abortCtrl.abort();
      },
      ContentScript.isTopFrame && onMessage(MessageType.TRANSLATE_FULL_PAGE, this.handlePageAutoTranslation),
      onMessage(MessageType.GET_SELECTED_TEXT, this.getSelectedTextAction),
    );
  }

  private checkContextInvalidationError() {
    if (!isExtensionContextAlive()) {
      this.unmount(); // remove previous content-script rendered artifacts in case of "context invalidated" error
    }
  }

  @computed get isPopupHidden() {
    return !(this.translation || this.error || this.summarized || this.changingPair);
  }

  @computed get iconPosition(): React.CSSProperties {
    const { iconPosition } = settingsStore.data;
    const { selectionRects, isRtlSelection } = this;
    const commonStyles = { position: "absolute", width: 25, height: 25 } as React.CSSProperties;

    if (!selectionRects.length) {
      return {};
    }

    // fixed position
    if (!isEmpty(iconPosition)) {
      const top = iconPosition.top ? orderBy(selectionRects, "top", "asc")[0].top : undefined;
      const left = iconPosition.left ? orderBy(selectionRects, "left", "asc")[0].left : undefined;
      const right = iconPosition.right ? orderBy(selectionRects, "right", "desc")[0].right : undefined;
      const bottom = iconPosition.bottom ? orderBy(selectionRects, "bottom", "desc")[0].bottom : undefined;

      return {
        ...commonStyles,
        left: left ?? right,
        top: top ?? bottom,
        transform: `translate(${left ? -100 : 0}%, ${top ? -100 : 0}%)`,
      }
    }

    const firstRect = selectionRects[0];
    const lastRect = selectionRects.slice(-1)[0];

    // auto-position
    return {
      ...commonStyles,
      left: isRtlSelection ? firstRect.left : lastRect.right,
      top: isRtlSelection ? firstRect.top : lastRect.bottom,
      transform: isRtlSelection ? "translate(-100%, -100%)" : undefined,
    }
  }

  private translationConfirmationCheck({ text }: TranslatePayload): boolean {
    const { safeTranslationLimit } = settingsStore.data;

    if (safeTranslationLimit && strLengthCodePoints(text) > safeTranslationLimit) {
      const dialogInfo = getMessage("popup_safe_translation_chars_confirmation_dialog_info", {
        selectedCountChars: strLengthCodePoints(text).toString(),
        settingsLimitChars: safeTranslationLimit.toString(),
      });

      return window.confirm(`${this.appName}: ${dialogInfo}`); // TODO: use custom UI modal dialog
    }

    return true;
  }

  translateLazy = debounce(this.translate, 250);

  private getPayloadParams(params: Partial<TranslatePayload> = {}) {
    return {
      provider: params.provider ?? settingsStore.data.vendor,
      from: params.from ?? settingsStore.data.langFrom,
      to: params.to ?? settingsStore.data.langTo,
      text: params.text ?? this.selectedText.trim(),
      mode: params.mode ?? "lookup",
    };
  }

  @action
  async translate({ internal, ...payloadParams }: Partial<TranslatePayload> = {}, { changingPair = false, freeTrial = false } = {}) {
    const payload = this.getPayloadParams(payloadParams);

    this.checkContextInvalidationError();
    this.hideIcon();

    if (!this.translationConfirmationCheck(payload)) return;
    this.lastParams = payload;
    this.resetState();
    this.changingPair = changingPair;
    this.isFreeTrialUsed = freeTrial;
    const revision = this.revision;
    this.isLoading = true;

    try {
      const translationResult = freeTrial ? await getXTranslatePro().translateTrial(payload) : await getTranslator(payload.provider).translate(payload);

      if (revision !== this.revision || !isEqual(payload, this.lastParams)) {
        return;
      }

      this.translation = translationResult;

      if (!internal) {
        void sendMetric("translate_used", {
          source: "popup",
          provider: payload.provider,
          lang_from: payload.from,
          lang_to: payload.to,
        });
      }
    } catch (err) {
      if (revision !== this.revision) return;
      this.error = err;

      if (!internal) {
        void sendMetric("translate_error", {
          error: String(this.error?.message ?? this.error),
          source: "popup",
          provider: payload.provider,
          lang_from: payload.from,
          lang_to: payload.to,
        })
      }
    } finally {
      if (revision === this.revision) {
        this.isLoading = false;
        this.changingPair = false;
        this.refinePosition();
      }
    }
  }

  async translateWith(provider: ProviderCodeName) {
    if (!this.lastParams) return;

    await this.translate({ ...this.lastParams, provider });

    void sendMetric("translate_action", {
      trigger: "provider_change"
    });
  }

  async translateNext({ reverse = false } = {}) {
    if (!this.lastParams) return;

    const { provider, from, to } = this.lastParams;
    const nextTranslator = getNextTranslator(provider, from, to, reverse);
    await this.translateWith(nextTranslator.name);
  }

  private getSelectedTextAction() {
    const selectedText = this.selectedText || this.selection?.toString().trim();
    return selectedText || "";
  }

  private async handlePageAutoTranslation({ action, provider }: TranslateFullPagePayload = {}) {
    if (!ContentScript.isTopFrame || !action) return;
    const revision = ++this.pageActionRevision;
    if (action === "stop" || (action === "toggle" && this.pageTranslator.isEnabled)) {
      this.pageTranslator.setAutoTranslatingPages({ disabled: [document.URL] });
      return;
    }

    if ((provider ?? this.pageTranslator.settings.provider) === ProviderCodeName.XTRANSLATE_PRO) {
      const subscribed = await userSubscriptionRefreshAction({ force: true });
      if (revision !== this.pageActionRevision) return;
      if (!subscribed) {
        if (!provider) setPageTranslationProvider(ProviderCodeName.GOOGLE);
        userStore.showSubscribeDialog();
        return;
      }
    }

    if (provider) setPageTranslationProvider(provider);
    this.pageTranslator.setAutoTranslatingPages({ enabled: [document.URL] });
  }

  private syncPageTranslation(enabled: boolean, previouslyEnabled?: boolean) {
    if (!enabled) {
      if (previouslyEnabled === undefined) return;
      ++this.pageActionRevision;
      this.pageTranslator.stopAutoTranslation();
      this.setTooltipHTML("");
      return;
    }
    const { provider, langTo, langFrom } = this.pageTranslator.settings;
    this.pageTranslator.startAutoTranslation();

    void sendMetric("translate_used", {
      source: "fullpage",
      provider: provider,
      lang_from: langFrom,
      lang_to: langTo,
    });
  }

  @action
  hidePopup() {
    if (this.isPopupHidden) {
      return;
    }
    if (this.translation) {
      getTranslator(this.translation.vendor).stopSpeaking();
    }

    this.resetState();
    this.popupPosition = {};
    this.selectionRects = [];
    this.isDblClicked = false;
    this.isHotkeyActivated = false;
    this.selection.removeAllRanges();
  }

  @action
  resetState() {
    this.revision++;
    this.showSummaryExample = false;
    this.isSummarizing = false;
    this.translation = null;
    this.error = null;
    this.isLoading = false;
    this.changingPair = false;
    this.summarized = "";
    this.isFreeTrialUsed = false;
  }

  static isEditableElement(elem: Element) {
    return elem instanceof HTMLInputElement
      || elem instanceof HTMLTextAreaElement
      || (elem as HTMLElement).isContentEditable;
  }

  static isOutsideRenderRoot(elem: HTMLElement): boolean {
    return elem?.localName !== pageBarTag && !ContentScript.rootElem.contains(elem);
  }

  normalizeRect(rect: DOMRect, { withScroll = false } = {}): DOMRectNormalized {
    let { left, top, width, height } = rect;
    if (withScroll) {
      left += ContentScript.window.scrollX;
      top += ContentScript.window.scrollY;
    }
    return {
      left, top, width, height,
      right: left + width,
      bottom: top + height,
    };
  }

  saveSelectionRects() {
    let { selection, mouseTarget } = this;
    const rootParent = mouseTarget?.getRootNode();
    const isShadowDOMInternals = rootParent instanceof ShadowRoot;

    if (isShadowDOMInternals) {
      // @ts-ignore "get text selection from shadow-root node"
      selection = rootParent.getSelection();
    }

    if (selection.rangeCount > 0) {
      let { anchorOffset, anchorNode, focusNode, focusOffset } = selection;
      const range = selection.getRangeAt(0);
      if (anchorNode !== focusNode) {
        const commonAncestorText = range.commonAncestorContainer.textContent;
        anchorOffset = commonAncestorText.indexOf(anchorNode.textContent);
        focusOffset = commonAncestorText.indexOf(focusNode.textContent);
      }
      const rects = Array.from(range.getClientRects());
      if (!rects.length) {
        if (ContentScript.isEditableElement(document.activeElement)) {
          rects.push(document.activeElement.getBoundingClientRect());
        } else if (focusNode === anchorNode && focusNode instanceof HTMLElement) {
          rects.push(focusNode.getBoundingClientRect());
        } else {
          rects.push(range.getBoundingClientRect());
        }
      }
      this.selectionRects = rects.map(rect => this.normalizeRect(rect));
      this.isRtlSelection = anchorOffset > focusOffset;
    } else if (this.selectionRects) {
      this.selectionRects = null;
      this.isRtlSelection = false;
    }
  }

  @action
  refinePosition() {
    const hasAutoPosition = settingsStore.data.popupPosition === "";
    if (!hasAutoPosition || !this.selectionRects?.length) {
      return; // skip: no position refining is needed
    }

    const { window } = ContentScript;
    const { selectionRects } = this;
    const { top: selectionTop } = selectionRects[0];
    const { bottom: selectionBottom } = selectionRects.slice(-1)[0];
    const selectionLeft = Math.min(...selectionRects.map(({ left }) => left));
    const selectionRight = Math.max(...selectionRects.map(({ right }) => right));
    const viewPortWidth = window.innerWidth;
    const viewPortHeight = window.innerHeight;

    // set initial popup position under selected text
    this.popupPosition = {
      left: selectionLeft,
      top: selectionBottom,
    }

    // make correction if popup is out of viewport bonds
    window.requestAnimationFrame(action(() => {
      if (!this.popup) return;
      const popupPos = this.popup.elem.getBoundingClientRect();
      const isOutByX = popupPos.right > viewPortWidth;
      const isOutByY = popupPos.bottom > viewPortHeight;

      if (isOutByX) {
        delete this.popupPosition.left;
        const right = viewPortWidth - selectionRight
        this.popupPosition.right = (right + popupPos.width) < viewPortWidth ? right : 0;
      }
      if (isOutByY) {
        delete this.popupPosition.top;
        const bottom = viewPortHeight - selectionTop;
        this.popupPosition.bottom = (bottom + popupPos.height) < viewPortHeight ? bottom : 0;
      }
    }));
  }

  private setTooltipHTML(...htmlChunks: React.ReactNode[]): void {
    if (!this.tooltipRef.current) return; // might not exist after context-invalidated
    this.tooltipRef.current.innerHTML = htmlChunks.filter(Boolean).join("<hr/>");
  }

  refreshTranslationTooltip() {
    const tooltipElem = this.tooltipRef.current;
    const { showTranslationOnHover, showOriginalOnHover } = this.pageTranslator.settings;
    const showTooltip = Boolean(showTranslationOnHover || showOriginalOnHover) && this.pageTranslator.isEnabled;
    if (!showTooltip) {
      return;
    }

    const targetElem = this.mouseTarget.closest("[data-xtranslate-tooltip]");
    if (targetElem) {
      const { left, top, height } = targetElem.getBoundingClientRect();
      const tooltipTranslation = targetElem.getAttribute("data-xtranslate-translation");
      const tooltipOriginalText = targetElem.getAttribute("data-xtranslate-original");

      tooltipElem.style.left = `${left}px`;
      tooltipElem.style.top = `${top + height}px`;
      this.setTooltipHTML(tooltipOriginalText, tooltipTranslation);
    } else if (!tooltipElem.matches(":empty")) {
      this.setTooltipHTML("");
    }
  }

  isClickedOnSelection() {
    if (!this.selectedText || !this.selectionRects?.length) return;
    const { x, y } = this.mousePos;

    return this.selectionRects.some(({ left, top, right, bottom }) => {
      return left <= x && x <= right && top <= y && y <= bottom;
    });
  }

  onSelectionEnd = debounce(() => this.isSelectingText = false, 100);

  onSelectionChange = action(() => {
    this.selectedText = this.selection.toString().trim();

    const isEditableElem = ContentScript.isEditableElement(document.activeElement);
    const emptyText = !this.selectedText;

    if (isEditableElem || emptyText) {
      this.isSelectingText = false;
      return;
    }

    this.isSelectingText = true;
    this.onSelectionEnd.cancel();
    this.handleTextSelection();
  });

  handleTextSelection = debounce(action(() => {
    const { showPopupAfterSelection, showIconNearSelection } = settingsStore.data;

    if (showPopupAfterSelection) {
      this.saveSelectionRects();
      this.translateLazy();
      void sendMetric("translate_action", { trigger: "selection_change" });
    } else if (this.isPopupHidden && !this.isHotkeyActivated) {
      this.saveSelectionRects();
      if (this.isDblClicked) {
        void this.translate();
        void sendMetric("translate_action", { trigger: "double_click" });
      } else if (showIconNearSelection) {
        this.showIcon();
      }
    }

    this.onSelectionEnd();
  }), 250);

  private getMouseTargetTopElem(evt: MouseEvent): HTMLElement {
    return evt.composedPath()[0] as HTMLElement;
  }

  onMouseMove(evt: MouseEvent) {
    const { clientX, clientY } = evt;

    this.mousePos.x = clientX;
    this.mousePos.y = clientY;
    this.mouseTarget = this.getMouseTargetTopElem(evt);
    this.refreshTranslationTooltip();
  }

  onMouseDown(evt: MouseEvent) {
    const clickedElem = evt.target as HTMLElement;
    const rightBtnClick = evt.button === 2;
    if (rightBtnClick || !ContentScript.isOutsideRenderRoot(clickedElem)) return;

    this.hideIcon();
    this.hidePopup();

    if (settingsStore.data.showPopupOnClickBySelection && this.isClickedOnSelection()) {
      evt.preventDefault();
      void this.translate();
      void sendMetric("translate_action", { trigger: "selection_click" });
    }
  }

  onDoubleClick() {
    if (settingsStore.data.showPopupOnDoubleClick) {
      this.isDblClicked = true;
    }
  }

  @action
  onKeyDown = (evt: KeyboardEvent) => {
    const pressedHotkey = getHotkey(evt);

    if (!this.isPopupHidden) {
      switch (evt.code) {
      case "Escape":
        this.hidePopup();
        evt.stopPropagation();
        break;
      case "ArrowLeft":
        void this.translateNext({ reverse: true });
        evt.stopImmediatePropagation();
        evt.preventDefault();
        break;
      case "ArrowRight":
        void this.translateNext({ reverse: false });
        evt.stopImmediatePropagation();
        evt.preventDefault();
        break;
      }
    }

    // get translation in <Popup/> by global hotkey (will be auto-taken from DOM's underlying element(s))
    if (settingsStore.data.showPopupOnHotkey) {
      const userHotkey = toJS(popupHotkey.get().hotkey);

      if (isEqual(userHotkey, pressedHotkey) && this.isPopupHidden) {
        evt.preventDefault();
        this.isHotkeyActivated = true;
        void sendMetric("translate_action", { trigger: "hotkey" });
        this.translateFromTopElement();
      }
    }

    // full-page translation toggle by hotkey
    const { enabled } = fullPageTranslateHotkey.get();
    if (enabled) {
      const userHotkey = toJS(fullPageTranslateHotkey.get().hotkey);
      if (isEqual(userHotkey, pressedHotkey)) {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        void this.handlePageAutoTranslation({ action: "toggle" });
      }
    }
  }

  private translateFromTopElement() {
    let { selectedText: text, mouseTarget } = this;

    const notRoot = mouseTarget !== document.documentElement && mouseTarget !== document.body;
    const autoSelectText = !text && notRoot && ContentScript.isOutsideRenderRoot(mouseTarget);

    if (autoSelectText) {
      if (["input", "textarea", "img"].includes(mouseTarget.nodeName.toLowerCase())) {
        if (mouseTarget instanceof HTMLInputElement || mouseTarget instanceof HTMLTextAreaElement) {
          text = mouseTarget.value || mouseTarget.placeholder;
        }
        if (mouseTarget instanceof HTMLImageElement) {
          text = mouseTarget.title || mouseTarget.alt;
        }
        if (text) {
          this.selectionRects = [this.normalizeRect(mouseTarget.getBoundingClientRect())];
        }
      } else {
        mouseTarget.style.userSelect = "auto"; // make sure selection is not blocked from css
        this.selection.selectAllChildren(mouseTarget);
        this.saveSelectionRects();
        text = this.selection.toString().trim();
        mouseTarget.style.userSelect = null;
      }
    }

    if (text) {
      this.translateLazy({ text });
    }
  }

  updatePopupPositionLazy = debounce(action(() => {
    if (!this.isPopupHidden) this.saveSelectionRects();
    this.refinePosition();
  }), 250);

  onIconClick(evt: React.MouseEvent) {
    evt.stopPropagation();
    void this.translate();
    void sendMetric("translate_action", { trigger: "icon" });
  }

  showIcon() {
    this.checkContextInvalidationError();
    this.isIconVisible = true;
  }

  hideIcon() {
    this.isIconVisible = false;
  }

  renderIcon() {
    const { appName, onIconClick, isIconVisible, isLoading, iconPosition } = this;
    const { langFrom, langTo, vendor } = settingsStore.data;
    const translator = getTranslator(vendor);
    const translateIconTitle = `${appName}: ${translator.getLangPairTitle(langFrom, langTo)}`;

    return (
      <div style={iconPosition} inert={this.isSelectingText}>
        {isLoading && !this.changingPair && <Icon svg="spinner"/>}
        {!isLoading && isIconVisible && <XTranslateIcon onMouseDown={onIconClick} title={translateIconTitle}/>}
      </div>
    )
  }

  @action
  async summarize(evt: React.MouseEvent) {
    evt.stopPropagation();

    if (!userStore.isProActive) {
      this.showSummaryExample = !this.showSummaryExample;
      return;
    }
    if (this.isSummarizing || !this.lastParams) return;
    const { text, to: targetLang } = this.lastParams;
    const revision = this.revision;
    this.isSummarizing = true;
    this.error = null;
    try {
      const result = await getXTranslatePro().summarize({ text, targetLang });
      if (revision === this.revision) this.summarized = result;
    } catch (err) {
      if (revision === this.revision) this.error = err;
    } finally {
      if (revision === this.revision) this.isSummarizing = false;
    }
  }

  render() {
    const { translation, error, popupPosition, summarized, summarize } = this;

    return (
      <>
        <link rel="stylesheet" href={ContentScript.cssStylesUrl}/>
        {ContentScript.isTopFrame && this.pageTranslator.isEnabled && this.pageTranslator.settings.showTranslationBar !== false &&
          <PageTranslationBar cssUrl={ContentScript.cssStylesUrl}
            onProviderChange={provider => void this.handlePageAutoTranslation({ action: "start", provider })}
            onStop={() => void this.handlePageAutoTranslation({ action: "stop" })}/>}
        {this.renderIcon()}
        <XTranslateTooltip ref={this.tooltipRef}/>
        <Popup
          style={popupPosition}
          translation={translation}
          error={error}
          lastParams={this.lastParams}
          onProviderChange={this.translateWith}
          onKeyDown={e => this.onKeyDown(e.nativeEvent)}
          changingPair={this.changingPair}
          onPairChange={(from, to) => void this.translate({ ...this.lastParams, from, to }, { changingPair: true, freeTrial: this.isFreeTrialUsed })}
          summarize={summarize}
          summarized={summarized}
          showSummaryExample={this.showSummaryExample}
          isSummarizing={this.isSummarizing}
          onContentResize={this.refinePosition}
          aiDemoTranslation={this.isFreeTrialUsed}
          aiDemoTranslationRequest={() => void this.translate({ ...this.lastParams, provider: ProviderCodeName.XTRANSLATE_PRO }, { freeTrial: true })}
          ref={(ref: Popup) => {
            this.popup = ref
          }}
        />
      </>
    )
  }
}

// render app
await ContentScript.init();
