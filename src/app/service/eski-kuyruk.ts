import { Injectable } from '@angular/core';
import axios from 'axios';
import { KantarConfig } from '../helper/kantar-config';
import { AppNetworkStatus } from '../network-status';
import { gecmisEkle, KaliciRet, kaliciRetBilgisi, kuyrukDurumunuBildir } from './kuyruk-durumu';

/**
 * GEÇİCİ GEÇİŞ KODU — sunucudaki eski (Legacy) kantar uçları kaldırılınca bu dosya ve çağrıları silinir.
 *
 * Önceki KantarCore sürümünün çevrimdışı kuyruğu ("offlineRequests") { url, data, type } kayıtları tutar: eski uç adresleri ve
 * eski tamsayı kimlikli gövdeler. Bu kayıtlar yeni sözleşmeye (api/kantar-core/v1) çevrilemez; kaybolmamaları için girişte,
 * yeni (JWT) oturum açılmadan ÖNCE sunucudaki eski uçlara önceki sürümün yaptığı gibi gönderilir:
 *  - eski giriş: POST {serviceUrl}/User/CheckUser (form: grant_type, username, password, IsMobile=false) → opak belirteç.
 *    Önceki sürüm IsMobile=true gönderirdi. DİKKAT (B1, PROVA'da gözlendi): eski giriş sunucuda sp_Login'i çalıştırır ve bu
 *    yordam kullanıcının yeni açılan oturum dışındaki BÜTÜN Tokens satırlarını siler; oturum grubuna bakmaz. Yani bu adım
 *    kullanıcının açık mobil, kantar ve web oturumlarını kapatır (IsMobile değeri bunu değiştirmez). sp_Login ve Web/Legacy
 *    davranışı değiştirilmez (2026-12-23 kullanıcı kararı); bu yüzden:
 *      · otomatik deneme uygulama oturumu başına (uygulama açık kaldıkça; çıkış / yeniden giriş dahil) EN ÇOK BİR KEZ yapılır;
 *        "bir kez" eski girişin başarılı olmasıyla sayılır (yanlış parola ya da bağlantı hatası hakkı tüketmez);
 *      · sonraki denemeler yalnız operatörün açık isteğiyle (ana ekrandaki "Eski Kayıtları Gönder"; diğer oturumların
 *        kapanabileceği onaylatılır) bir sonraki girişte yapılır;
 *    ardından açılan yeni kantar oturumu bu geçici eski oturumdan bağımsızdır (eski oturum yeni girişle kapanır);
 *  - her kayıt sırayla, aynı yöntem ve aynı gövdeyle (form-urlencoded; önceki istemcinin axios varsayılanı), adresin "/api/"
 *    sonrası bugünkü sunucu adresine eklenerek, "Authorization: Bearer {belirteç}" ile gönderilir;
 *  - yalnız 200 yanıtında kayıt kuyruktan çıkar (önceki sürümün kuralı; sunucu çevrimdışı yeniden gönderimi tanırsa önceki fişi
 *    200 ile döner). Ret ve hata yanıtında kayıt sunucu mesajıyla kuyrukta kalır; bağlantı, oturum (401) ya da hız
 *    sınırı (429) hatasında gönderim durur. Kayıt hiçbir durumda otomatik silinmez.
 *  - KK-GUID-1 (2026-12-24): sonucu belirsiz kayıt (istek gitti ama yanıt alınamadı, 5xx ya da 200 dışı başarı yanıtı; sunucuda
 *    işlenmiş olabilir) "eskiBelirsiz" işaretlenir ve bir daha ne otomatik ne de toplu "Eski Kayıtları Gönder" ile gönderilir;
 *    kuyrukta mesajıyla kalır (silinmez). 401 / 429 ve 4xx ret belirsiz değildir (sunucu işlemedi).
 * Eski masaüstü girişi açık yeni kantar oturumunu kapattığı için (aynı oturum grubu) boşaltma her zaman yeni girişten önce
 * yapılır. Belirteç yalnız bellektedir; kaydedilmez, loga yazılmaz.
 */
export interface EskiKuyrukSonucu {
  /** Gönderilip kuyruktan çıkan kayıt sayısı. */
  gonderilen: number;
  /** Kuyrukta kalan önceki sürüm kaydı sayısı. */
  kalan: number;
  /** Eski giriş ya da bağlantı hatası (kayıt bazlı retler kaydın kendisinde). */
  hata?: string;
}

const KUYRUK = 'offlineRequests';
/**
 * Uygulama oturumu bayrakları (sessionStorage: pencere kapanınca silinir, çıkış / yeniden giriş ve sayfa yenilemesinde kalır).
 * OTOMATIK: bu uygulama oturumunda eski giriş bir kez başarıyla yapıldı. ELLE: operatör sonraki girişte gönderimi istedi.
 */
const OTOMATIK_DENENDI = 'kc_eskiKuyrukOtomatikDenendi';
const ELLE_ISTENDI = 'kc_eskiKuyrukElleIstendi';

/** Girişte yapılacak eski kuyruk denemesi: otomatik (uygulama oturumunda ilk), elle (operatör istedi) ya da yok. */
export type EskiKuyrukDenemesi = 'otomatik' | 'elle' | null;

@Injectable({ providedIn: 'root' })
export class EskiKuyruk {
  /** Önceki istemcinin istek biçimi (aynı başlıklar; nesne gövde form-urlencoded gönderilir). */
  private readonly http = axios.create({
    headers: {
      'X-Custom-Header': 'foobar',
      'Content-type': 'application/x-www-form-urlencoded; charset=utf-8',
      Accept: 'application/json; charset=utf-8',
    },
  });
  private calisiyor: Promise<EskiKuyrukSonucu> | null = null;

  static readonly BELIRSIZ = 'Sonuç belirsiz: sunucuda işlenmiş olabilir; otomatik gönderilmez.';

  /**
   * İstek gitti ama sonucu bilinmiyor mu: yanıt yok (bağlantı koptu / zaman aşımı) ya da 5xx. Bağlantı kurulamadan düşen istek de
   * yanıtsızdır ve ayırt edilemez; güvenli taraf belirsiz saymaktır. 401 / 429 ve 4xx sunucunun işlemediği yanıtlardır.
   */
  static belirsizMi(err: any): boolean {
    const status = err?.response?.status;
    return !err?.response || (typeof status === 'number' && status >= 500);
  }

  constructor(private kantarConfig: KantarConfig) { }

  /** Önceki sürümün kaydı mı (yeni kayıtlar v: 2 taşır). */
  static eskiMi(kayit: any): boolean {
    return !!kayit && kayit.v !== 2;
  }

  private kuyruk(): any[] {
    try {
      const l = JSON.parse(window.localStorage.getItem(KUYRUK));
      return Array.isArray(l) ? l : [];
    } catch {
      return [];
    }
  }

  /** Kuyruktaki önceki sürüm kaydı sayısı. */
  sayi(): number {
    return this.kuyruk().filter(EskiKuyruk.eskiMi).length;
  }

  /** Gönderilebilecek önceki sürüm kaydı sayısı (sonucu belirsiz olanlar hariç, KK-GUID-1). */
  gonderilebilir(): number {
    return this.kuyruk().filter((x) => EskiKuyruk.eskiMi(x) && !x.eskiBelirsiz).length;
  }

  /**
   * Bu girişte eski kuyruk gönderilecek mi (B1: otomatik uygulama oturumu başına bir kez; sonrası yalnız operatör isteğiyle).
   * Yalnız belirsiz kayıt kaldıysa eski giriş (diğer oturumları kapatan sp_Login) yapılmaz.
   */
  girisDenemesi(): EskiKuyrukDenemesi {
    if (this.gonderilebilir() === 0) return null;
    if (EskiKuyruk.bayrak(ELLE_ISTENDI)) return 'elle';
    return EskiKuyruk.bayrak(OTOMATIK_DENENDI) ? null : 'otomatik';
  }

  /** Operatör (diğer oturumların kapanabileceğini onaylayarak) bir sonraki girişte gönderimi istedi. */
  elleGonderimIste() {
    EskiKuyruk.bayrak(ELLE_ISTENDI, true);
  }

  /** Operatör isteği bekliyor mu (giriş ekranında bilgi için). */
  elleIstendi(): boolean {
    return EskiKuyruk.bayrak(ELLE_ISTENDI);
  }

  private static bayrak(anahtar: string, deger?: boolean): boolean {
    try {
      if (deger === true) window.sessionStorage.setItem(anahtar, '1');
      else if (deger === false) window.sessionStorage.removeItem(anahtar);
      return window.sessionStorage.getItem(anahtar) === '1';
    } catch {
      // Bayrak okunamıyorsa deneme yapılmış sayılır (oturum silen eski girişi tekrarlamamak için).
      return anahtar === OTOMATIK_DENENDI;
    }
  }

  /**
   * Önceki sürüm kayıtlarını eski uçlara gönderir (girişte, yeni oturumdan önce). Çevrimdışıyken ya da kayıt yoksa bir şey
   * yapılmaz. Aynı anda tek çalışma. Çağıran girisDenemesi() ile denemenin yapılıp yapılmayacağına karar verir.
   */
  bosalt(kullaniciAdi: string, parola: string): Promise<EskiKuyrukSonucu> {
    if (this.calisiyor) return this.calisiyor;
    this.calisiyor = this.calistir(kullaniciAdi, parola).finally(() => (this.calisiyor = null));
    return this.calisiyor;
  }

  private async calistir(kullaniciAdi: string, parola: string): Promise<EskiKuyrukSonucu> {
    // Sonucu belirsiz önceki sürüm kaydı yeniden gönderilmez (KK-GUID-1); kuyrukta kalır, kalan sayısına girer.
    const eskiler = this.kuyruk().filter((x) => EskiKuyruk.eskiMi(x) && !x.eskiBelirsiz);
    if (eskiler.length === 0 || AppNetworkStatus.isOffline) return { gonderilen: 0, kalan: this.sayi() };

    const kok = String(this.kantarConfig.serviceUrl ?? '').replace(/\/+$/, '');
    let belirtec: string;
    try {
      const form = new URLSearchParams();
      form.append('grant_type', 'password');
      form.append('username', kullaniciAdi);
      form.append('password', parola);
      form.append('IsMobile', 'false');
      const resp = await this.http.post(`${kok}/User/CheckUser`, form);
      belirtec = resp?.data?.authtoken;
    } catch (err) {
      return { gonderilen: 0, kalan: eskiler.length, hata: `Önceki sürüm girişi yapılamadı: ${EskiKuyruk.mesaj(err)}` };
    }
    if (!belirtec || belirtec === 'null') return { gonderilen: 0, kalan: eskiler.length, hata: 'Önceki sürüm girişi yapılamadı.' };
    // Eski giriş başarılı: sunucu kullanıcının diğer oturumlarını kapatmış olabilir (sp_Login, B1). Otomatik hak bu uygulama
    // oturumunda tükenir; operatör isteği karşılanmıştır.
    EskiKuyruk.bayrak(OTOMATIK_DENENDI, true);
    EskiKuyruk.bayrak(ELLE_ISTENDI, false);

    let gonderilen = 0;
    let hata: string | undefined;
    for (const kayit of eskiler) {
      const anahtar = JSON.stringify(kayit);
      const adres = EskiKuyruk.adres(kok, kayit?.url);
      const yontem = kayit?.type === 'PUT' ? 'put' : kayit?.type === 'POST' ? 'post' : null;
      if (!adres || !yontem) {
        this.guncelle(anahtar, null, 'Önceki sürüm kaydı çözülemedi (adres / yöntem yok).');
        continue;
      }
      try {
        const resp = await this.http.request({ method: yontem, url: adres, data: kayit.data, headers: { Authorization: `Bearer ${belirtec}` } });
        if (resp.status === 200) {
          this.guncelle(anahtar, 'sil');
          gonderilen++;
        } else {
          // 200 dışı başarı yanıtı: sunucuda işlenmiş olabilir.
          this.guncelle(anahtar, null, `Sunucu yanıtı: ${resp.status}. ${EskiKuyruk.BELIRSIZ}`, null, resp.status, true);
        }
      } catch (err) {
        const status = err?.response?.status;
        const belirsiz = EskiKuyruk.belirsizMi(err);
        // İG-K18: sunucunun kendi mesajıyla verdiği kalıcı iş kuralı reddi (eski uçlar: 400 + metin gövde) kayda işaretlenir.
        this.guncelle(anahtar, null, belirsiz ? `${EskiKuyruk.mesaj(err)} ${EskiKuyruk.BELIRSIZ}` : EskiKuyruk.mesaj(err),
          kaliciRetBilgisi(status, EskiKuyruk.sunucuMesaji(err)), status ?? null, belirsiz);
        if (!err?.response || status === 401 || status === 429) {
          hata = !err?.response
            ? 'Sunucuya ulaşılamadı; önceki sürüm kayıtlarının gönderimi durdu.'
            : status === 429 ? 'Çok fazla istek; önceki sürüm kayıtlarının gönderimi durdu.' : 'Önceki sürüm oturumu sona erdi; gönderim durdu.';
          break;
        }
      }
    }
    return { gonderilen, kalan: this.sayi(), hata };
  }

  /**
   * Kaydı kuyrukta bulur (içerikle; yeni kayıtların sırası korunur) ve siler ya da sonuç mesajını yazar. Kalıcı ret işareti
   * (kaliciRet, İG-K18) kaydın üst düzeyindedir (gönderilen "data" gövdesine girmez); başka her sonuçta kaldırılır.
   */
  private guncelle(anahtar: string, islem: 'sil' | null, mesaj?: string, kaliciRet: KaliciRet | null = null, durum: number | null = null,
    belirsiz = false) {
    const liste = this.kuyruk();
    const i = liste.findIndex((x) => EskiKuyruk.eskiMi(x) && JSON.stringify(x) === anahtar);
    if (i < 0) return;
    if (islem === 'sil') liste.splice(i, 1);
    else {
      if (mesaj) {
        if (liste[i].data && typeof liste[i].data === 'object') liste[i].data.sonuc = mesaj;
        else liste[i].sonuc = mesaj;
      }
      if (kaliciRet) liste[i].kaliciRet = kaliciRet;
      else delete liste[i].kaliciRet;
      // KK-GUID-1: işaret kaydın üst düzeyindedir (gönderilen "data" gövdesine girmez) ve geri alınmaz.
      if (belirsiz) liste[i].eskiBelirsiz = true;
      // İG-K26: deneme geçmişi (kaydın üst düzeyinde; gönderilen "data" gövdesine girmez).
      gecmisEkle(liste[i], durum, mesaj);
    }
    window.localStorage.setItem(KUYRUK, JSON.stringify(liste));
    kuyrukDurumunuBildir();
  }

  /** Saklanan mutlak adresin "/api/" sonrası bugünkü sunucu köküne eklenir (sunucu adresi değişmiş olabilir). */
  static adres(kok: string, url: any): string | null {
    if (typeof url !== 'string') return null;
    const i = url.toLowerCase().indexOf('/api/');
    return i < 0 ? null : `${kok}/${url.substring(i + 5)}`;
  }

  /** Sunucunun kendi hata metni (metin gövde ya da mesaj alanı); yoksa null. */
  private static sunucuMesaji(err: any): string | null {
    const d = err?.response?.data;
    if (typeof d === 'string' && d.trim()) return d.length > 300 ? d.substring(0, 300) : d;
    if (d && typeof d === 'object') {
      const m = d.errorMessage ?? d.Message ?? d.message ?? d.error_description;
      if (typeof m === 'string' && m.trim()) return m;
    }
    return null;
  }

  private static mesaj(err: any): string {
    const d = err?.response?.data;
    if (typeof d === 'string' && d) return d.length > 300 ? d.substring(0, 300) : d;
    if (d && typeof d === 'object') {
      const m = d.errorMessage ?? d.Message ?? d.message ?? d.error_description;
      if (typeof m === 'string' && m) return m;
    }
    return err?.response ? `Sunucu hatası (${err.response.status}).` : 'Sunucuya ulaşılamadı.';
  }
}
