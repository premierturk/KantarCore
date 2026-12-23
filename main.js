const { app, BrowserWindow, ipcMain, Menu } = require("electron");
const Shortcut = require("electron-shortcut");
const { autoUpdater } = require("electron-updater");
const path = require("path");
const { spawn, execSync } = require("child_process");
const AppConfig = require("./electron-helpers/app-config");
const AntenTcp = require("./electron-helpers/anten-tcp");
const KantarPort = require("./electron-helpers/kantar-port");
const FisPrinter = require("./electron-helpers/fis-printer");
const {
  ayarlarMenu,
  openSettingsWindow,
} = require("./electron-helpers/ayarlar/ayarlarMenu");
const AppFiles = require("./electron-helpers/app-files");
const CameraCapture = require("./electron-helpers/camera-capture");
const KuyrukArsivi = require("./electron-helpers/kuyruk-arsivi");
// var ping = require("ping");
let mainWindow;

const safeMainWindow = new Proxy(
  {},
  {
    get(target, prop) {
      if (prop === "webContents") {
        if (mainWindow && !mainWindow.isDestroyed()) {
          return mainWindow.webContents;
        }
        return {
          send: () => {},
        };
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        const val = mainWindow[prop];
        if (typeof val === "function") {
          return val.bind(mainWindow);
        }
        return val;
      }
      if (prop === "isDestroyed") {
        return () => true;
      }
      return undefined;
    },
  },
);

const printToAngular = (message) => {
  try {
    safeMainWindow.webContents.send("print", message);
  } catch (e) {
    // Kapatma sırasındaki hataları yut
  }
};

// 5b (2026-12-23 kullanıcı kararı): POST dokum'un ağ hatası nedeni. Renderer'daki XHR bağlantı reddi ile bağlantı kopmasını
// ayırt edemez ("Network Error"); Chromium'un net::ERR_* nedeni burada tutulur ve renderer "dokum-ag-hatasi" ile sorar
// (isteğin sunucuya hiç ulaşmadığı kesinse normal kuyruk, değilse "sonucu belirsiz"). Yalnız neden metni ve zaman tutulur.
const dokumAgHatalari = [];
function dokumAgHatalariniIzle(oturum) {
  oturum.webRequest.onErrorOccurred({ urls: ["*://*/*kantar-core/v1/dokum"] }, (ayrinti) => {
    if (ayrinti.method !== "POST" || !/\/kantar-core\/v1\/dokum$/.test(ayrinti.url.split("?")[0])) return;
    dokumAgHatalari.push({ hata: ayrinti.error, zaman: Date.now() });
    if (dokumAgHatalari.length > 20) dokumAgHatalari.shift();
  });
}
ipcMain.handle("dokum-ag-hatasi", (event, sonrasi) => {
  const s = Number(sonrasi) || 0;
  const k = [...dokumAgHatalari].reverse().find((x) => x.zaman >= s);
  return k ? k.hata : null;
});

function onReady() {
  mainWindow = new BrowserWindow({
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      enableRemoteModule: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, "electron-helpers/preload.js"),
    },
    icon: path.join(__dirname, "assets/icon.ico"),
  });

  dokumAgHatalariniIzle(mainWindow.webContents.session);

  mainWindow.setMenu(null);
  mainWindow.setTitle("HYBS_Kantar v" + app.getVersion());
  mainWindow.maximize();

  // Ana pencere kapatıldığında tüm gizli pencereleri de kapat
  // Böylece window-all-closed event'i kesinlikle tetiklenir
  mainWindow.on("closed", () => {
    // Tüm açık BrowserWindow'ları bul ve kapat (workerWindow, ayarlar vb.)
    const allWindows = BrowserWindow.getAllWindows();
    allWindows.forEach((win) => {
      if (!win.isDestroyed()) {
        win.destroy();
      }
    });
    mainWindow = null;
  });

  Menu.setApplicationMenu(ayarlarMenu);

  new Shortcut("Ctrl+F12", (e) => mainWindow.webContents.openDevTools());

  if (process.argv.includes("serve"))
    mainWindow.loadURL("http://localhost:4200");
  else mainWindow.loadURL(`file://${__dirname}/out/kantarcore/index.html`);

  module.exports = { mainWindow: safeMainWindow, printToAngular, app };

  AppConfig.initialize();
  KantarPort.start();

  AntenTcp.createServer();

  if (AppConfig.pts) {
    plakaTespitApp();

    setInterval(
      () => {
        plakaTespitApp();
      },
      5 * 60 * 1000,
    );
  }

  if (AppConfig.reader || AppConfig.antenseriport) {
    readerApp();

    setInterval(() => {
      readerApp();
    }, 60 * 1000);
  }

  setTimeout(() => {
    autoUpdater.checkForUpdates();
  }, 4000);
}
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", (event, commandLine, workingDirectory) => {
    // mainWindow destroy edilmişse tekrar erişmeye çalışma
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  //app
  app.on("ready", onReady);
}

app.on("window-all-closed", () => {
  try {
    execSync("taskkill /f /im ReaderAppSerialPort.exe");
  } catch (e) {}
  try {
    execSync("taskkill /f /im ReaderApp.exe");
  } catch (e) {}
  // process.exit ile Node event loop zorla sonlandırılır.
  // TCP server'lar ve seri port açık kalsa bile process kapanır.
  process.exit(0);
});

app.on("will-quit", (event) => {
  // window-all-closed zaten temizliği yapıyor,
  // burada sadece event'i kabul edip Electron'un kapanmasına izin veriyoruz.
});

app.on("activate", () => mainWindow ?? onReady());

// Sürüm güncellemesi çevrimdışı kuyruk boşken kurulur (2026-12-23 kullanıcı kararı): kuyruk renderer'ın localStorage'ındadır
// ("offlineRequests"; yeni ve önceki sürüm kayıtları). Renderer kuyruk her değiştiğinde ve sorulduğunda bekleyen kayıt sayısını
// "kuyruk-durumu" ile bildirir. Sayı bilinmiyorsa (henüz bildirilmedi / yanıt yok) kuyruk dolu sayılır. İndirme sürer; yalnız
// kurulum engellenir. Kayıtlar bu akışta silinmez ya da gönderilmez (gönderim renderer'daki mevcut akışlarla yapılır).
let bekleyenKayitSayisi = null;
let kuyrukDurumuBekleyenler = [];
autoUpdater.autoInstallOnAppQuit = false;

function kuyrukDurumunuAyarla(sayi) {
  bekleyenKayitSayisi = Number.isInteger(sayi) && sayi >= 0 ? sayi : null;
  // electron-updater kapanışta kurmadan önce bu bayrağı yeniden okur.
  autoUpdater.autoInstallOnAppQuit = bekleyenKayitSayisi === 0;
}

ipcMain.on("kuyruk-durumu", (event, sayi) => {
  kuyrukDurumunuAyarla(sayi);
  const bekleyenler = kuyrukDurumuBekleyenler;
  kuyrukDurumuBekleyenler = [];
  bekleyenler.forEach((f) => f(bekleyenKayitSayisi));
});

/** Renderer'dan güncel bekleyen kayıt sayısını ister; 5 sn içinde yanıt yoksa null (dolu sayılır). */
function guncelKuyrukSayisi() {
  return new Promise((tamam) => {
    const zaman = setTimeout(() => {
      kuyrukDurumuBekleyenler = kuyrukDurumuBekleyenler.filter((f) => f !== yanit);
      kuyrukDurumunuAyarla(null); // son bilinen sayı eskimiş olabilir: kapanışta da kurulmaz
      tamam(null);
    }, 5000);
    const yanit = (sayi) => {
      clearTimeout(zaman);
      tamam(sayi);
    };
    kuyrukDurumuBekleyenler.push(yanit);
    safeMainWindow.webContents.send("kuyruk-durumu-sor");
  });
}

//ipcMain
ipcMain.on("restart_update", async () => {
  const sayi = await guncelKuyrukSayisi();
  if (sayi === 0) {
    autoUpdater.quitAndInstall();
    return;
  }
  printToAngular(`Guncelleme kurulumu engellendi: bekleyen kayit ${sayi === null ? "bilinmiyor" : sayi}`);
  safeMainWindow.webContents.send("guncelleme_engellendi", sayi);
});

ipcMain.on("onprint", FisPrinter.printFis);

ipcMain.on("open-template", (event) => {
  const { shell } = require("electron");
  const AppFiles = require("./electron-helpers/app-files");
  shell.openPath(AppFiles.tempTxt);
});

ipcMain.on("reset-template", (event) => {
  const AppFiles = require("./electron-helpers/app-files");
  const fs = require("fs");
  const { app } = require("electron");
  const path = require("path");

  const userTemplate = path.join(app.getPath("userData"), "template.txt");
  if (fs.existsSync(userTemplate)) {
    try {
      fs.unlinkSync(userTemplate);
    } catch (e) {
      console.error(e);
    }
  }
  // Bu çağrı, doysa yoksa ana dizinden orijinalini kopyalayıp oluşturur.
  const reCreated = AppFiles.tempTxt;
  event.sender.send("template-reset-success");
});

ipcMain.on("bariyer", AntenTcp.openBariyer);

ipcMain.on("kantarConfig", AppConfig.update);

ipcMain.on("antenRestart", AntenTcp.antenRestart);

ipcMain.on("capture-cameras", CameraCapture.captureCameras);

// İG-K18: kalıcı reddedilmiş kuyruk kayıtlarının arşivi (userData, yalnız ekleme; dışa aktarım).
KuyrukArsivi.kaydet(ipcMain);

ipcMain.on("tcprestart", AntenTcp.connectToHopland);

ipcMain.on("password-successful", () => {
  console.log("IPC: Sifre Basarili Sinyali Alindi. Ayarlar Aciliyor.");
  openSettingsWindow(mainWindow);
});

//autoUpdater
autoUpdater.on("update-available", () => {
  mainWindow.webContents.send("update_available");
  printToAngular("update_available");
});

autoUpdater.on("download-progress", (progressObj) => {
  let log_message = "Hız: " + progressObj.bytesPerSecond;
  log_message = log_message + " - İndirilen " + progressObj.percent + "%";
  mainWindow.webContents.send("download_progress", {
    text: log_message,
    data: progressObj,
  });
  printToAngular(log_message);
});

autoUpdater.on("update-downloaded", () => {
  printToAngular("update-downloaded");
  mainWindow.webContents.send("update_downloaded");
});

autoUpdater.on("error", (message) => printToAngular(message));

let readerChild = null;

function readerApp() {
  if (readerChild && !readerChild.killed) {
    console.log("ReaderApp zaten calisiyor.");
    return;
  }

  const appPath = AppFiles.getReaderExePath();
  const appSerialPath = AppFiles.getReaderSerialExePath();
  let command = "";

  if (AppConfig.antenseriport) {
    const params = [`${AppConfig.antencomport}`, "8080"];
    command = `start /min "ReaderAppSerialPort" "${appSerialPath}" ${params.join(
      " ",
    )}`;
    printToAngular("ReaderApp SerialPort Baslatildi");
  } else {
    const params = [`${AppConfig.antenip}:7896`, `${AppConfig.antenport}`];
    command = `start /min "ReaderApp" "${appPath}" ${params.join(" ")}`;
    printToAngular("ReaderApp TCP Baslatildi");
  }

  readerChild = spawn("cmd.exe", ["/c", command], { shell: true });

  readerChild.stderr.on("data", (data) => {
    console.error(`Komut calistirma hatasi: ${data}`);
  });

  readerChild.on("close", (code) => {
    console.log(`Komut ${code} koduyla tamamlandi.`);
    readerChild = null;
  });

  console.log(`ReaderApp uygulamasi baslatildi.`);
}

let ptsChild = null;

function plakaTespitApp() {
  if (ptsChild && !ptsChild.killed) {
    console.log("PlakaTespit zaten calisiyor.");
    return;
  }

  const ptsPath = AppFiles.getPtsExePath();

  if (AppConfig.pts) {
    printToAngular("PlakaTespit Başlatıldı");

    const ptsDir = path.dirname(ptsPath);
    ptsChild = spawn(ptsPath, [], {
      cwd: ptsDir,
    });

    ptsChild.stderr.on("data", (data) => {
      console.error(`PlakaTespit hatasi: ${data}`);
    });

    ptsChild.on("close", (code) => {
      console.log(`PlakaTespit ${code} koduyla tamamlandi.`);
      ptsChild = null;
    });

    console.log(`PlakaTespit uygulaması başlatıldı.`);
  }
}
