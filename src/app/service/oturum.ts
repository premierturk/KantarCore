// Kantar oturumu (HYBSCORE api/kantar-core/v1, İG-K2 / İG-K3): JWT belirteci ve oturum bilgisi.
// Oturum yalnız bu anahtarda tutulur; çevrimdışı kuyruk ("offlineRequests") ve liste önbellekleri oturumdan bağımsızdır,
// oturum kapanınca silinmez.

export interface KantarOturum {
  belirtec: string;
  bitisZamani: string;
  kullaniciId: string;
  kullaniciAdi: string;
  adSoyad: string;
  roller: string[];
  firmaId?: string;
  depolamaAlanId?: string;
  ilceBelediyeId?: string;
  /** İstemcinin oturumu aldığı an (yenileme zamanını hesaplamak için). */
  alindi?: string;
  /**
   * İG-K23: istemcinin bu girişe verdiği yerel kimlik (her yeni girişte yenilenir, belirteç yenilemesinde korunur). Kuyruk kaydı
   * aynı girişte oluşturulduysa yeniden doğrulama gerekmez; yeniden girişten sonra kullanıcı ve saha yetkisi doğrulanır.
   */
  oturumNo?: string;
}

const ANAHTAR = 'kantarOturum';

export class Oturum {
  static get(): KantarOturum | null {
    try {
      const s = window.localStorage.getItem(ANAHTAR);
      if (!s) return null;
      const o = JSON.parse(s);
      return o && o.belirtec ? o : null;
    } catch {
      return null;
    }
  }

  /** yenileme: oturum/yenile yanıtı (aynı giriş; aynı kullanıcıysa yerel giriş kimliği korunur). */
  static kaydet(oturum: KantarOturum, yenileme = false) {
    const onceki = yenileme ? Oturum.get() : null;
    oturum.oturumNo = onceki?.oturumNo && onceki.kullaniciId === oturum.kullaniciId
      ? onceki.oturumNo
      : `${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 10)}`;
    oturum.alindi = new Date().toISOString();
    window.localStorage.setItem(ANAHTAR, JSON.stringify(oturum));
  }

  static temizle() {
    window.localStorage.removeItem(ANAHTAR);
  }

  static belirtec(): string | null {
    return Oturum.get()?.belirtec ?? null;
  }

  static suresiDoldu(o: KantarOturum | null = Oturum.get()): boolean {
    if (!o) return true;
    const bitis = Date.parse(o.bitisZamani);
    return isNaN(bitis) || bitis <= Date.now();
  }

  /** Oturum süresinin yarısı geçtiyse yenilenir (uzun vardiya; süre kuralı sunucudadır). */
  static yenilenmeli(o: KantarOturum | null = Oturum.get()): boolean {
    if (!o || Oturum.suresiDoldu(o)) return false;
    const bitis = Date.parse(o.bitisZamani);
    const alindi = Date.parse(o.alindi ?? '') || Date.now();
    return Date.now() >= alindi + (bitis - alindi) / 2;
  }
}
