const { ipcRenderer } = require("electron");

function getThreadUrl(raw) {
  try {
    const url = new URL(raw, location.href);
    if (url.hostname !== "forum.gamer.com.tw" || url.pathname.toLowerCase() !== "/c.php") return null;
    if (!url.searchParams.get("bsn") || !url.searchParams.get("snA")) return null;
    return url.href;
  } catch {
    return null;
  }
}

document.addEventListener("click", event => {
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!anchor) return;
  const target = getThreadUrl(anchor.href);
  if (!target) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  ipcRenderer.sendToHost("baha-thread", target);
}, true);

document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f" &&
      location.hostname === "forum.gamer.com.tw" && location.pathname.toLowerCase() === "/c.php") {
    event.preventDefault();
    ipcRenderer.sendToHost("baha-find-shortcut");
  }
}, true);

function filterNotificationRows(query) {
  const normalized = String(query || "").trim().toLocaleLowerCase();
  const rows = new Set();
  for (const anchor of document.querySelectorAll('a[href*="/c.php"]')) {
    const row = anchor.closest("li, tr, article, [role='listitem'], .notification, .list-group-item") || anchor.parentElement;
    if (row) rows.add(row);
  }

  for (const row of rows) {
    if (!row.hasAttribute("data-baha-filter-original-display")) {
      row.setAttribute("data-baha-filter-original-display", row.style.display || "");
    }
    const matches = !normalized || row.innerText.toLocaleLowerCase().includes(normalized);
    row.dataset.bahaSearchMatch = matches ? "true" : "false";
    row.style.display = matches ? row.getAttribute("data-baha-filter-original-display") : "none";
    row.style.backgroundColor = normalized && matches ? "rgba(240, 174, 89, 0.22)" : "";
  }
}

ipcRenderer.on("baha:filter-notifications", (_event, query) => {
  window.__bahaFilterQuery = String(query || "");
  filterNotificationRows(window.__bahaFilterQuery);
});
ipcRenderer.on("baha:reader-command", (_event, command) => {
  if (command !== "top" && command !== "bottom") return;

  const scrollingElement = document.scrollingElement || document.documentElement;
  const top = command === "top"
    ? 0
    : Math.max(0, scrollingElement.scrollHeight - window.innerHeight);
  const horizontalPositions = [document.documentElement, document.body, ...document.querySelectorAll("*")]
    .filter(element => element && element.scrollLeft !== 0)
    .map(element => [element, element.scrollLeft]);

  // Change only the vertical scroll position. Calling window.scrollTo/scrollBy
  // can reset the page's horizontal scroll position in embedded webviews.
  scrollingElement.scrollTop = top;
  const restoreHorizontalPosition = () => {
    for (const [element, left] of horizontalPositions) {
      if (element.isConnected) element.scrollLeft = left;
    }
  };
  const finishRestore = restore => {
    clearTimeout(fallbackTimer);
    scrollingElement.removeEventListener("scrollend", handleScrollEnd);
    document.removeEventListener("scrollend", handleScrollEnd);
    window.removeEventListener("wheel", cancelRestore);
    document.removeEventListener("pointerdown", cancelRestore);
    document.removeEventListener("keydown", cancelRestore);
    if (restore) restoreHorizontalPosition();
  };
  const handleScrollEnd = () => finishRestore(true);
  const cancelRestore = () => finishRestore(false);
  const fallbackTimer = setTimeout(() => finishRestore(true), 1500);

  restoreHorizontalPosition();
  requestAnimationFrame(restoreHorizontalPosition);
  scrollingElement.addEventListener("scrollend", handleScrollEnd, { once: true });
  document.addEventListener("scrollend", handleScrollEnd, { once: true });
  window.addEventListener("wheel", cancelRestore, { once: true, passive: true });
  document.addEventListener("pointerdown", cancelRestore, { once: true });
  document.addEventListener("keydown", cancelRestore, { once: true });
});

const observer = new MutationObserver(() => {
  if (window.__bahaFilterQuery) filterNotificationRows(window.__bahaFilterQuery);
});
const observeDocument = () => {
  if (document.documentElement) observer.observe(document.documentElement, { childList: true, subtree: true });
};
if (document.documentElement) observeDocument();
else document.addEventListener("DOMContentLoaded", observeDocument, { once: true });
