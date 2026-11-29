// Injected by chrome.scripting.executeScript after the click (activeTab). A classic script: no import.
// It does DOM work only. The worker hands it ready-made models (R6.2).
(() => {
  const HOST_ATTR = "data-lychgate-lens";
  const MAX_ANCHORS = 5000;
  const MAX_MARKS = 100;
  const WAYBACK = /^https:\/\/web\.archive\.org\/web\/\d{4,14}[a-z_]*\/https?:\/\//;

  const CSS = `
:host { all: initial; }
.wrap { position: relative; display: inline-block; vertical-align: baseline; margin-inline-start: 0.25em; }
button {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  min-width: 24px;
  min-height: 24px;
  padding: 0 6px;
  font: 600 12px/1 system-ui, sans-serif;
  color: #ece7dc;
  background: #090b14;
  border-radius: 4px;
  cursor: pointer;
  box-shadow: 0 0 0 1px #ece7dc, 0 0 0 2px #090b14;
}
button:focus-visible { outline: 2px solid #f5b94a; outline-offset: 3px; }
.tip {
  position: absolute;
  z-index: 2147483647;
  top: calc(100% + 6px);
  inset-inline-start: 0;
  width: max-content;
  max-width: min(320px, 90vw);
  box-sizing: border-box;
  padding: 8px 10px;
  font: 400 13px/1.4 system-ui, sans-serif;
  color: #ece7dc;
  background: #090b14;
  border-radius: 4px;
  box-shadow: 0 0 0 1px #ece7dc, 0 0 0 2px #090b14;
  overflow-wrap: anywhere;
}
.tip[hidden] { display: none; }
.tip a { display: inline-block; margin-top: 6px; color: #f5b94a; }
@media (forced-colors: active) {
  button, .tip { border: 1px solid CanvasText; box-shadow: none; }
}
`;

  /** @returns {CSSStyleSheet | null} */
  function sheet() {
    try {
      const s = new CSSStyleSheet();
      s.replaceSync(CSS);
      return s;
    } catch {
      return null;
    }
  }

  function collect() {
    const list = document.querySelectorAll("a[href]");
    const anchors = [];
    const n = Math.min(list.length, MAX_ANCHORS);
    for (let i = 0; i < n; i++) {
      const href = list[i].href;
      if (typeof href === "string") anchors.push({ i, href });
    }
    return { pageUrl: location.href, anchors };
  }

  function clear() {
    for (const host of document.querySelectorAll("[" + HOST_ATTR + "]")) host.remove();
  }

  function build(model) {
    const host = document.createElement("span");
    host.setAttribute(HOST_ATTR, "");
    host.style.setProperty("all", "initial", "important");
    host.style.setProperty("display", "inline", "important");
    const root = host.attachShadow({ mode: "closed" });
    const css = sheet();
    if (css) root.adoptedStyleSheets = [css];

    const wrap = document.createElement("span");
    wrap.className = "wrap";
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", model.aria);
    button.setAttribute("aria-expanded", "false");
    button.textContent = model.glyph + " " + model.label;

    const tip = document.createElement("div");
    tip.setAttribute("role", "tooltip");
    tip.className = "tip";
    tip.hidden = true;
    const text = document.createElement("span");
    text.textContent = model.tip;
    tip.appendChild(text);
    if (typeof model.snapshotHref === "string" && WAYBACK.test(model.snapshotHref)) {
      tip.appendChild(document.createElement("br"));
      const snap = document.createElement("a");
      snap.setAttribute("href", model.snapshotHref);
      snap.target = "_blank";
      snap.rel = "noopener noreferrer";
      snap.textContent = "Open snapshot";
      tip.appendChild(snap);
    }

    const show = () => {
      tip.hidden = false;
      button.setAttribute("aria-expanded", "true");
    };
    const hide = () => {
      tip.hidden = true;
      button.setAttribute("aria-expanded", "false");
    };
    button.addEventListener("mouseenter", show);
    button.addEventListener("focus", show);
    button.addEventListener("click", () => (tip.hidden ? show() : hide()));
    wrap.addEventListener("mouseleave", hide);
    wrap.addEventListener("focusout", (e) => {
      if (!e.relatedTarget || !wrap.contains(e.relatedTarget)) {
        // relatedTarget inside a closed shadow is retargeted, so also check the shadow's active element on blur.
        if (!root.activeElement || !wrap.contains(root.activeElement)) hide();
      }
    });
    wrap.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        hide();
        button.focus();
      }
    });
    wrap.append(button, tip);
    root.appendChild(wrap);
    return host;
  }

  function mark(marks, opts) {
    clear();
    if (!Array.isArray(marks)) return 0;
    const list = document.querySelectorAll("a[href]");
    let placed = 0;
    for (const m of marks) {
      if (placed >= MAX_MARKS) break;
      if (!m || !Number.isInteger(m.i) || typeof m.href !== "string" || !m.model) continue;
      const anchor = list[m.i];
      if (!anchor || anchor.href !== m.href) continue;
      if (typeof m.model.label !== "string" || typeof m.model.aria !== "string") continue;
      anchor.after(build(m.model));
      placed += 1;
    }
    return placed;
  }

  self.__lychgateLens = { collect, mark, clear };
})();
