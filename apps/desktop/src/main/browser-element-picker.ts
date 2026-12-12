/**
 * 内置浏览器「点选页面元素（Element Picker）」注入脚本：
 * - 运行在沙箱化的网页主世界，用闭合 Shadow DOM 画悬浮高亮框与尺寸角标，既不受网页样式污染，也不污染网页；
 * - 鼠标悬停时实时显示组件名、标签类名与像素尺寸；按 Esc 或右键随时取消；
 * - 点击时拦住链接跳转和按钮默认动作，先把高亮层卸干净，再提取选择器、文本、关键 Computed CSS 以及 React/Vue/Svelte 开发态组件名与源码位置。
 */

import type { BrowserPickedElement } from "../shared/api.ts";

export type RawPickerResult =
  | { cancelled: true }
  | ({
      cancelled: false;
      viewportWidth: number;
      viewportHeight: number;
    } & Omit<BrowserPickedElement, "pageUrl" | "pageTitle" | "screenshotPath">);

const CANCEL_PICKER_SYMBOL_EXPR = 'Symbol.for("sololab.browser.cancelPicker")';

const SHARED_ELEMENT_EXTRACT_JS = `
    function deepElementFromPoint(x, y, ignoreHost) {
      var el = document.elementFromPoint(x, y);
      var guard = 0;
      while (el && el.shadowRoot && guard < 10) {
        var inner = el.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === el) break;
        el = inner;
        guard += 1;
      }
      if (!el) return null;
      if (ignoreHost && (el === ignoreHost || ignoreHost.contains(el))) return null;
      return el;
    }

    function detectFrameworkMeta(el) {
      var componentName = "";
      var sourceFile = "";
      var sourceLine = 0;

      var inspectorNode = el.closest
        ? el.closest("[data-inspector-file],[data-source],[data-v-inspector-file]")
        : null;
      var attrTarget = inspectorNode || el;
      if (attrTarget && attrTarget.getAttribute) {
        var dataSource = attrTarget.getAttribute("data-source");
        if (dataSource) {
          var parts = dataSource.split(":");
          if (parts.length >= 2) {
            var maybeLine = Number(parts[parts.length - 1]);
            if (Number.isFinite(maybeLine) && maybeLine > 0) {
              sourceLine = maybeLine;
              sourceFile = parts.slice(0, -1).join(":");
            } else {
              sourceFile = dataSource;
            }
          }
        }
        var inspFile =
          attrTarget.getAttribute("data-inspector-file") ||
          attrTarget.getAttribute("data-v-inspector-file");
        if (inspFile) {
          sourceFile = inspFile;
          var inspLine = Number(
            attrTarget.getAttribute("data-inspector-line") ||
              attrTarget.getAttribute("data-v-inspector-line") ||
              "0"
          );
          if (Number.isFinite(inspLine) && inspLine > 0) sourceLine = inspLine;
        }
      }

      var keys = Object.keys(el);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (k.indexOf("__reactFiber$") === 0 || k.indexOf("__reactInternalInstance$") === 0) {
          var fiber = el[k];
          var depth = 0;
          while (fiber && depth < 30) {
            if (!sourceFile && fiber._debugSource && fiber._debugSource.fileName) {
              sourceFile = String(fiber._debugSource.fileName);
              sourceLine = Number(fiber._debugSource.lineNumber || 0) || 0;
            }
            var type = fiber.type || fiber.elementType;
            var name =
              type && typeof type !== "string"
                ? type.displayName || type.name || (type.render && (type.render.displayName || type.render.name)) || ""
                : "";
            if (
              !componentName &&
              name &&
              name.length > 1 &&
              name !== "Fragment" &&
              name !== "Suspense" &&
              name.indexOf("Primitive.") !== 0 &&
              name.indexOf("Context") === -1
            ) {
              componentName = name;
            }
            if (componentName && sourceFile) break;
            fiber = fiber._debugOwner || fiber.return;
            depth += 1;
          }
          break;
        }
      }

      if (!componentName && el.__vueParentComponent) {
        var vueComp = el.__vueParentComponent;
        var vDepth = 0;
        while (vueComp && vDepth < 15) {
          var vType = vueComp.type || {};
          var vName = vType.__name || vType.name || "";
          if (!componentName && vName) componentName = String(vName);
          if (!sourceFile && vType.__file) sourceFile = String(vType.__file);
          if (componentName && sourceFile) break;
          vueComp = vueComp.parent;
          vDepth += 1;
        }
      }

      if (!sourceFile && el.__svelte_meta && el.__svelte_meta.loc) {
        sourceFile = String(el.__svelte_meta.loc.file || "");
        sourceLine = Number(el.__svelte_meta.loc.line || 0) || 0;
      }

      return {
        componentName: componentName || undefined,
        sourceFile: sourceFile || undefined,
        sourceLine: sourceLine > 0 ? sourceLine : undefined
      };
    }

    function shortLabel(el) {
      var tag = el.tagName ? el.tagName.toLowerCase() : "node";
      var id = el.id ? "#" + el.id : "";
      var cls = "";
      if (typeof el.className === "string" && el.className.trim()) {
        cls = "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".");
      }
      return tag + id + cls;
    }

    function cssEscapeIdent(raw) {
      if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
        return CSS.escape(raw);
      }
      return String(raw).replace(/[^a-zA-Z0-9_-]/g, "\\\\$&");
    }

    function buildSelector(el) {
      if (!el || !el.tagName) return "";
      if (el.id) return "#" + cssEscapeIdent(el.id);
      var testId =
        el.getAttribute("data-testid") ||
        el.getAttribute("data-test-id") ||
        el.getAttribute("data-slot");
      if (testId) {
        return el.tagName.toLowerCase() + '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
      }
      var segments = [];
      var cur = el;
      var depth = 0;
      while (cur && cur.nodeType === 1 && cur !== document.body && cur !== document.documentElement && depth < 4) {
        var tag = cur.tagName.toLowerCase();
        if (cur.id) {
          segments.unshift("#" + cssEscapeIdent(cur.id));
          break;
        }
        var clsList = typeof cur.className === "string"
          ? cur.className.trim().split(/\\s+/).filter(function(c) {
              return c && c.length < 36 && !/[:\\[\\]/]/.test(c);
            }).slice(0, 2)
          : [];
        var seg = tag + (clsList.length ? "." + clsList.map(cssEscapeIdent).join(".") : "");
        var parent = cur.parentElement;
        if (parent) {
          var sameTagSiblings = Array.from(parent.children).filter(function(ch) {
            return ch.tagName === cur.tagName;
          });
          if (sameTagSiblings.length > 1) {
            var idx = sameTagSiblings.indexOf(cur) + 1;
            seg += ":nth-of-type(" + idx + ")";
          }
        }
        segments.unshift(seg);
        cur = parent;
        depth += 1;
      }
      return segments.join(" > ");
    }

    function collectComputedStyles(el) {
      var cs = window.getComputedStyle(el);
      var keys = [
        ["display", cs.display],
        ["position", cs.position !== "static" ? cs.position : ""],
        ["width", cs.width],
        ["height", cs.height],
        ["padding", cs.padding !== "0px" ? cs.padding : ""],
        ["margin", cs.margin !== "0px" ? cs.margin : ""],
        ["gap", cs.gap && cs.gap !== "normal" && cs.gap !== "0px" ? cs.gap : ""],
        ["flexDirection", cs.display.indexOf("flex") !== -1 ? cs.flexDirection : ""],
        ["justifyContent", (cs.display.indexOf("flex") !== -1 || cs.display.indexOf("grid") !== -1) && cs.justifyContent !== "normal" ? cs.justifyContent : ""],
        ["alignItems", (cs.display.indexOf("flex") !== -1 || cs.display.indexOf("grid") !== -1) && cs.alignItems !== "normal" ? cs.alignItems : ""],
        ["fontSize", cs.fontSize],
        ["fontWeight", cs.fontWeight],
        ["lineHeight", cs.lineHeight],
        ["color", cs.color],
        ["backgroundColor", cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent" ? cs.backgroundColor : ""],
        ["border", cs.borderWidth && cs.borderWidth !== "0px" ? cs.border : ""],
        ["borderRadius", cs.borderRadius && cs.borderRadius !== "0px" ? cs.borderRadius : ""]
      ];
      var out = {};
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i][0];
        var v = keys[i][1];
        if (v) out[k] = v;
      }
      return out;
    }

    function buildHtmlPreview(el) {
      var clone = el.cloneNode(false);
      var outer = clone.outerHTML || ("<" + el.tagName.toLowerCase() + ">");
      var openTag = outer.replace(/<\\/[a-zA-Z0-9-]+>$/, "");
      if (openTag.length > 260) openTag = openTag.slice(0, 260) + "…>";
      return openTag;
    }

    function extractElementPayload(el) {
      var rect = el.getBoundingClientRect();
      var meta = detectFrameworkMeta(el);
      var styles = collectComputedStyles(el);
      var selector = buildSelector(el);
      var rawText = String(el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim();
      var text = rawText.length > 200 ? rawText.slice(0, 200) + "…" : rawText;
      var classes = typeof el.className === "string"
        ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 12)
        : [];
      return {
        cancelled: false,
        tag: el.tagName ? el.tagName.toLowerCase() : "div",
        id: el.id || undefined,
        classes: classes,
        selector: selector,
        role: el.getAttribute("role") || undefined,
        ariaLabel: el.getAttribute("aria-label") || undefined,
        text: text || undefined,
        htmlPreview: buildHtmlPreview(el),
        rect: {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        },
        viewportWidth: window.innerWidth || 0,
        viewportHeight: window.innerHeight || 0,
        styles: styles,
        componentName: meta.componentName,
        sourceFile: meta.sourceFile,
        sourceLine: meta.sourceLine
      };
    }
`;

export function buildCancelElementPickerScript(): string {
  return `(() => {
    var cancel = globalThis[${CANCEL_PICKER_SYMBOL_EXPR}];
    if (typeof cancel === "function") {
      cancel();
      return true;
    }
    return false;
  })()`;
}

/** 按页面视口坐标直接读取单个元素的上下文（供右键菜单「将此元素发给 AI」使用）。 */
export function buildInspectPointElementScript(clientX: number, clientY: number): string {
  return `(() => {
    ${SHARED_ELEMENT_EXTRACT_JS}
    var el = deepElementFromPoint(${Math.round(clientX)}, ${Math.round(clientY)}, null);
    if (!el) return { cancelled: true };
    return extractElementPayload(el);
  })()`;
}

export function buildStartElementPickerScript(options?: { hintText?: string }): string {
  const hint = options?.hintText ?? "点击选择元素 · 按 Esc 取消";
  return `(() => new Promise((resolve) => {
    var prevCancel = globalThis[${CANCEL_PICKER_SYMBOL_EXPR}];
    if (typeof prevCancel === "function") {
      try { prevCancel(); } catch (_e) {}
    }

    var host = document.createElement("div");
    host.setAttribute("data-sololab-picker", "true");
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:0;";
    var shadow = host.attachShadow({ mode: "closed" });

    var box = document.createElement("div");
    box.style.cssText = [
      "position:fixed",
      "display:none",
      "box-sizing:border-box",
      "border:2px solid #2563eb",
      "background:rgba(37,99,235,0.09)",
      "border-radius:3px",
      "pointer-events:none",
      "transition:all 40ms ease-out"
    ].join(";");

    var badge = document.createElement("div");
    badge.style.cssText = [
      "position:fixed",
      "display:none",
      "max-width:360px",
      "padding:3px 7px",
      "border-radius:5px",
      "background:rgba(15,23,42,0.92)",
      "color:#f8fafc",
      "font:500 11px/1.4 ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace",
      "white-space:nowrap",
      "overflow:hidden",
      "text-overflow:ellipsis",
      "box-shadow:0 4px 12px rgba(0,0,0,0.22)",
      "pointer-events:none"
    ].join(";");

    var banner = document.createElement("div");
    banner.textContent = ${JSON.stringify(hint)};
    banner.style.cssText = [
      "position:fixed",
      "top:10px",
      "left:50%",
      "transform:translateX(-50%)",
      "padding:4px 10px",
      "border-radius:999px",
      "background:rgba(15,23,42,0.88)",
      "color:#f8fafc",
      "font:500 11px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif",
      "box-shadow:0 4px 14px rgba(0,0,0,0.2)",
      "pointer-events:none"
    ].join(";");

    shadow.appendChild(box);
    shadow.appendChild(badge);
    shadow.appendChild(banner);
    (document.documentElement || document.body).appendChild(host);

    var prevCursor = document.documentElement ? document.documentElement.style.cursor : "";
    if (document.documentElement) {
      document.documentElement.style.cursor = "crosshair";
    }

    var currentTarget = null;
    var finished = false;
    ${SHARED_ELEMENT_EXTRACT_JS}

    function updateHighlight(el) {
      if (!el) {
        box.style.display = "none";
        badge.style.display = "none";
        return;
      }
      var rect = el.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) {
        box.style.display = "none";
        badge.style.display = "none";
        return;
      }
      box.style.display = "block";
      box.style.left = Math.round(rect.left) + "px";
      box.style.top = Math.round(rect.top) + "px";
      box.style.width = Math.max(1, Math.round(rect.width)) + "px";
      box.style.height = Math.max(1, Math.round(rect.height)) + "px";

      var meta = detectFrameworkMeta(el);
      var prefix = meta.componentName ? "<" + meta.componentName + "> " : "";
      badge.textContent =
        prefix +
        shortLabel(el) +
        "  " +
        Math.round(rect.width) +
        " × " +
        Math.round(rect.height);
      badge.style.display = "block";
      var badgeTop = rect.top >= 28 ? Math.round(rect.top - 26) : Math.min(window.innerHeight - 26, Math.round(rect.bottom + 6));
      var badgeLeft = Math.max(6, Math.min(window.innerWidth - 220, Math.round(rect.left)));
      badge.style.top = Math.max(6, badgeTop) + "px";
      badge.style.left = badgeLeft + "px";
    }

    function cleanup() {
      if (finished) return;
      finished = true;
      delete globalThis[${CANCEL_PICKER_SYMBOL_EXPR}];
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("contextmenu", onCancelEvent, true);
      window.removeEventListener("keydown", onKeyDown, true);
      if (document.documentElement) {
        document.documentElement.style.cursor = prevCursor;
      }
      if (host.parentNode) host.parentNode.removeChild(host);
    }

    function cancel() {
      if (finished) return;
      cleanup();
      resolve({ cancelled: true });
    }

    function onMove(event) {
      var target = deepElementFromPoint(event.clientX, event.clientY, host);
      currentTarget = target;
      updateHighlight(target);
    }

    function onPointerDown(event) {
      if (event.button !== 0) {
        event.preventDefault();
        event.stopPropagation();
        cancel();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    }

    function onClick(event) {
      event.preventDefault();
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      var el = deepElementFromPoint(event.clientX, event.clientY, host) || currentTarget;
      if (!el) {
        cancel();
        return;
      }
      var payload = extractElementPayload(el);
      cleanup();
      resolve(payload);
    }

    function onCancelEvent(event) {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }

    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    }

    globalThis[${CANCEL_PICKER_SYMBOL_EXPR}] = cancel;
    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("contextmenu", onCancelEvent, true);
    window.addEventListener("keydown", onKeyDown, true);
  }))()`;
}
