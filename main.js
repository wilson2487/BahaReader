
const {
  app,
  BrowserWindow,
  globalShortcut
} = require("electron");

let win = null;
let isHidden = false;

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 850,
    minHeight: 550,
    title: "巴哈通知閱讀器",
    autoHideMenuBar: true,

    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webviewTag: true,
      partition: "persist:baha-reader"
    }
  });

  // 不允許網頁任意開啟外部桌面視窗
  win.webContents.setWindowOpenHandler(() => ({
    action: "deny"
  }));

  // 保持一般桌面視窗
  win.loadFile("index.html");

  win.on("hide", () => {
    isHidden = true;
  });

  win.on("show", () => {
    isHidden = false;
  });

  win.on("closed", () => {
    win = null;
  });
}

// 全域快捷鍵
function registerShortcut() {
  const shortcut = "CommandOrControl+Shift+B";

  const registered = globalShortcut.register(
    shortcut,
    () => {
      if (!win || win.isDestroyed()) return;

      if (win.isVisible()) {
        win.hide();
        isHidden = true;
      } else {
        win.show();
        win.focus();
        isHidden = false;
      }
    }
  );

  if (!registered) {
    console.error("快捷鍵註冊失敗：" + shortcut);
  } else {
    console.log("快捷鍵已啟用：" + shortcut);
  }
}

app.whenReady().then(() => {
  createWindow();
  registerShortcut();
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
