const { app, dialog, BrowserWindow } = require("electron");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

/**
 * Çevrimdışı kuyruk arşivi (İG-K18, 2026-12-23 kullanıcı kararı). Sunucunun iş kuralıyla kalıcı olarak reddettiği
 * doğrulanmış kuyruk kayıtları, yetkili onayı ve gerekçeyle buraya taşınır. Arşiv, renderer'ın localStorage'ından ayrı,
 * userData klasöründe yalnız eklenen (append-only) bir JSON Lines dosyasıdır: uygulama güncellemesinde korunur (NSIS
 * güncellemesi userData'yı silmez), uygulama tarafından hiçbir durumda silinmez, kısaltılmaz ya da yeniden yazılmaz;
 * okunamayan satır atlanır ama dosyada kalır. Dışa aktarım operatörün seçtiği dosyaya JSON olarak yazılır.
 */
const DOSYA_ADI = "kuyruk-arsivi.jsonl";

/** Yol çağrı anında çözülür (userData başlangıçta değiştirilebilir). */
function dosyaYolu() {
  return path.join(app.getPath("userData"), DOSYA_ADI);
}

/** Bütün arşiv kayıtları ve okunamayan satır sayısı. */
function oku() {
  const yol = dosyaYolu();
  if (!fs.existsSync(yol)) return { kayitlar: [], bozukSatir: 0 };
  const kayitlar = [];
  let bozukSatir = 0;
  for (const satir of fs.readFileSync(yol, "utf8").split(/\r?\n/)) {
    if (!satir.trim()) continue;
    try {
      kayitlar.push(JSON.parse(satir));
    } catch {
      bozukSatir++;
    }
  }
  return { kayitlar, bozukSatir };
}

/** Önceki sürüm kaydının değişmeyen istek içeriğinden kimlik (gönderim sonucu metni hariç). */
function eskiKimlik(istek) {
  const veri = istek && istek.govde && typeof istek.govde === "object" ? { ...istek.govde } : istek && istek.govde;
  if (veri && typeof veri === "object") delete veri.sonuc;
  const metin = JSON.stringify({ yontem: istek && istek.yontem, adres: istek && istek.adres, veri });
  return "eski-" + crypto.createHash("sha256").update(metin, "utf8").digest("hex").substring(0, 24);
}

/**
 * Arşive tek kayıt ekler: yazılır, diske zorlanır (fsync) ve geri okunarak doğrulanır. Aynı kimlik zaten arşivdeyse yeniden
 * yazılmaz (kuyruktan silinmeden önce kesilen bir arşivlemenin tekrarı). Kimlik yeni kayıtta kuyruk kimliğidir.
 */
function ekle(event, kayit) {
  try {
    // İG-K26: kalıcı ret dışındaki nedenlerde (yetki doğrulanamadı, gönderilemedi) sunucu reddi (ret) yoktur; neden zorunludur.
    const NEDENLER = ["kaliciRet", "yetkiDogrulanamadi", "gonderilemedi"];
    const neden = kayit && kayit.arsivNedeni ? kayit.arsivNedeni : kayit && kayit.ret ? "kaliciRet" : null;
    if (!kayit || typeof kayit !== "object" || !kayit.istek || !kayit.onaylayan || !kayit.gerekce || !NEDENLER.includes(neden)
      || (neden === "kaliciRet" && !kayit.ret))
      return { ok: false, mesaj: "Arşiv kaydı eksik." };
    const arsivId = kayit.kayitTuru === "v2" && kayit.kid ? "v2-" + kayit.kid : eskiKimlik(kayit.istek);
    if (oku().kayitlar.some((x) => x && x.arsivId === arsivId)) return { ok: true, arsivId, zatenVar: true };
    const satir = JSON.stringify({ ...kayit, arsivId }) + "\n";
    const fd = fs.openSync(dosyaYolu(), "a");
    try {
      fs.writeSync(fd, satir, null, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (!oku().kayitlar.some((x) => x && x.arsivId === arsivId)) return { ok: false, mesaj: "Arşiv kaydı doğrulanamadı." };
    return { ok: true, arsivId };
  } catch (e) {
    console.error("Kuyruk arsivine yazilamadi:", e.message);
    return { ok: false, mesaj: "Arşiv dosyasına yazılamadı." };
  }
}

/** Arşivi operatörün seçtiği dosyaya JSON olarak yazar (kaynak dosya değişmez). */
async function disaAktar(event) {
  try {
    const { kayitlar, bozukSatir } = oku();
    const an = new Date();
    const iki = (n) => String(n).padStart(2, "0");
    const ad = `kuyruk-arsivi-${an.getFullYear()}${iki(an.getMonth() + 1)}${iki(an.getDate())}-${iki(an.getHours())}${iki(an.getMinutes())}.json`;
    const pencere = event && event.sender ? BrowserWindow.fromWebContents(event.sender) : null;
    const secenek = {
      title: "Kuyruk arşivini dışa aktar",
      defaultPath: path.join(app.getPath("documents"), ad),
      filters: [{ name: "JSON", extensions: ["json"] }],
    };
    const secim = pencere ? await dialog.showSaveDialog(pencere, secenek) : await dialog.showSaveDialog(secenek);
    if (!secim || secim.canceled || !secim.filePath) return { ok: false, iptal: true };
    const icerik = {
      olusturmaTarihi: an.toISOString(),
      uygulamaSurumu: app.getVersion(),
      kayitSayisi: kayitlar.length,
      okunamayanSatir: bozukSatir,
      kayitlar,
    };
    fs.writeFileSync(secim.filePath, JSON.stringify(icerik, null, 2), "utf8");
    return { ok: true, dosya: secim.filePath, kayitSayisi: kayitlar.length };
  } catch (e) {
    console.error("Kuyruk arsivi disa aktarilamadi:", e.message);
    return { ok: false, mesaj: "Arşiv dışa aktarılamadı." };
  }
}

class KuyrukArsivi {
  static kaydet(ipcMain) {
    ipcMain.handle("kuyruk-arsivi-ekle", ekle);
    ipcMain.handle("kuyruk-arsivi-oku", () => {
      try {
        return { ok: true, ...oku() };
      } catch (e) {
        return { ok: false, mesaj: "Arşiv okunamadı." };
      }
    });
    ipcMain.handle("kuyruk-arsivi-disa-aktar", disaAktar);
  }
}

module.exports = KuyrukArsivi;
