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
}

export function kuyrukSayilari(): KuyrukSayilari {
  let liste: any[] = [];
  try {
    const l = JSON.parse(window.localStorage.getItem(KUYRUK));
    liste = Array.isArray(l) ? l.filter((x) => x != null) : [];
  } catch {
    // Okunamayan kuyruk boş sayılmaz: kayıt kaybını önlemek için dolu kabul edilir.
    return { toplam: 1, yeni: 0, eski: 1 };
  }
  const yeni = liste.filter((x) => x.v === 2).length;
  return { toplam: liste.length, yeni, eski: liste.length - yeni };
}

/** Bekleyen kayıt sayısını ana sürece bildirir (Electron dışında etkisiz). */
export function kuyrukDurumunuBildir() {
  const ipc = (window as any).ipcRenderer;
  if (ipc) ipc.send('kuyruk-durumu', kuyrukSayilari().toplam);
}
