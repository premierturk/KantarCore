/**
 * Çevrimdışı kuyruğun ("offlineRequests") bekleyen kayıt sayısı ve ana sürece bildirimi. Sürüm güncellemesi yalnız kuyruk
 * boşken kurulur (2026-12-23 kullanıcı kararı; denetim main.js "restart_update" ve autoInstallOnAppQuit). Yeni (v: 2) ve önceki
 * sürüm kayıtlarının hepsi sayılır; başarısız kayıtlar da kuyrukta kaldığı için sayılır.
 */
const KUYRUK = 'offlineRequests';

export interface KuyrukSayilari {
  toplam: number;
  /** Yeni sürüm kayıtları (v: 2): çevrimiçi ve oturum açıkken gönderilir. */
  yeni: number;
  /** Önceki sürüm kayıtları: girişte (yeni oturumdan önce) eski uçlara gönderilir. */
  eski: number;
  /** Yeni sürüm kayıtlarından sonucu belirsiz olanlar (5b): otomatik gönderilmez, operatör kontrol eder. */
  belirsiz: number;
}

export function kuyrukSayilari(): KuyrukSayilari {
  let liste: any[] = [];
  try {
    const l = JSON.parse(window.localStorage.getItem(KUYRUK));
    liste = Array.isArray(l) ? l.filter((x) => x != null) : [];
  } catch {
    // Okunamayan kuyruk boş sayılmaz: kayıt kaybını önlemek için dolu kabul edilir.
    return { toplam: 1, yeni: 0, eski: 1, belirsiz: 0 };
  }
  const yeni = liste.filter((x) => x.v === 2).length;
  const belirsiz = liste.filter((x) => x.v === 2 && x.belirsiz).length;
  return { toplam: liste.length, yeni, eski: liste.length - yeni, belirsiz };
}

/** Bekleyen kayıt sayısını ana sürece bildirir (Electron dışında etkisiz). */
export function kuyrukDurumunuBildir() {
  const ipc = (window as any).ipcRenderer;
  if (ipc) ipc.send('kuyruk-durumu', kuyrukSayilari().toplam);
}

/**
 * İG-K18 (2026-12-23 kullanıcı kararı): kuyruk kaydının son gönderiminde sunucunun kalıcı iş kuralı reddi. Yalnız sunucunun
 * kendi mesajıyla verdiği 400 / 403 / 404 / 409 sayılır. 401 (oturum), 429 (hız sınırı), 408 / 5xx, bağlantı hatası ve sonucu
 * belirsiz gönderim kalıcı ret değildir; mesajsız yanıt da sayılmaz (ör. sunucuda olmayan adresin 404'ü). Kaydın üst düzeyinde
 * tutulur (gönderilen gövdeye girmez); başka her sonuç işareti kaldırır.
 */
export interface KaliciRet {
  durum: number;
  mesaj: string;
  zaman: string;
}

const KALICI_RET_DURUMLARI = [400, 403, 404, 409];
/**
 * Sunucunun 400 ile döndüğü genel, geçici hata metni (HYBSCORE HafriyatKabulDokumService.IslemHatasi: işlenmeyen istisna, alan
 * kilidi süresinde alınamadı, fiş numarası üretilemedi). Eski ve yeni kantar uçlarında aynı metindir; iş kuralı reddi değildir.
 */
const GECICI_SUNUCU_METINLERI = ['İşlem tamamlanamadı.'];

export function kaliciRetBilgisi(durum: number | undefined, sunucuMesaji: string | null | undefined): KaliciRet | null {
  const mesaj = typeof sunucuMesaji === 'string' ? sunucuMesaji.trim() : '';
  // HTML gövde (ör. IIS / vekil hata sayfası) sunucunun iş kuralı mesajı değildir.
  if (!durum || !KALICI_RET_DURUMLARI.includes(durum) || !mesaj || mesaj.startsWith('<')) return null;
  if (GECICI_SUNUCU_METINLERI.includes(mesaj.replace(/^"|"$/g, ''))) return null;
  return { durum, mesaj, zaman: new Date().toISOString() };
}

/** Arşivlenebilir mi: son gönderimi kalıcı iş kuralı reddi almış kayıt (yeni ve önceki sürüm). */
export function arsivlenebilir(kayit: any): boolean {
  const r = kayit?.kaliciRet;
  return !!r && KALICI_RET_DURUMLARI.includes(r.durum) && typeof r.mesaj === 'string' && !!r.mesaj.trim();
}
