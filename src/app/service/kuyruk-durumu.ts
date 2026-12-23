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
  /** Yalnız gösterim (üst çubuk): gönderim yetkisi bu oturumda doğrulanamayan yeni sürüm kayıtları (İG-K23). */
  yetkiDogrulanamadi: number;
}

export function kuyrukSayilari(): KuyrukSayilari {
  let liste: any[] = [];
  try {
    const l = JSON.parse(window.localStorage.getItem(KUYRUK));
    liste = Array.isArray(l) ? l.filter((x) => x != null) : [];
  } catch {
    // Okunamayan kuyruk boş sayılmaz: kayıt kaybını önlemek için dolu kabul edilir.
    return { toplam: 1, yeni: 0, eski: 1, belirsiz: 0, yetkiDogrulanamadi: 0 };
  }
  const yeni = liste.filter((x) => x.v === 2).length;
  const belirsiz = liste.filter((x) => x.v === 2 && x.belirsiz).length;
  const yetkiDogrulanamadi = liste.filter((x) => x.v === 2 && x.yetkiDogrulanamadi).length;
  return { toplam: liste.length, yeni, eski: liste.length - yeni, belirsiz, yetkiDogrulanamadi };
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

/**
 * İG-K23 (2026-12-23 kullanıcı kararı) — kuyruk kaydının gönderim yetkisi. Kayıt oluşturulurken oturum sahibi kayda yazılır
 * (kaynak; gönderilen gövdeye girmez). Aynı girişte (oturumNo) oluşturulan kayıt doğrudan gönderilir (normal çevrimdışı akış).
 * Yeniden girişten sonra (401 sonrası ya da başka giriş) kayıt yalnız aynı kullanıcı ve kaydın depolama alanı bu oturumda
 * doğrulanabiliyorsa gönderilir; aksi halde gönderilmez, kuyrukta "yetki doğrulanamadı" olarak bekler (otomatik gönderim yok;
 * kaydı oluşturan kullanıcı yeniden giriş yapınca gönderilir). Karar her gönderimde güncel oturumla yeniden verilir.
 * İstemcinin bildiği saha kapsamı yalnız oturumdakidir (sunucu DokumSahaKapsami): Sistem Yönetici / Büyükşehir bütün alanlar;
 * kullanıcıya sabit atanmış alan. Döküm Saha İşletmeci'nin işletmeci alanları oturumda yoktur (doğrulanamaz).
 * Sunucu her istekte kapsamı ayrıca denetler.
 */
export interface KuyrukKaynagi {
  kullaniciId: string;
  kullaniciAdi?: string;
  oturumNo?: string;
  /** Kaydın depolama alanı (döküm); dara kaydında yok. */
  depolamaAlanId?: string | null;
}

/** Sunucu KantarRolleri (kantar uçlarının dört grubu). */
const KANTAR_ROLLERI = ['Administrator', 'Büyükşehir Belediyesi', 'Döküm Saha İşletmeci', 'Kantar Operatörü'];
/** Sunucu DokumSahaKapsami.TumAlanlar. */
const TUM_ALAN_ROLLERI = ['Administrator', 'Büyükşehir Belediyesi'];

const kimlikEsit = (a: any, b: any) => !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

export interface KuyrukYetkisi {
  ok: boolean;
  /** Gönderilmeme nedeni (operatöre gösterilir). */
  neden?: string;
}

export function kuyrukYetkisi(kayit: any, oturum: any): KuyrukYetkisi {
  if (!oturum?.belirtec) return { ok: false, neden: 'Oturum yok.' };
  const k: KuyrukKaynagi = kayit?.kaynak;
  if (!k?.kullaniciId)
    return { ok: false, neden: 'Yetki doğrulanamadı: kaydı oluşturan kullanıcı bilinmiyor. Kayıt otomatik gönderilmez.' };
  const sahip = k.kullaniciAdi || 'kaydı oluşturan kullanıcı';
  if (!kimlikEsit(k.kullaniciId, oturum.kullaniciId))
    return { ok: false, neden: `Yetki doğrulanamadı: kayıt başka kullanıcıya (${sahip}) ait. Kayıt, ${sahip} giriş yapınca gönderilir.` };
  if (k.oturumNo && k.oturumNo === oturum.oturumNo) return { ok: true };
  const roller: string[] = Array.isArray(oturum.roller) ? oturum.roller : [];
  if (!roller.some((r) => KANTAR_ROLLERI.includes(r)))
    return { ok: false, neden: 'Yetki doğrulanamadı: oturumda kantar yetkisi yok. Kayıt otomatik gönderilmez.' };
  const alan = kayit?.govde?.depolamaAlanId ?? k.depolamaAlanId;
  if (kayit?.yol === 'dokum') {
    if (!alan) return { ok: false, neden: 'Yetki doğrulanamadı: kaydın depolama alanı bilinmiyor.' };
    if (!roller.some((r) => TUM_ALAN_ROLLERI.includes(r)) && !kimlikEsit(alan, oturum.depolamaAlanId))
      return { ok: false, neden: 'Yetki doğrulanamadı: kaydın depolama alanı bu oturumun yetkili alanları arasında doğrulanamadı. Kayıt otomatik gönderilmez.' };
  }
  return { ok: true };
}

/**
 * İG-K23 (5): 429 hız sınırı kalıcı ret değildir; kayıt kuyrukta normal bekler ve bekleme süresinden sonra yeniden denenir
 * (Retry-After okunabiliyorsa o süre, değilse artan bekleme: 30 sn, 60 sn … en çok 10 dk). Bekleme kaydın üst düzeyinde
 * (sonrakiDeneme) ve bütün kuyruk için ortak (bir 429 diğer kayıtları da bekletir: sınır oturum başınadır) tutulur.
 */
const KUYRUK_BEKLEME = 'kc_kuyrukSonrakiDeneme';
export const HIZ_SINIRI_EN_AZ_SN = 30;
export const HIZ_SINIRI_EN_COK_SN = 600;

export function hizSiniriBeklemesi(retryAfter: any, deneme: number): number {
  const sn = Number(retryAfter);
  if (Number.isFinite(sn) && sn > 0) return Math.min(Math.max(Math.ceil(sn), 1), HIZ_SINIRI_EN_COK_SN);
  return Math.min(HIZ_SINIRI_EN_AZ_SN * Math.pow(2, Math.max(0, deneme - 1)), HIZ_SINIRI_EN_COK_SN);
}

export function kuyrukBeklemesiYaz(zaman: string) {
  try { window.localStorage.setItem(KUYRUK_BEKLEME, zaman); } catch { }
}

/** Kayıt (ya da bütün kuyruk) hız sınırı beklemesinde mi. */
export function beklemede(kayit: any, simdi = Date.now()): boolean {
  const ortak = Date.parse(window.localStorage.getItem(KUYRUK_BEKLEME) || '');
  const kendi = Date.parse(kayit?.sonrakiDeneme || '');
  return (!isNaN(ortak) && ortak > simdi) || (!isNaN(kendi) && kendi > simdi);
}

/** Otomatik gönderime uygun mu: yeni sürüm, sonucu belirsiz değil, gönderim yetkisi doğrulandı, hız sınırı beklemesinde değil. */
export function otomatikGonderilebilir(kayit: any, oturum: any): boolean {
  return !!kayit && kayit.v === 2 && !kayit.belirsiz && kuyrukYetkisi(kayit, oturum).ok && !beklemede(kayit);
}

/**
 * İG-K23: bekleyen (v2, sonucu belirsiz olmayan) kayıtların gönderim yetkisini güncel oturumla değerlendirir; doğrulanamayanlar
 * "yetki doğrulanamadı" olarak işaretlenir (yalnız gösterim; karar her gönderimde yeniden verilir), doğrulananların işareti
 * kalkar. Doğrulanamayan kayıt sayısını döner. Kayıt silinmez, gövdesi değişmez.
 */
export function yetkiDurumlariniIsle(oturum: any): number {
  if (!oturum?.belirtec) return 0;
  let liste: any[];
  try {
    liste = JSON.parse(window.localStorage.getItem(KUYRUK));
  } catch {
    return 0;
  }
  if (!Array.isArray(liste)) return 0;
  let sayi = 0;
  let degisti = false;
  for (const x of liste) {
    if (!x || x.v !== 2 || x.belirsiz) continue;
    const y = kuyrukYetkisi(x, oturum);
    if (!y.ok) {
      sayi++;
      if (!x.yetkiDogrulanamadi || x.sonuc !== y.neden) {
        x.yetkiDogrulanamadi = true;
        x.sonuc = y.neden;
        if (x.gorunum) { x.gorunum.yetkiDogrulanamadi = true; x.gorunum.sonuc = y.neden; }
        degisti = true;
      }
    } else if (x.yetkiDogrulanamadi) {
      delete x.yetkiDogrulanamadi;
      x.sonuc = 'Gönderim bekliyor (yetki doğrulandı).';
      if (x.gorunum) { delete x.gorunum.yetkiDogrulanamadi; x.gorunum.sonuc = x.sonuc; }
      degisti = true;
    }
  }
  if (degisti) {
    window.localStorage.setItem(KUYRUK, JSON.stringify(liste));
    kuyrukDurumunuBildir();
  }
  return sayi;
}
