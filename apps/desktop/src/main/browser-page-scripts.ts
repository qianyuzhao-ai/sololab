/**
 * 内置浏览器 MCP 与页面交互的纯脚本与解析工具。
 *
 * 这里不直接依赖 Electron，专门负责：
 * - 生成在网页主世界里跑的 DOM 快照、元素定位、输入、滚动和表达式求值脚本；
 * - 解析快捷键组合（如 Meta+k、Enter）给 sendInputEvent 使用；
 * - 把页面快照与控制台日志格式化成适合 Agent 阅读的短文本。
 */

export type BrowserTabInfo = {
  id: string;
  url: string;
  title: string;
  loading: boolean;
  visible: boolean;
  active: boolean;
  errorCount: number;
};

export type BrowserConsoleLevel = "info" | "warning" | "error" | "debug";

export type BrowserConsoleMessage = {
  level: BrowserConsoleLevel;
  message: string;
  source?: string;
  line?: number;
  pageUrl: string;
  at: number;
};

export type BrowserNetworkEntry = {
  method: string;
  url: string;
  resourceType: string;
  status?: number;
  errorText?: string;
  failed: boolean;
  durationMs: number;
  pageUrl: string;
  at: number;
};

export type BrowserNavigateAction = "goto" | "back" | "forward" | "reload";

export type BrowserWaitUntil = "load" | "domcontentloaded" | "none";

export type BrowserSnapshotElement = {
  ref: string;
  tag: string;
  role?: string;
  type?: string;
  label: string;
  value?: string;
  href?: string;
  disabled?: boolean;
  checked?: boolean;
  inViewport: boolean;
};

export type BrowserSnapshotResult = {
  tabId: string;
  url: string;
  title: string;
  viewport: {
    width: number;
    height: number;
    scrollX: number;
    scrollY: number;
    scrollHeight: number;
  };
  elements: BrowserSnapshotElement[];
  truncatedElements: number;
  text: string;
  truncatedText: boolean;
};

export type BrowserScreenshotResult = {
  tabId: string;
  url: string;
  title: string;
  mimeType: "image/png" | "image/jpeg";
  dataBase64: string;
  width: number;
  height: number;
};

export type BrowserClickResult = {
  tabId: string;
  url: string;
  title: string;
  clicked: {
    x: number;
    y: number;
    tag?: string;
    text?: string;
  };
};

export type BrowserHoverResult = {
  tabId: string;
  url: string;
  title: string;
  hovered: {
    x: number;
    y: number;
    tag?: string;
    text?: string;
  };
};

export type BrowserResizePreset =
  | "responsive"
  | "mobile-sm"
  | "mobile"
  | "tablet"
  | "desktop"
  | "wide";

export type BrowserResizeResult = {
  tabId: string;
  url: string;
  mode: "responsive" | "emulated";
  width: number;
  height: number;
  scale: number;
  mobile: boolean;
  colorScheme: "auto" | "light" | "dark";
  reducedMotion: "auto" | "reduce" | "no-preference";
};

export type BrowserTypeResult = {
  tabId: string;
  url: string;
  title: string;
  target: string;
  length: number;
  submitted: boolean;
};

export type BrowserScrollResult = {
  tabId: string;
  url: string;
  x: number;
  y: number;
  scrollWidth: number;
  scrollHeight: number;
  clientWidth: number;
  clientHeight: number;
};

export type BrowserWaitResult = {
  tabId: string;
  url: string;
  title: string;
  satisfied: boolean;
  elapsedMs: number;
};

export type BrowserEvaluateResult = {
  tabId: string;
  url: string;
  result: string;
  truncated: boolean;
};

export type BrowserInputModifier = "shift" | "control" | "alt" | "meta";

export type ParsedKeyCombo = {
  keyCode: string;
  modifiers: BrowserInputModifier[];
  char?: string;
};

/** 暴露给 BrowserMcp 的操作接口，方便主进程对接真实浏览器或单测打桩。 */
export interface BrowserMcpController {
  listTabs(): Promise<BrowserTabInfo[]> | BrowserTabInfo[];
  openTab(input: {
    url: string;
    waitUntil?: BrowserWaitUntil;
    timeoutMs?: number;
  }): Promise<BrowserTabInfo>;
  selectTab(tabId: string): Promise<BrowserTabInfo>;
  closeTab(tabId?: string): Promise<{ closedTabId: string }>;
  navigateTab(input: {
    tabId?: string;
    url?: string;
    action?: BrowserNavigateAction;
    waitUntil?: BrowserWaitUntil;
    timeoutMs?: number;
  }): Promise<BrowserTabInfo>;
  snapshot(input?: {
    tabId?: string;
    selector?: string;
    maxElements?: number;
    maxTextLength?: number;
  }): Promise<BrowserSnapshotResult>;
  screenshot(input?: {
    tabId?: string;
    format?: "png" | "jpeg";
    quality?: number;
    maxWidth?: number;
  }): Promise<BrowserScreenshotResult>;
  click(input: {
    tabId?: string;
    ref?: string;
    selector?: string;
    x?: number;
    y?: number;
    button?: "left" | "middle" | "right";
    doubleClick?: boolean;
  }): Promise<BrowserClickResult>;
  hover(input: {
    tabId?: string;
    ref?: string;
    selector?: string;
    x?: number;
    y?: number;
  }): Promise<BrowserHoverResult>;
  resizeViewport(input: {
    tabId?: string;
    preset?: BrowserResizePreset;
    width?: number;
    height?: number;
    mobile?: boolean;
    colorScheme?: "auto" | "light" | "dark";
    reducedMotion?: "auto" | "reduce" | "no-preference";
  }): Promise<BrowserResizeResult>;
  typeText(input: {
    tabId?: string;
    ref?: string;
    selector?: string;
    text: string;
    clear?: boolean;
    submit?: boolean;
  }): Promise<BrowserTypeResult>;
  pressKey(input: { tabId?: string; key: string }): Promise<{ tabId: string; key: string }>;
  scroll(input?: {
    tabId?: string;
    ref?: string;
    selector?: string;
    direction?: "up" | "down" | "top" | "bottom";
    deltaX?: number;
    deltaY?: number;
  }): Promise<BrowserScrollResult>;
  waitFor(input: {
    tabId?: string;
    selector?: string;
    text?: string;
    ms?: number;
    timeoutMs?: number;
  }): Promise<BrowserWaitResult>;
  readConsole(input?: {
    tabId?: string;
    level?: "all" | BrowserConsoleLevel;
    limit?: number;
    clear?: boolean;
  }): Promise<{
    tabId: string;
    url: string;
    entries: BrowserConsoleMessage[];
    totalCount: number;
  }>;
  readNetwork(input?: {
    tabId?: string;
    onlyErrors?: boolean;
    resourceType?: string;
    limit?: number;
    clear?: boolean;
  }): Promise<{
    tabId: string;
    url: string;
    entries: BrowserNetworkEntry[];
    totalCount: number;
  }>;
  evaluate(input: {
    tabId?: string;
    expression: string;
    timeoutMs?: number;
  }): Promise<BrowserEvaluateResult>;
}

const MODIFIER_ALIASES: Record<string, BrowserInputModifier> = {
  cmd: "meta",
  command: "meta",
  meta: "meta",
  super: "meta",
  ctrl: "control",
  control: "control",
  alt: "alt",
  option: "alt",
  shift: "shift",
};

const SPECIAL_KEY_MAP: Record<string, { keyCode: string; char?: string }> = {
  enter: { keyCode: "Return", char: "\r" },
  return: { keyCode: "Return", char: "\r" },
  esc: { keyCode: "Escape" },
  escape: { keyCode: "Escape" },
  tab: { keyCode: "Tab" },
  backspace: { keyCode: "Backspace" },
  delete: { keyCode: "Delete" },
  del: { keyCode: "Delete" },
  space: { keyCode: "Space", char: " " },
  arrowup: { keyCode: "Up" },
  up: { keyCode: "Up" },
  arrowdown: { keyCode: "Down" },
  down: { keyCode: "Down" },
  arrowleft: { keyCode: "Left" },
  left: { keyCode: "Left" },
  arrowright: { keyCode: "Right" },
  right: { keyCode: "Right" },
  home: { keyCode: "Home" },
  end: { keyCode: "End" },
  pageup: { keyCode: "PageUp" },
  pagedown: { keyCode: "PageDown" },
  plus: { keyCode: "+", char: "+" },
};

/**
 * 把 "Enter"、"Meta+k"、"Cmd+Shift+P" 这样的按键名解析成 Electron sendInputEvent 需要的参数。
 */
export function parseKeyCombo(input: string): ParsedKeyCombo {
  if (input === " ") {
    return { keyCode: "Space", modifiers: [], char: " " };
  }
  const trimmed = input.trim();
  if (!trimmed) throw new Error("按键名不能为空");

  let rawTokens: string[];
  if (trimmed === "+") {
    rawTokens = ["+"];
  } else if (trimmed.endsWith("++")) {
    rawTokens = [...trimmed.slice(0, -2).split("+"), "+"];
  } else {
    rawTokens = trimmed.split("+");
  }

  const modifiers: BrowserInputModifier[] = [];
  let mainToken = "";

  for (let i = 0; i < rawTokens.length; i++) {
    const token = rawTokens[i]?.trim() ?? "";
    if (!token) throw new Error(`按键组合格式无效：${input}`);
    const lower = token.toLowerCase();
    const modifier = MODIFIER_ALIASES[lower];
    if (modifier && i < rawTokens.length - 1) {
      if (!modifiers.includes(modifier)) modifiers.push(modifier);
      continue;
    }
    if (modifier && i === rawTokens.length - 1) {
      throw new Error(`按键组合缺少主按键：${input}`);
    }
    if (mainToken) {
      throw new Error(`一次只能按一个主按键：${input}`);
    }
    mainToken = token;
  }

  if (!mainToken) throw new Error(`按键组合缺少主按键：${input}`);

  const lowerMain = mainToken.toLowerCase();
  const hasNonShiftModifier = modifiers.some((item) => item !== "shift");

  const special = SPECIAL_KEY_MAP[lowerMain];
  if (special) {
    return {
      keyCode: special.keyCode,
      modifiers,
      ...(!hasNonShiftModifier && special.char ? { char: special.char } : {}),
    };
  }

  if (/^f([1-9]|1[0-2])$/i.test(mainToken)) {
    return { keyCode: mainToken.toUpperCase(), modifiers };
  }

  if (mainToken.length === 1) {
    return {
      keyCode: mainToken,
      modifiers,
      ...(!hasNonShiftModifier ? { char: mainToken } : {}),
    };
  }

  throw new Error(`不支持的按键名：${input}`);
}

const REF_STORE_SYMBOL_EXPR = 'Symbol.for("sololab.browser.refs")';

/** 查找 ref 或 CSS 选择器元素的页面内共享逻辑片段（兼容开放 Shadow DOM 与同源 iframe）。 */
const RESOLVE_TARGET_HELPER = `
  function querySelectorDeep(root, selector, depth) {
    if (!root || (depth || 0) > 6) return null;
    var found = null;
    if (root.querySelector) {
      found = root.querySelector(selector);
      if (found) return found;
    }
    var all = root.querySelectorAll ? root.querySelectorAll("*") : [];
    for (var i = 0; i < all.length; i++) {
      var node = all[i];
      if (node.shadowRoot) {
        found = querySelectorDeep(node.shadowRoot, selector, (depth || 0) + 1);
        if (found) return found;
      }
      if (node.tagName === "IFRAME") {
        try {
          if (node.contentDocument) {
            found = querySelectorDeep(node.contentDocument, selector, (depth || 0) + 1);
            if (found) return found;
          }
        } catch (_e) {}
      }
    }
    return null;
  }
  function resolveTarget(ref, selector) {
    var store = globalThis[${REF_STORE_SYMBOL_EXPR}];
    if (ref) {
      var byRef = store && store[ref];
      if (!byRef || !byRef.isConnected) {
        return { error: "元素引用 " + ref + " 已失效，请先重新调用 browser_snapshot" };
      }
      return { element: byRef };
    }
    if (selector) {
      var bySelector = null;
      try {
        bySelector = querySelectorDeep(document, selector, 0);
      } catch (err) {
        return { error: "选择器语法无效：" + (err && err.message ? err.message : String(err)) };
      }
      if (!bySelector) {
        return { error: "找不到匹配选择器的元素：" + selector };
      }
      return { element: bySelector };
    }
    return { error: "需要提供 ref、selector 或坐标" };
  }
  function getElementWindow(el) {
    return (el && el.ownerDocument && el.ownerDocument.defaultView) || window;
  }
  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest && el.closest('[aria-hidden="true"], [inert]')) return false;
    var win = getElementWindow(el);
    var style = win.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function getTopViewportRect(el) {
    var rect = el.getBoundingClientRect();
    var left = rect.left;
    var top = rect.top;
    var win = getElementWindow(el);
    var guard = 0;
    while (win && win !== window && guard < 6) {
      var frameEl = null;
      try {
        frameEl = win.frameElement;
      } catch (_e) {
        break;
      }
      if (!frameEl) break;
      var fRect = frameEl.getBoundingClientRect();
      left += fRect.left + (frameEl.clientLeft || 0);
      top += fRect.top + (frameEl.clientTop || 0);
      win = getElementWindow(frameEl);
      guard += 1;
    }
    return {
      left: left,
      top: top,
      right: left + rect.width,
      bottom: top + rect.height,
      width: rect.width,
      height: rect.height
    };
  }
`;

export function buildSnapshotScript(options?: {
  selector?: string;
  maxElements?: number;
  maxTextLength?: number;
}): string {
  const selector = options?.selector?.trim() || "";
  const maxElements = Math.max(1, Math.min(300, Math.round(options?.maxElements ?? 120)));
  const maxTextLength = Math.max(200, Math.min(20_000, Math.round(options?.maxTextLength ?? 6000)));

  return `(() => {
    ${RESOLVE_TARGET_HELPER}
    var rootSelector = ${JSON.stringify(selector)};
    var maxElements = ${maxElements};
    var maxTextLength = ${maxTextLength};
    var root = document;
    if (rootSelector) {
      try {
        root = querySelectorDeep(document, rootSelector, 0);
      } catch (err) {
        return { error: "选择器语法无效：" + (err && err.message ? err.message : String(err)) };
      }
      if (!root) {
        return { error: "找不到匹配的容器元素：" + rootSelector };
      }
    }
    function isVisible(el) {
      return isElementVisible(el);
    }
    function normalizeText(value, limit) {
      var clean = String(value || "").replace(/\\s+/g, " ").trim();
      if (!limit || clean.length <= limit) return clean;
      return clean.slice(0, limit) + "…";
    }
    function labelOf(el) {
      var doc = el.ownerDocument || document;
      var tag = el.tagName ? el.tagName.toLowerCase() : "";
      var aria = el.getAttribute("aria-label");
      if (aria && aria.trim()) return normalizeText(aria, 120);
      var labelledBy = el.getAttribute("aria-labelledby");
      if (labelledBy) {
        var parts = labelledBy.split(/\\s+/).map(function(id) {
          var node = doc.getElementById(id);
          return node ? (node.innerText || node.textContent || "").trim() : "";
        }).filter(Boolean);
        if (parts.length) return normalizeText(parts.join(" "), 120);
      }
      if (el.labels && el.labels.length) {
        var labelText = Array.from(el.labels).map(function(l) {
          return (l.innerText || l.textContent || "").trim();
        }).filter(Boolean).join(" ");
        if (labelText) return normalizeText(labelText, 120);
      }
      if (tag === "input" || tag === "textarea" || tag === "select") {
        var placeholder = el.getAttribute("placeholder");
        if (placeholder && placeholder.trim()) return normalizeText(placeholder, 120);
      }
      var title = el.getAttribute("title") || el.getAttribute("alt");
      if (title && title.trim()) return normalizeText(title, 120);
      if (tag !== "select") {
        var text = el.innerText || el.textContent || "";
        if (text && text.trim()) return normalizeText(text, 120);
      }
      var name = el.getAttribute("name");
      if (name && name.trim()) return normalizeText(name, 80);
      return "";
    }

    var query = [
      "a[href]",
      "button",
      "input:not([type='hidden'])",
      "textarea",
      "select",
      "summary",
      "[role='button']",
      "[role='link']",
      "[role='tab']",
      "[role='menuitem']",
      "[role='option']",
      "[role='checkbox']",
      "[role='radio']",
      "[role='switch']",
      "[role='textbox']",
      "[role='combobox']",
      "[role='searchbox']",
      "[contenteditable='true']",
      "[contenteditable='plaintext-only']",
      "[tabindex]:not([tabindex='-1'])"
    ].join(",");

    var candidates = [];
    var extraFrameTexts = [];
    var seenCandidates = new Set();
    function collectFromScope(scope, depth) {
      if (!scope || depth > 5) return;
      if (scope.matches && scope.matches(query) && !seenCandidates.has(scope)) {
        seenCandidates.add(scope);
        candidates.push(scope);
      }
      var direct = scope.querySelectorAll ? scope.querySelectorAll(query) : [];
      for (var i = 0; i < direct.length; i++) {
        if (!seenCandidates.has(direct[i])) {
          seenCandidates.add(direct[i]);
          candidates.push(direct[i]);
        }
      }
      var nodes = scope.querySelectorAll ? scope.querySelectorAll("*") : [];
      for (var j = 0; j < nodes.length; j++) {
        var node = nodes[j];
        if (node.shadowRoot) {
          collectFromScope(node.shadowRoot, depth + 1);
        }
        if (node.tagName === "IFRAME" && isVisible(node)) {
          try {
            var subDoc = node.contentDocument;
            if (subDoc) {
              collectFromScope(subDoc, depth + 1);
              if (root === document && subDoc.body) {
                var fText = (subDoc.body.innerText || subDoc.body.textContent || "").trim();
                if (fText) extraFrameTexts.push(fText);
              }
            }
          } catch (_e) {}
        }
      }
    }
    collectFromScope(root, 0);

    var refStore = Object.create(null);
    var elements = [];
    var truncatedElements = 0;
    var vw = window.innerWidth || 0;
    var vh = window.innerHeight || 0;

    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (!isVisible(el)) continue;
      if (elements.length >= maxElements) {
        truncatedElements += 1;
        continue;
      }
      var ref = "e" + (elements.length + 1);
      refStore[ref] = el;
      var rect = getTopViewportRect(el);
      var inViewport = rect.bottom > 0 && rect.right > 0 && rect.top < vh && rect.left < vw;
      var tag = el.tagName.toLowerCase();
      var role = el.getAttribute("role") || undefined;
      var type = tag === "input" ? (el.type || "text").toLowerCase() : undefined;
      var item = {
        ref: ref,
        tag: tag,
        label: labelOf(el),
        inViewport: inViewport
      };
      if (role) item.role = role;
      if (type) item.type = type;
      if (tag === "a" && el.getAttribute("href")) {
        item.href = normalizeText(el.getAttribute("href"), 200);
      }
      if (el.disabled || el.getAttribute("aria-disabled") === "true") {
        item.disabled = true;
      }
      if (tag === "input" && (type === "checkbox" || type === "radio")) {
        item.checked = Boolean(el.checked);
      } else if (role === "checkbox" || role === "switch" || role === "radio") {
        var ariaChecked = el.getAttribute("aria-checked");
        if (ariaChecked === "true" || ariaChecked === "false") {
          item.checked = ariaChecked === "true";
        }
      }
      if (tag === "input") {
        if (type === "password") {
          if (el.value) item.value = "•••";
        } else if (type !== "checkbox" && type !== "radio" && type !== "submit" && type !== "button" && el.value) {
          item.value = normalizeText(el.value, 200);
        }
      } else if (tag === "textarea") {
        if (el.value) item.value = normalizeText(el.value, 200);
      } else if (tag === "select") {
        var opt = el.selectedOptions && el.selectedOptions[0];
        var selectedText = opt ? (opt.text || opt.value) : el.value;
        if (selectedText) item.value = normalizeText(selectedText, 120);
      } else if (el.isContentEditable) {
        var editableText = el.innerText || "";
        if (editableText.trim()) item.value = normalizeText(editableText, 200);
      }
      elements.push(item);
    }

    globalThis[${REF_STORE_SYMBOL_EXPR}] = refStore;

    var textRoot = root === document ? document.body : root;
    var rawText = textRoot ? (textRoot.innerText || textRoot.textContent || "") : "";
    if (extraFrameTexts.length) {
      rawText = [rawText].concat(extraFrameTexts).filter(Boolean).join("\\n\\n");
    }
    var cleanedText = rawText
      .replace(/\\r\\n/g, "\\n")
      .replace(/[ \\t]+\\n/g, "\\n")
      .replace(/\\n{3,}/g, "\\n\\n")
      .trim();
    var truncatedText = cleanedText.length > maxTextLength;
    var finalText = truncatedText ? cleanedText.slice(0, maxTextLength) + "…" : cleanedText;

    return {
      url: location.href,
      title: document.title || "",
      viewport: {
        width: vw,
        height: vh,
        scrollX: Math.round(window.scrollX || 0),
        scrollY: Math.round(window.scrollY || 0),
        scrollHeight: document.documentElement ? Math.round(document.documentElement.scrollHeight || 0) : 0
      },
      elements: elements,
      truncatedElements: truncatedElements,
      text: finalText,
      truncatedText: truncatedText
    };
  })()`;
}

export function buildResolveElementCenterScript(target: {
  ref?: string;
  selector?: string;
}): string {
  return `(() => {
    ${RESOLVE_TARGET_HELPER}
    var resolved = resolveTarget(${JSON.stringify(target.ref ?? null)}, ${JSON.stringify(target.selector ?? null)});
    if (resolved.error) return { found: false, reason: resolved.error };
    var el = resolved.element;
    if (el.scrollIntoView) {
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    }
    if (!isElementVisible(el)) {
      return { found: false, reason: "目标元素当前不可见或尺寸为 0" };
    }
    var rect = getTopViewportRect(el);
    var x = Math.round(rect.left + rect.width / 2);
    var y = Math.round(rect.top + rect.height / 2);
    return {
      found: true,
      x: x,
      y: y,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      tag: el.tagName.toLowerCase(),
      disabled: Boolean(el.disabled || el.getAttribute("aria-disabled") === "true"),
      text: String(el.innerText || el.getAttribute("aria-label") || el.value || "").replace(/\\s+/g, " ").trim().slice(0, 80)
    };
  })()`;
}

export function buildTypeElementScript(
  target: { ref?: string; selector?: string },
  text: string,
  clear: boolean,
): string {
  return `(() => {
    ${RESOLVE_TARGET_HELPER}
    var refArg = ${JSON.stringify(target.ref ?? null)};
    var selectorArg = ${JSON.stringify(target.selector ?? null)};
    var text = ${JSON.stringify(text)};
    var clear = ${clear ? "true" : "false"};
    var el = null;
    if (refArg || selectorArg) {
      var resolved = resolveTarget(refArg, selectorArg);
      if (resolved.error) return { ok: false, error: resolved.error };
      el = resolved.element;
    } else {
      el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) {
        return { ok: false, error: "当前没有聚焦的输入框，请先传 ref 或 selector" };
      }
    }
    if (el.disabled || el.getAttribute("aria-disabled") === "true") {
      return { ok: false, error: "目标元素处于禁用状态，无法输入" };
    }
    if (el.readOnly) {
      return { ok: false, error: "目标元素是只读的，无法输入" };
    }
    if (el.scrollIntoView) {
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    }
    if (typeof el.focus === "function") el.focus();

    var win = getElementWindow(el);
    var tag = el.tagName ? el.tagName.toLowerCase() : "";

    if (tag === "select") {
      var opts = Array.from(el.options || []);
      var matched = opts.find(function(o) { return o.value === text; }) ||
        opts.find(function(o) { return (o.text || "").trim() === text; });
      if (!matched) {
        return { ok: false, error: "下拉框里找不到选项：" + text };
      }
      el.value = matched.value;
      el.dispatchEvent(new win.Event("input", { bubbles: true }));
      el.dispatchEvent(new win.Event("change", { bubbles: true }));
      return { ok: true, target: "select", length: matched.value.length };
    }

    if (tag === "input" || tag === "textarea") {
      var proto = tag === "textarea" ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
      var descriptor = Object.getOwnPropertyDescriptor(proto, "value");
      var nextValue = (clear ? "" : String(el.value || "")) + text;
      if (descriptor && descriptor.set) {
        descriptor.set.call(el, nextValue);
      } else {
        el.value = nextValue;
      }
      try {
        el.dispatchEvent(new win.InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      } catch (_err) {
        el.dispatchEvent(new win.Event("input", { bubbles: true }));
      }
      el.dispatchEvent(new win.Event("change", { bubbles: true }));
      return { ok: true, target: tag, length: nextValue.length };
    }

    if (el.isContentEditable) {
      if (clear) {
        try {
          document.execCommand("selectAll", false);
        } catch (_err) {}
      }
      var inserted = false;
      try {
        inserted = document.execCommand("insertText", false, text);
      } catch (_err) {
        inserted = false;
      }
      if (!inserted) {
        el.textContent = (clear ? "" : String(el.textContent || "")) + text;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
      var len = String(el.innerText || el.textContent || "").length;
      return { ok: true, target: el.tagName.toLowerCase(), length: len };
    }

    return { ok: false, error: "目标元素不是可输入控件（" + el.tagName.toLowerCase() + "）" };
  })()`;
}

export function buildScrollScript(options?: {
  ref?: string;
  selector?: string;
  direction?: "up" | "down" | "top" | "bottom";
  deltaX?: number;
  deltaY?: number;
}): string {
  return `(() => {
    ${RESOLVE_TARGET_HELPER}
    var refArg = ${JSON.stringify(options?.ref ?? null)};
    var selectorArg = ${JSON.stringify(options?.selector ?? null)};
    var direction = ${JSON.stringify(options?.direction ?? null)};
    var deltaX = ${typeof options?.deltaX === "number" ? Math.round(options.deltaX) : "null"};
    var deltaY = ${typeof options?.deltaY === "number" ? Math.round(options.deltaY) : "null"};

    if (refArg || selectorArg) {
      var resolved = resolveTarget(refArg, selectorArg);
      if (resolved.error) return { ok: false, error: resolved.error };
      var el = resolved.element;
      var step = Math.max(240, Math.round((el.clientHeight || window.innerHeight || 600) * 0.75));
      if (deltaX !== null || deltaY !== null) {
        el.scrollBy({ left: deltaX || 0, top: deltaY || 0, behavior: "instant" });
      } else if (direction === "top") {
        el.scrollTo({ top: 0, behavior: "instant" });
      } else if (direction === "bottom") {
        el.scrollTo({ top: el.scrollHeight, behavior: "instant" });
      } else if (direction === "up") {
        el.scrollBy({ top: -step, behavior: "instant" });
      } else {
        el.scrollBy({ top: step, behavior: "instant" });
      }
      return {
        ok: true,
        x: Math.round(el.scrollLeft || 0),
        y: Math.round(el.scrollTop || 0),
        scrollWidth: Math.round(el.scrollWidth || 0),
        scrollHeight: Math.round(el.scrollHeight || 0),
        clientWidth: Math.round(el.clientWidth || 0),
        clientHeight: Math.round(el.clientHeight || 0)
      };
    }

    var docEl = document.documentElement || document.body;
    var winStep = Math.max(240, Math.round((window.innerHeight || 600) * 0.75));
    var maxScrollY = docEl ? Math.max(0, docEl.scrollHeight - window.innerHeight) : 0;
    if (deltaX !== null || deltaY !== null) {
      window.scrollBy({ left: deltaX || 0, top: deltaY || 0, behavior: "instant" });
    } else if (direction === "top") {
      window.scrollTo({ top: 0, behavior: "instant" });
    } else if (direction === "bottom") {
      window.scrollTo({ top: maxScrollY, behavior: "instant" });
    } else if (direction === "up") {
      window.scrollBy({ top: -winStep, behavior: "instant" });
    } else {
      window.scrollBy({ top: winStep, behavior: "instant" });
    }
    return {
      ok: true,
      x: Math.round(window.scrollX || 0),
      y: Math.round(window.scrollY || 0),
      scrollWidth: docEl ? Math.round(docEl.scrollWidth || 0) : 0,
      scrollHeight: docEl ? Math.round(docEl.scrollHeight || 0) : 0,
      clientWidth: Math.round(window.innerWidth || 0),
      clientHeight: Math.round(window.innerHeight || 0)
    };
  })()`;
}

export function buildCheckConditionScript(condition: { selector?: string; text?: string }): string {
  const selector = condition.selector?.trim() || "";
  const text = condition.text ?? "";
  return `(() => {
    var selector = ${JSON.stringify(selector)};
    var expectedText = ${JSON.stringify(text)};
    function isVisible(el) {
      if (!el || !el.isConnected) return false;
      var style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
        return false;
      }
      var rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    if (selector) {
      var list = null;
      try {
        list = document.querySelectorAll(selector);
      } catch (err) {
        return { error: "选择器语法无效：" + (err && err.message ? err.message : String(err)) };
      }
      var hasVisible = Array.from(list).some(isVisible);
      if (!hasVisible) return { satisfied: false };
    }
    if (expectedText) {
      var bodyText = document.body ? (document.body.innerText || document.body.textContent || "") : "";
      if (!bodyText.includes(expectedText)) return { satisfied: false };
    }
    return { satisfied: true };
  })()`;
}

const MAX_EVAL_RESULT_LENGTH = 32_000;

export function buildEvaluateScript(expression: string): string {
  return `(async () => {
    var maxLen = ${MAX_EVAL_RESULT_LENGTH};
    function serialize(value) {
      if (value === undefined) return "undefined";
      if (value === null) return "null";
      if (typeof value === "string") return value;
      if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
        return String(value);
      }
      if (typeof value === "function") {
        return "[Function " + (value.name || "anonymous") + "]";
      }
      if (typeof Element !== "undefined" && value instanceof Element) {
        var id = value.id ? "#" + value.id : "";
        var cls = typeof value.className === "string" && value.className.trim()
          ? "." + value.className.trim().split(/\\s+/).slice(0, 3).join(".")
          : "";
        return "<" + value.tagName.toLowerCase() + id + cls + ">";
      }
      var seen = new WeakSet();
      try {
        var json = JSON.stringify(value, function(_k, v) {
          if (typeof v === "bigint") return String(v);
          if (typeof v === "object" && v !== null) {
            if (seen.has(v)) return "[Circular]";
            seen.add(v);
          }
          if (typeof Element !== "undefined" && v instanceof Element) {
            return "<" + v.tagName.toLowerCase() + (v.id ? "#" + v.id : "") + ">";
          }
          return v;
        }, 2);
        return json === undefined ? String(value) : json;
      } catch (_err) {
        return String(value);
      }
    }
    try {
      var evaluated = await (${expression});
      var text = serialize(evaluated);
      var truncated = text.length > maxLen;
      return {
        ok: true,
        result: truncated ? text.slice(0, maxLen) + "…" : text,
        truncated: truncated
      };
    } catch (err) {
      var msg = err instanceof Error ? (err.stack || err.message) : String(err);
      return { ok: false, error: msg };
    }
  })()`;
}

/** 把页面快照转成紧凑直观的文本，给 Agent 直接读取并挑选 ref 操作。 */
export function formatSnapshotText(snapshot: BrowserSnapshotResult): string {
  const lines: string[] = [
    `标签页: ${snapshot.tabId}`,
    `标题: ${snapshot.title || "（无标题）"}`,
    `地址: ${snapshot.url || "（空）"}`,
    `视口: ${snapshot.viewport.width}x${snapshot.viewport.height}（滚动 y=${snapshot.viewport.scrollY}/${snapshot.viewport.scrollHeight}）`,
  ];

  lines.push("");
  lines.push(
    `可交互元素（共 ${snapshot.elements.length} 个${snapshot.truncatedElements > 0 ? `，另有 ${snapshot.truncatedElements} 个未列出` : ""}）：`,
  );
  if (snapshot.elements.length === 0) {
    lines.push("（没有找到可见的可交互元素）");
  } else {
    for (const el of snapshot.elements) {
      const attrs: string[] = [];
      if (el.type) attrs.push(`type=${el.type}`);
      if (el.role && el.role !== el.tag) attrs.push(`role=${el.role}`);
      if (el.checked !== undefined) attrs.push(el.checked ? "checked" : "unchecked");
      if (el.disabled) attrs.push("disabled");
      if (!el.inViewport) attrs.push("视口外");
      const meta = attrs.length ? ` (${attrs.join(", ")})` : "";
      const label = el.label ? ` "${el.label}"` : "";
      const val = el.value !== undefined ? ` = ${JSON.stringify(el.value)}` : "";
      const href = el.href ? ` -> ${el.href}` : "";
      lines.push(`- [${el.ref}] <${el.tag}>${meta}${label}${val}${href}`);
    }
  }

  lines.push("");
  lines.push(`页面文本${snapshot.truncatedText ? "（已截断）" : ""}：`);
  lines.push(snapshot.text || "（页面暂无可见文本）");
  return lines.join("\n");
}

/** 格式化控制台消息和加载失败记录。 */
export function formatConsoleEntries(
  tabId: string,
  url: string,
  entries: BrowserConsoleMessage[],
  totalCount: number,
): string {
  if (entries.length === 0) {
    return `标签页 ${tabId}（${url || "空"}）暂无匹配的控制台消息（共记录 ${totalCount} 条）。`;
  }
  const lines = entries.map((entry) => {
    const loc = entry.source ? ` (${entry.source}${entry.line ? `:${entry.line}` : ""})` : "";
    return `[${entry.level}] ${entry.message}${loc}`;
  });
  return `标签页 ${tabId}（${url}）最近 ${entries.length}/${totalCount} 条控制台消息：\n${lines.join("\n")}`;
}

const IGNORED_NETWORK_ERRORS = new Set([
  "net::ERR_ABORTED",
  "net::ERR_BLOCKED_BY_CLIENT",
  "net::ERR_CACHE_MISS",
]);

/**
 * 判断一条失败的网络请求是否值得推到界面报错角标：
 * - 过滤掉路由切换或 AbortController 主动取消的 ERR_ABORTED；
 * - 过滤掉开发服务常见的默认 /favicon.ico 404 噪音；
 * - 其余 HTTP 4xx/5xx 与网络断连全部保留。
 */
export function shouldSurfaceNetworkError(entry: {
  url: string;
  resourceType: string;
  status?: number;
  errorText?: string;
}): boolean {
  if (!entry.url.startsWith("http://") && !entry.url.startsWith("https://")) {
    return false;
  }
  if (entry.errorText) {
    return !IGNORED_NETWORK_ERRORS.has(entry.errorText);
  }
  if (typeof entry.status === "number" && entry.status >= 400) {
    if (entry.status === 404) {
      try {
        if (new URL(entry.url).pathname === "/favicon.ico") return false;
      } catch {}
    }
    return true;
  }
  return false;
}

/** 格式化标签页收集的网络请求记录供 Agent 排查接口报错。 */
export function formatNetworkEntries(
  tabId: string,
  url: string,
  entries: BrowserNetworkEntry[],
  totalCount: number,
): string {
  if (entries.length === 0) {
    return `标签页 ${tabId}（${url || "空"}）暂无匹配的网络请求记录（共记录 ${totalCount} 条）。`;
  }
  const lines = entries.map((item) => {
    const outcome = item.errorText
      ? item.errorText
      : item.status !== undefined
        ? String(item.status)
        : "pending";
    const flag = item.failed ? "✗" : "✓";
    return `${flag} [${outcome}] ${item.method} ${item.url} (${item.resourceType}, ${item.durationMs}ms)`;
  });
  return `标签页 ${tabId}（${url}）最近 ${entries.length}/${totalCount} 条网络请求：\n${lines.join("\n")}`;
}
