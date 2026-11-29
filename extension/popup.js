// Wires the popup to the worker and renders the stored state (R7). All derived text goes in with textContent.
import { LYCHGATE_ORIGIN, PRIVACY_SENTENCE, MAX_URLS } from "./lib/config.js";
import { chipModel, deadList, mirrorButton, parseTabId, truncate } from "./lib/popup-model.js";
import { snapshotHrefOf } from "./lib/badge.js";

const SHOW_LIVING_KEY = "lens:showLiving";
const WAYBACK = /^https:\/\/web\.archive\.org\/web\/\d{4,14}[a-z_]*\/https?:\/\//;

const $ = (id) => document.getElementById(id);

function say(text) {
  $("state").textContent = text;
}

function link(href, text) {
  const a = document.createElement("a");
  a.setAttribute("href", href);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = text;
  return a;
}

function stateLine(s) {
  switch (s.status) {
    case "checking":
      return "Checking the links on this page…";
    case "empty":
      return "No links to check on this page.";
    case "unreadable":
    case "error":
      return s.error || "The Lens could not check this page.";
    case "done":
      return s.total > MAX_URLS
        ? `Checked the first ${MAX_URLS} of ${s.total} links on this page.`
        : `Checked ${s.checked} ${s.checked === 1 ? "link" : "links"} on this page.`;
    default:
      return "Checking the links on this page…";
  }
}

function render(s) {
  if (!s || typeof s !== "object") return;
  say(stateLine(s));
  const chips = $("chips");
  chips.replaceChildren();
  for (const c of chipModel(s.counts)) {
    const li = document.createElement("li");
    li.className = "chip";
    li.textContent = `${c.label} ${c.count}`;
    chips.appendChild(li);
  }
  const list = $("dead");
  list.replaceChildren();
  const dead = deadList(Array.isArray(s.dead) ? s.dead : []);
  $("dead-heading").hidden = dead.length === 0;
  for (const d of dead) {
    const li = document.createElement("li");
    const cls = document.createElement("span");
    cls.className = "cls";
    cls.textContent = d.cls.charAt(0).toUpperCase() + d.cls.slice(1);
    const addr = document.createElement("div");
    addr.className = "addr";
    addr.textContent = truncate(d.url, 80);
    const reason = document.createElement("div");
    reason.className = "reason";
    reason.textContent = typeof d.reason === "string" ? d.reason : "";
    li.append(cls, addr, reason);
    const href = typeof d.snapshotHref === "string" && WAYBACK.test(d.snapshotHref) ? snapshotHrefOf({ url: d.snapshotHref }) : null;
    if (href) li.appendChild(link(href, "Open snapshot"));
    const m = mirrorButton({ url: d.url, snapshotHref: href });
    if (m && m.href.startsWith(LYCHGATE_ORIGIN + "/mirror/")) {
      li.append(" ", link(m.href, m.label));
    }
    list.appendChild(li);
  }
}

async function activeTabId() {
  const fromQuery = parseTabId(location.search);
  if (fromQuery) return fromQuery;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab && Number.isInteger(tab.id) && tab.id > 0 ? tab.id : null;
}

async function scan(tabId, showLiving) {
  say("Checking the links on this page…");
  try {
    const state = await chrome.runtime.sendMessage({ type: "scan", tabId, showLiving });
    if (state) render(state);
    else say("The Lens could not check this page.");
  } catch {
    say("The Lens could not check this page.");
  }
}

async function main() {
  const tabId = await activeTabId();
  if (!tabId) {
    say("The Lens cannot read this page. Try an ordinary web page.");
    return;
  }
  const box = $("show-living");
  let showLiving = false;
  try {
    const got = await chrome.storage.local.get(SHOW_LIVING_KEY);
    showLiving = !!got && got[SHOW_LIVING_KEY] === true;
  } catch {
    showLiving = false;
  }
  box.checked = showLiving;
  box.addEventListener("change", async () => {
    try {
      await chrome.storage.local.set({ [SHOW_LIVING_KEY]: box.checked });
    } catch {
      // The preference is a courtesy. The scan below still uses the box.
    }
    scan(tabId, box.checked);
  });
  await scan(tabId, showLiving);
}

// The sentence in popup.html is static; keep it equal to the constant.
if ($("privacy").textContent !== PRIVACY_SENTENCE) $("privacy").textContent = PRIVACY_SENTENCE;
main();
