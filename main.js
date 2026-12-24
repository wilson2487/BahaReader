const {
  app,
  BrowserWindow,
  globalShortcut,
  Tray,
  Menu,
  nativeImage,
  ipcMain,
  shell,
  screen,
  Notification
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath } = require("node:url");
const zlib = require("node:zlib");

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  let tray = null;
  let isQuitting = false;
  let stateWriteTimer = null;
  let reminderTimer = null;
  const defaultState = {
    bounds: { width: 900, height: 620 },
    sidebarHidden: false,
    sidebarWidth: 42,
    reminderMinutes: 0,
    windowSizeRevision: 1,
    sidebarStateRevision: 1
  };
  let appState = { ...defaultState };

  const statePath = () => path.join(app.getPath("userData"), "reader-state.json");
  const isBahaUrl = raw => {
    try {
      const url = new URL(raw);
      return ["http:", "https:"].includes(url.protocol) &&
        (url.hostname === "gamer.com.tw" || url.hostname.endsWith(".gamer.com.tw"));
    } catch {
      return false;
    }
  };

  function readState() {
    try {
      const saved = JSON.parse(fs.readFileSync(statePath(), "utf8"));
      const bounds = saved.bounds && typeof saved.bounds === "object" ? saved.bounds : {};
      const savedWidth = Math.max(560, Number(bounds.width) || defaultState.bounds.width);
      const savedHeight = Math.max(360, Number(bounds.height) || defaultState.bounds.height);
      const compactSavedWindow = (Number(saved.windowSizeRevision) || 0) < defaultState.windowSizeRevision;
      const resetLegacySidebarState = (Number(saved.sidebarStateRevision) || 0) < defaultState.sidebarStateRevision;
      appState = {
        bounds: {
          x: Number.isFinite(bounds.x) ? bounds.x : undefined,
          y: Number.isFinite(bounds.y) ? bounds.y : undefined,
          width: compactSavedWindow ? Math.min(900, savedWidth) : savedWidth,
          height: compactSavedWindow ? Math.min(620, savedHeight) : savedHeight
        },
        sidebarHidden: resetLegacySidebarState ? false : Boolean(saved.sidebarHidden),
        sidebarWidth: Math.min(70, Math.max(25, Number(saved.sidebarWidth) || defaultState.sidebarWidth)),
        reminderMinutes: [0, 30, 60].includes(Number(saved.reminderMinutes))
          ? Number(saved.reminderMinutes)
          : 0,
        windowSizeRevision: defaultState.windowSizeRevision,
        sidebarStateRevision: defaultState.sidebarStateRevision
      };
    } catch {
      appState = { ...defaultState, bounds: { ...defaultState.bounds } };
    }
  }

  function writeState() {
    try {
      fs.mkdirSync(path.dirname(statePath()), { recursive: true });
      fs.writeFileSync(statePath(), JSON.stringify(appState, null, 2), "utf8");
    } catch (error) {
      console.error("Could not save reader state:", error);
    }
  }

  function saveWindowBounds() {
    if (!win || win.isDestroyed() || win.isMinimized()) return;
    appState.bounds = win.getBounds();
    clearTimeout(stateWriteTimer);
    stateWriteTimer = setTimeout(writeState, 250);
  }

  function showWindow() {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  function toggleWindow() {
    if (!win || win.isDestroyed()) return;
    if (win.isVisible()) win.hide();
    else showWindow();
  }

  function openExternal(raw) {
    try {
      const url = new URL(raw);
      if (!["http:", "https:"].includes(url.protocol)) return;
      shell.openExternal(url.href).catch(error => console.error("Could not open external URL:", error));
    } catch {
      // Ignore malformed or non-web URLs.
    }
  }

  function createTrayImage() {
    const size = 16;
    const pixels = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = x - 7.5;
        const dy = y - 7.5;
        if (dx * dx + dy * dy <= 54) {
          const offset = (y * size + x) * 4;
          pixels[offset] = 240;
          pixels[offset + 1] = 174;
          pixels[offset + 2] = 89;
          pixels[offset + 3] = 255;
        }
      }
    }

    const rows = Buffer.alloc(size * (size * 4 + 1));
    for (let y = 0; y < size; y += 1) {
      const rowStart = y * (size * 4 + 1);
      rows[rowStart] = 0;
      pixels.copy(rows, rowStart + 1, y * size * 4, (y + 1) * size * 4);
    }

    const crc32 = buffer => {
      let crc = 0xffffffff;
      for (const byte of buffer) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit += 1) {
          crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
        }
      }
      return (crc ^ 0xffffffff) >>> 0;
    };
    const chunk = (type, data) => {
      const name = Buffer.from(type, "ascii");
      const length = Buffer.alloc(4);
      length.writeUInt32BE(data.length);
      const checksum = Buffer.alloc(4);
      checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
      return Buffer.concat([length, name, data, checksum]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(size, 0);
    header.writeUInt32BE(size, 4);
    header[8] = 8;
    header[9] = 6;
    return nativeImage.createFromBuffer(Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", header),
      chunk("IDAT", zlib.deflateSync(rows)),
      chunk("IEND", Buffer.alloc(0))
    ]));
  }

  function createTray() {
    tray = new Tray(createTrayImage());
    tray.setToolTip("BahaReader");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "顯示／隱藏 BahaReader", click: toggleWindow },
      {
        label: "收起通知欄",
        click: () => {
          if (win && !win.isDestroyed()) win.webContents.send("tray:collapse-sidebar");
        }
      },
      { type: "separator" },
      { label: "結束 BahaReader", click: () => app.quit() }
    ]));
    tray.on("click", toggleWindow);
    tray.on("double-click", showWindow);
  }

  function scheduleReminder() {
    clearInterval(reminderTimer);
    reminderTimer = null;
    if (!appState.reminderMinutes || !Notification.isSupported()) return;
    reminderTimer = setInterval(() => {
      new Notification({
        title: "BahaReader",
        body: "可以手動更新通知了。",
        silent: true
      }).show();
    }, appState.reminderMinutes * 60 * 1000);
  }

  function createWindow() {
    const displays = screen.getAllDisplays();
    const targetDisplay = displays.find(display => {
      const b = appState.bounds;
      return Number.isFinite(b.x) && Number.isFinite(b.y) &&
        b.x < display.workArea.x + display.workArea.width &&
        b.y < display.workArea.y + display.workArea.height &&
        b.x + b.width > display.workArea.x && b.y + b.height > display.workArea.y;
    }) || screen.getPrimaryDisplay();
    const workArea = targetDisplay.workArea;
    const width = Math.min(appState.bounds.width, workArea.width);
    const height = Math.min(appState.bounds.height, workArea.height);
    const x = Number.isFinite(appState.bounds.x)
      ? Math.min(Math.max(appState.bounds.x, workArea.x), workArea.x + workArea.width - width)
      : undefined;
    const y = Number.isFinite(appState.bounds.y)
      ? Math.min(Math.max(appState.bounds.y, workArea.y), workArea.y + workArea.height - height)
      : undefined;

    win = new BrowserWindow({
      x,
      y,
      width,
      height,
      minWidth: 560,
      minHeight: 360,
      title: "巴哈通知閱讀器",
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.js"),
        nodeIntegration: false,
        contextIsolation: true,
        webviewTag: true
      }
    });

    win.webContents.setWindowOpenHandler(({ url }) => {
      openExternal(url);
      return { action: "deny" };
    });

    win.webContents.on("will-attach-webview", (event, webPreferences, params) => {
      const startUrl = params.src || "about:blank";
      if (startUrl !== "about:blank" && !isBahaUrl(startUrl)) {
        event.preventDefault();
        return;
      }
      webPreferences.preload = path.join(__dirname, "webview-preload.js");
      webPreferences.nodeIntegration = false;
      webPreferences.contextIsolation = true;
      webPreferences.webSecurity = true;
      params.allowpopups = false;
    });

    win.on("resize", saveWindowBounds);
    win.on("move", saveWindowBounds);
    win.on("close", event => {
      if (!isQuitting && tray) {
        event.preventDefault();
        win.hide();
      }
    });
    win.on("closed", () => {
      win = null;
    });

    win.loadFile(path.join(__dirname, "index.html"));
  }

  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-navigate", (event, rawUrl) => {
      const type = contents.getType();
      if (type === "webview" && (rawUrl === "about:blank" || isBahaUrl(rawUrl))) return;
      if (type === "window") {
        try {
          if (path.resolve(fileURLToPath(rawUrl)) === path.resolve(path.join(__dirname, "index.html"))) return;
        } catch {
          // Continue to the external URL check below.
        }
      }
      event.preventDefault();
      openExternal(rawUrl);
    });

    contents.setWindowOpenHandler(({ url }) => {
      openExternal(url);
      return { action: "deny" };
    });
  });

  ipcMain.handle("reader:get-state", () => ({
    sidebarHidden: appState.sidebarHidden,
    sidebarWidth: appState.sidebarWidth,
    reminderMinutes: appState.reminderMinutes
  }));
  ipcMain.handle("reader:save-ui-state", (_event, nextState) => {
    if (!nextState || typeof nextState !== "object") return false;
    if (typeof nextState.sidebarHidden === "boolean") appState.sidebarHidden = nextState.sidebarHidden;
    if (Number.isFinite(nextState.sidebarWidth)) {
      appState.sidebarWidth = Math.min(70, Math.max(25, nextState.sidebarWidth));
    }
    writeState();
    return true;
  });
  ipcMain.handle("reader:open-external", (_event, url) => {
    openExternal(url);
    return true;
  });
  ipcMain.handle("reader:copy-text", (_event, text) => {
    const { clipboard } = require("electron");
    if (typeof text !== "string" || text.length > 5000) return false;
    clipboard.writeText(text);
    return true;
  });
  ipcMain.handle("reader:set-reminder", (_event, minutes) => {
    const value = Number(minutes);
    if (![0, 30, 60].includes(value)) return false;
    appState.reminderMinutes = value;
    writeState();
    scheduleReminder();
    return true;
  });

  app.on("second-instance", () => showWindow());
  app.whenReady().then(() => {
    readState();
    createTray();
    createWindow();
    scheduleReminder();
    const shortcutRegistered = globalShortcut.register("CommandOrControl+Shift+B", toggleWindow);
    if (!shortcutRegistered) console.error("Could not register CommandOrControl+Shift+B");
  });

  app.on("before-quit", () => {
    isQuitting = true;
    writeState();
  });
  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    clearInterval(reminderTimer);
    if (tray) tray.destroy();
  });
  app.on("window-all-closed", () => {
    // The tray keeps the reader available until the user chooses Exit.
  });
  app.on("activate", () => {
    if (win && !win.isDestroyed()) showWindow();
    else createWindow();
  });
}
