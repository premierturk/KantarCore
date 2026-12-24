import { Injectable } from '@angular/core';
import httpClient from '../service/http-client';
import { DialogService } from '@progress/kendo-angular-dialog';
import * as Notiflix from 'node_modules/notiflix/dist/notiflix-3.2.6.min.js';
import { Router } from '@angular/router';
import { AppNetworkStatus } from '../network-status';
import * as moment from 'moment';
import { KantarConfig, VARSAYILAN_LOGO } from '../helper/kantar-config';
import { Oturum } from './oturum';
import { KANTAR_API_YOLU, aracGorunumu, atikCinsiGorunumu, ayniKimlik, guidMi, kimlik, raporSatiriGorunumu } from './kantar-sozlesme';
import {
  beklemede, hizSiniriBeklemesi, kaliciRetBilgisi, kuyrukBeklemesiYaz, kuyrukDurumunuBildir, KuyrukKaynagi, kuyrukYetkisi,
  otomatikGonderilebilir, gecmisEkle, KuyrukGecmisi,
} from './kuyruk-durumu';

/** HYBSCORE api/kantar-core/v1 çağrısının sonucu. data: yanıt zarfındaki "model" (204'te null). */
export interface ApiSonuc<T = any> {
  success: boolean;
  data?: T;
  status?: number;
  mesaj?: string;
  /** Sunucuya ulaşılamadı (yanıt yok). */
  ag?: boolean;
  /** Döküm çevrimdışı kuyruğa alındı. */
  cevrimdisi?: boolean;
  /** Döküm "sonucu belirsiz" olarak kuyruğa alındı (sunucuda oluşmuş olabilir; otomatik gönderilmez). */
  belirsiz?: boolean;
  /** Döküm sunucuya gönderilemedi ve yerel kuyruğa da yazılamadı: form temizlenmez. */
  kuyrukHatasi?: boolean;
  /** İstemci zaman aşımı (istek gönderilmiş olabilir). */
  zamanAsimi?: boolean;
  /** Sunucunun kendi hata mesajı (yanıt zarfındaki errorMessage ya da metin gövde); yoksa boş. */
  sunucuMesaji?: string;
  /** 429 yanıtının Retry-After başlığı (okunabiliyorsa; tarayıcı CORS kuralı başlığı gizleyebilir). */
  retryAfter?: string;
  /** İG-K23: kuyruk kaydı gönderilmedi; bu oturumda kullanıcı / saha yetkisi doğrulanamadı. */
  yetkiDogrulanamadi?: boolean;
  /** İG-K23: kuyruk kaydı gönderilmedi; hız sınırı (429) beklemesi sürüyor. */
  ertelendi?: boolean;
  /**
   * İG-K24: döküm 429 ile kuyruğa alındı; sunucu onayı yok. Fiş basılmaz, bariyer açılmaz (normal çevrimdışı kayıttan farkı budur:
   * çevrimdışı kayıtta istek hiç gönderilemedi ve eski çevrimdışı akış sürer).
   */
  sunucuOnayiYok?: boolean;
}

/**
 * 5b (2026-12-23 kullanıcı kararı): POST dokum'un yanıtsız hatası. Chromium ağ hatası nedeni (net::ERR_*) isteğin sunucuya hiç
 * ulaşmadığını kesin gösteriyorsa "gönderilmedi" (normal kuyruk, otomatik yeniden gönderim); zaman aşımı, bağlantı kopması, boş
 * yanıt, 5xx ve nedeni bilinmeyen her hata "belirsiz" (kesin mükerrerlik koruması CG-IST-1 olmadan otomatik gönderilmez);
 * iş kuralı / yetki retleri kuyruğa alınmaz.
 */
export type DokumHataTuru = 'ret' | 'gonderilmedi' | 'belirsiz';

/** İsteğin gönderilmediği kesin olan Chromium ağ hataları (bağlantı kurulamadı / ad çözülemedi / TLS el sıkışması). */
const GONDERILMEDI_HATALARI = /^net::ERR_(CONNECTION_REFUSED|CONNECTION_TIMED_OUT|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|ADDRESS_UNREACHABLE|ADDRESS_INVALID|INTERNET_DISCONNECTED|PROXY_CONNECTION_FAILED|CERT_[A-Z_]+)$/;

/**
 * POST dokum istemci zaman aşımı (İG-K23: 45 sn, yapılandırılabilir). Kantar ayarlarındaki "dokumZamanAsimiSn" (Ayarlar >
 * Genel) EN_AZ–EN_COK saniye aralığına sıkıştırılır; boş ya da geçersizse varsayılan. Yanıtsız kalan istek "belirsiz" sayılır;
 * diğer uçlarda zaman aşımı yoktur.
 */
export const DOKUM_ZAMAN_ASIMI_VARSAYILAN_SN = 45;
export const DOKUM_ZAMAN_ASIMI_EN_AZ_SN = 15;
export const DOKUM_ZAMAN_ASIMI_EN_COK_SN = 180;

/** Sonucu belirsiz kaydın satırında ve ızgarada gösterilen açıklama. */
export const BELIRSIZ_SONUC = 'Sonucu belirsiz: kayıt sunucuda oluşmuş olabilir. Otomatik gönderilmez; kaydı seçip "Kontrol Et" ile doğrulayınız.';

export interface IstekSecenekleri {
  govde?: any;
  params?: any;
  /** Hata bildirimi gösterilmez (arka plan çağrıları). */
  sessiz?: boolean;
  /** Başarıda "Başarılı" bildirimi. */
  basariMesaji?: boolean;
  /** İç kullanım: 401 sonrası tek yeniden deneme yapıldı. */
  yenidenDenendi?: boolean;
  /** İstemci zaman aşımı (ms); verilmezse yok. */
  zamanAsimi?: number;
}

/**
 * Çevrimdışı kuyruk kaydı (yeni sürüm). Önceki sürümün kayıtları { url, data, type } biçimindedir; yeni sözleşmeyle gönderilmez,
 * girişte eski uçlara gönderilir (geçici: EskiKuyruk).
 */
export interface CevrimdisiIstek {
  v: 2;
  yontem: 'POST' | 'PUT';
  yol: string;
  govde: any;
  /** Izgarada gösterilen satır (döküm); dara kaydında yok. */
  gorunum?: any;
  sonuc?: string;
  /** Yerel kayıt kimliği (gövdenin dışında; gövde değişmeden gönderilir). Önceki v2 kayıtlarında yok. */
  kid?: string;
  /** Sonucu belirsiz döküm (5b): otomatik gönderilmez, operatör kontrol eder. */
  belirsiz?: boolean;
  /** İG-K23: kaydı oluşturan oturum (kullanıcı, giriş, alan); yeniden girişten sonra gönderim yetkisi buna göre doğrulanır. */
  kaynak?: KuyrukKaynagi;
  /** İG-K23: kayıt anındaki alan bilgisi (mutabakat: kantarlı mı, seçilen sahanın adı). Bilinmiyorsa null. */
  alan?: { kantarli: boolean | null; sahaAdi: string | null };
  /** İG-K23: 429 sonrası en erken yeniden deneme zamanı (ISO) ve 429 deneme sayısı. */
  sonrakiDeneme?: string;
  hizSiniriDeneme?: number;
  /** İG-K26: gönderim denemelerinin geçmişi (en yeni sonda, en çok 20); arşive kayıtla birlikte girer. */
  gecmis?: KuyrukGecmisi[];
}

const KUYRUK = 'offlineRequests';
const ONBELLEK = 'kc_';
const ANONIM_UCLAR = /^(oturum\/(giris|captcha|captcha-gerekli|sms-dogrula|sms-yeniden)|saglik|belediye)$/;

/** GET belediye (anonim): belediye görünümü ve kantar yetenekleri (il kimliği yok). */
export interface KantarBelediye {
  belediyeAdi: string | null;
  /** Sunucu köküne göreli logo yolu; tanımsızsa null (paketteki varsayılan logo). */
  logoYolu: string | null;
  /** Ceza / inşaat atığı (İ.ATK) yeteneği. */
  kantarCezaVeInsaatAtigi: boolean;
  /** "Dara Güncelle" düğmesi gösterilir mi (belediyeye özel sunucu yeteneği). */
  daraGuncellemeAcik?: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class DataSource {
  router: Router;
  public loading: boolean;
  private yenileme: Promise<void> | null = null;

  constructor(private dialogService: DialogService, private rout: Router, private kantarConfig: KantarConfig) {
    this.router = rout;
    Notiflix.Notify.init({
      showOnlyTheLastOne: true,
    });
    // Uzun vardiya (İG-K3): oturum süresinin yarısı geçince çevrimiçiyken yenilenir.
    setInterval(() => this.oturumYenilemeKontrol(), 60000);
  }

  // ---------------------------------------------------------------- temel istek

  private apiKok(): string {
    return `${this.kantarConfig.serviceUrl}/${KANTAR_API_YOLU}`;
  }

  async istek<T = any>(yontem: 'get' | 'post' | 'put', yol: string, s: IstekSecenekleri = {}): Promise<ApiSonuc<T>> {
    // Anonim uçlara (giriş adımları, sağlık) eski / süresi dolmuş belirteç gönderilmez.
    const anonim = ANONIM_UCLAR.test(yol);
    const belirtec = anonim ? null : Oturum.belirtec();
    try {
      const resp = await httpClient.request({
        method: yontem,
        url: `${this.apiKok()}/${yol}`,
        data: s.govde,
        params: s.params,
        headers: belirtec ? { Authorization: `Bearer ${belirtec}` } : {},
        ...(s.zamanAsimi ? { timeout: s.zamanAsimi } : {}),
      });
      AppNetworkStatus.apiSonucu(true);
      const govde = resp.data;
      const model = resp.status === 204 ? null : govde && typeof govde === 'object' && 'model' in govde ? govde.model : govde;
      if (s.basariMesaji) Notiflix.Notify.success('Başarılı');
      return { success: true, data: model, status: resp.status };
    } catch (err) {
      const status = err?.response?.status;
      if (status === 401 && belirtec && !s.yenidenDenendi) {
        // Oturum yenilenirken eski belirteçle giden istek: yeni belirteçle bir kez yeniden denenir.
        if (this.yenileme) await this.yenileme.catch(() => { });
        const guncel = Oturum.belirtec();
        if (guncel && guncel !== belirtec) return this.istek<T>(yontem, yol, { ...s, yenidenDenendi: true });
      }
      return this.hataIsle(err, s, belirtec);
    }
  }

  private hataIsle(err: any, s: IstekSecenekleri, belirtec: string | null): ApiSonuc {
    const status = err?.response?.status;
    // İG-K35: API erişilebilirliği (yanıt yok ya da vekil sunucu uygulamaya ulaşamadı → erişilemez).
    AppNetworkStatus.apiSonucu(!!err?.response && ![502, 503, 504].includes(status));
    const data = err?.response?.data;
    const sunucuMesaji = data && typeof data === 'object' && typeof data.errorMessage === 'string' && data.errorMessage
      ? data.errorMessage
      : typeof data === 'string' && data.length < 300 ? data : null;
    let mesaj: string;
    if (!err?.response) {
      mesaj = 'Sunucuya ulaşılamadı.';
    } else if (status === 401) {
      mesaj = 'Oturumunuz sona erdi. Lütfen tekrar giriş yapınız.';
      if (belirtec && Oturum.belirtec() === belirtec) this.oturumuSonlandir();
      Notiflix.Notify.failure(mesaj);
      return { success: false, status, mesaj };
    } else if (status === 403) {
      mesaj = sunucuMesaji || 'Bu işlem için yetkiniz bulunmamaktadır.';
    } else if (status === 429) {
      mesaj = 'Çok fazla istek gönderildi. Lütfen biraz sonra tekrar deneyiniz.';
    } else if (status === 400) {
      mesaj = sunucuMesaji || 'İşlem yapılamadı.';
    } else if (status === 404) {
      mesaj = 'İstenen işlem sunucuda bulunamadı.';
    } else {
      mesaj = sunucuMesaji || `Sunucu hatası (${status}).`;
    }
    if (!s.sessiz) Notiflix.Notify.failure(mesaj);
    const retryAfter = status === 429 ? err?.response?.headers?.['retry-after'] : undefined;
    return {
      success: false, status, mesaj, ag: !err?.response, zamanAsimi: !err?.response && err?.code === 'ECONNABORTED',
      sunucuMesaji: sunucuMesaji ?? undefined, ...(retryAfter ? { retryAfter: String(retryAfter) } : {}),
    };
  }

  get<T = any>(yol: string, params?: any, sessiz = false) {
    return this.istek<T>('get', yol, { params, sessiz });
  }

  post<T = any>(yol: string, govde: any, basariMesaji = true, sessiz = false) {
    return this.istek<T>('post', yol, { govde, basariMesaji, sessiz });
  }

  put<T = any>(yol: string, govde: any, basariMesaji = true, sessiz = false) {
    return this.istek<T>('put', yol, { govde, basariMesaji, sessiz });
  }

  // ---------------------------------------------------------------- oturum

  /** 401: oturum temizlenir ve giriş ekranına gidilir. Çevrimdışı kuyruk ve önbellekler korunur. */
  oturumuSonlandir() {
    Oturum.temizle();
    this.router.navigate(['giris']);
  }

  /**
   * İG-K27: oturumun yetkili depolama alanları (GET oturum/yetkili-alanlar, salt okunur) oturuma yazılır (aynı girişe bağlı;
   * yeni girişte yeniden alınır). Kuyruk kaydının yeniden girişten sonra gönderim yetkisi ve arşiv onayının veri kapsamı buna
   * göre doğrulanır. Alınamazsa (çevrimdışı, sunucu hatası) önceki bilgi kullanılmaz: oturumda yoksa yalnız oturumdaki sabit alan
   * ve tüm-alan rolleri doğrulanır. Başarıda alan kimlikleri döner, değilse null.
   */
  async yetkiliAlanlariYukle(): Promise<string[] | null> {
    const o = Oturum.get();
    if (!o?.belirtec || AppNetworkStatus.isOffline) return null;
    const r = await this.istek<any[]>('get', 'oturum/yetkili-alanlar', { sessiz: true });
    if (!r.success || !Array.isArray(r.data)) return null;
    const alanlar = r.data.map((x) => x?.depolamaAlanId).filter((x) => !!x).map(String);
    Oturum.yetkiliAlanlariYaz(o.oturumNo, alanlar);
    return alanlar;
  }

  oturumYenile(): Promise<void> {
    if (this.yenileme) return this.yenileme;
    this.yenileme = (async () => {
      const r = await this.istek('post', 'oturum/yenile', { sessiz: true, yenidenDenendi: true });
      if (r.success && r.data?.oturum) Oturum.kaydet(r.data.oturum, true);
    })().finally(() => (this.yenileme = null));
    return this.yenileme;
  }

  oturumYenilemeKontrol() {
    if (!AppNetworkStatus.isOffline && Oturum.yenilenmeli()) this.oturumYenile();
  }

  /** Yalnız bu oturumu kapatır (İG-K3b); sunucuya ulaşılamasa da yerel oturum temizlenir. */
  async cikis() {
    if (!AppNetworkStatus.isOffline && Oturum.belirtec())
      await this.istek('post', 'oturum/cikis', { sessiz: true, yenidenDenendi: true });
    Oturum.temizle();
  }

  // ---------------------------------------------------------------- belediye (anonim; il bağımsızlığı)

  private belediyeIstegi: Promise<KantarBelediye | null> | null = null;
  /** Yüklenemeyen logo adresi (bir kez varsayılana düşülür). */
  private hataliLogo: string | null = null;
  /** Ön yüklemesi süren ve yüklendiği doğrulanan belediye logosu adresleri (yüklenene kadar varsayılan logo gösterilir). */
  private denenenLogo: string | null = null;
  private yuklenenLogo: string | null = null;

  /** Son bilinen belediye görünümü (önbellekte; çevrimdışı açılışta da kullanılır). */
  belediye(): KantarBelediye | null {
    return this.onbellekOku<KantarBelediye>('belediye');
  }

  /**
   * Belediye görünümünü sunucudan yeniler ve saklar (giriş ekranı açılışı ve giriş sonrası; anonim uç giriş hız kovasını
   * kullandığı için periyodik senkrona alınmaz). Çevrimdışıyken ya da hata olursa saklanan değer döner.
   */
  belediyeYenile(): Promise<KantarBelediye | null> {
    if (AppNetworkStatus.isOffline) return Promise.resolve(this.belediye());
    if (this.belediyeIstegi) return this.belediyeIstegi;
    this.belediyeIstegi = (async () => {
      const r = await this.get<KantarBelediye>('belediye', undefined, true);
      if (r.success && r.data) {
        this.onbellekYaz('belediye', r.data);
        return r.data;
      }
      return this.belediye();
    })().finally(() => (this.belediyeIstegi = null));
    return this.belediyeIstegi;
  }

  /** Ceza / İ.ATK düğmeleri: belediye yeteneği (bilinmiyorsa gizli; uç yine sunucuda denetlenir). */
  cezaVeInsaatAtigi(): boolean {
    return this.belediye()?.kantarCezaVeInsaatAtigi === true;
  }

  /**
   * "Dara Güncelle" düğmesi: belediye yeteneği. Bilinmiyorsa (belediye bilgisi henüz alınmadı) gösterilir; sunucu varsayılanı
   * da gösterimdir.
   */
  daraGuncellemeAcik(): boolean {
    return this.belediye()?.daraGuncellemeAcik !== false;
  }

  /**
   * Belediye logosu: sunucudaki göreli yol yayın adresiyle ({url}/HYS.WebApi/). Ekran hiç boş kalmaz: görsel arka planda ön
   * yüklenir, yüklenene kadar paketteki varsayılan logo döner; yüklenince belediye logosuna geçilir. Yol tanımsız, sunucu
   * adresi yok ya da görsel yüklenemediyse varsayılan.
   */
  logoAdresi(): string {
    const yol = this.belediye()?.logoYolu;
    if (!yol || !this.kantarConfig.url) return VARSAYILAN_LOGO;
    const adres = `${String(this.kantarConfig.url).replace(/\/+$/, '')}/HYS.WebApi/${yol.replace(/^\/+/, '')}`;
    if (adres === this.hataliLogo) return VARSAYILAN_LOGO;
    if (adres === this.yuklenenLogo) return adres;
    if (adres !== this.denenenLogo) {
      this.denenenLogo = adres;
      const gorsel = new Image();
      gorsel.addEventListener('load', () => {
        if (this.denenenLogo === adres && gorsel.naturalWidth > 0) this.yuklenenLogo = adres;
        else this.logoYuklenemedi(adres);
      });
      gorsel.addEventListener('error', () => this.logoYuklenemedi(adres));
      gorsel.src = adres;
    }
    return VARSAYILAN_LOGO;
  }

  /** Logo görseli yüklenemedi: bu adres için varsayılan logoya düşülür. */
  logoYuklenemedi(adres: string) {
    if (adres && adres !== VARSAYILAN_LOGO) this.hataliLogo = adres;
  }

  // ---------------------------------------------------------------- kantar ayarları

  /**
   * Dökümün yapılacağı depolama alanı: ayarlardaki değer Guid ise o (yönetici / çok alanlı kullanıcı), değilse oturumdaki
   * kullanıcının alanı. Eski sürümün sayısal alan kimliği yeni sözleşmede geçersizdir.
   */
  depolamaAlanId(): string | null {
    const ayar = this.kantarConfig.depolamaAlanId;
    if (guidMi(ayar)) return kimlik(String(ayar).trim());
    return kimlik(Oturum.get()?.depolamaAlanId);
  }

  /** POST dokum zaman aşımı (ms; İG-K23): ayar EN_AZ–EN_COK saniyeye sıkıştırılır, boş / geçersizse 45 sn. */
  dokumZamanAsimi(): number {
    const ham = (this.kantarConfig as any).dokumZamanAsimiSn;
    const sn = ham === null || ham === undefined || ham === '' ? NaN : Number(ham);
    const gecerli = Number.isFinite(sn)
      ? Math.min(Math.max(Math.round(sn), DOKUM_ZAMAN_ASIMI_EN_AZ_SN), DOKUM_ZAMAN_ASIMI_EN_COK_SN)
      : DOKUM_ZAMAN_ASIMI_VARSAYILAN_SN;
    return gecerli * 1000;
  }

  // ---------------------------------------------------------------- önbellek ve senkron (İG-K7)

  onbellekOku<T = any>(anahtar: string): T | null {
    try {
      const s = window.localStorage.getItem(ONBELLEK + anahtar);
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  }

  onbellekYaz(anahtar: string, deger: any) {
    try {
      window.localStorage.setItem(ONBELLEK + anahtar, JSON.stringify(deger));
    } catch (e) {
      console.warn('Önbellek yazılamadı: ' + anahtar, e);
    }
  }

  /** Çevrimiçiyken sunucudan okur ve saklar; çevrimdışıyken ya da sunucuya ulaşılamazsa saklanan değeri döner. */
  async onbellekliGet<T = any>(yol: string, anahtar: string, params?: any): Promise<T | null> {
    if (AppNetworkStatus.isOffline) return this.onbellekOku<T>(anahtar);
    const r = await this.get<T>(yol, params);
    if (r.success) {
      this.onbellekYaz(anahtar, r.data);
      return r.data;
    }
    return r.ag ? this.onbellekOku<T>(anahtar) : null;
  }

  /**
   * Artımlı liste senkronu (İG-K7): önbellek yoksa ya da tam istenirse "sonrasi" gönderilmez (tam liste); sonra son yanıtın
   * "zaman" değeriyle değişenler eklenir / güncellenir, silinenler (silinen, pasifleşen, süresi dolan) çıkarılır.
   * tamYenile = true ise önbellekteki liste tamamen değiştirilir. Zaman yalnız başarılı yanıtta ilerler. Ham sözleşme satırları
   * saklanır.
   */
  async senkron(yol: string, anahtar: string, kimlikAlani: string, tam = false, sessiz = false): Promise<any[]> {
    const onbellek = this.onbellekOku<{ zaman: string; liste: any[] }>(anahtar);
    if (AppNetworkStatus.isOffline) return onbellek?.liste ?? [];
    const sonrasi = !tam && onbellek?.zaman ? onbellek.zaman : undefined;
    const r = await this.get<any>(yol, sonrasi ? { sonrasi } : undefined, sessiz);
    if (!r.success || !r.data) return onbellek?.liste ?? [];
    const m = r.data;
    let liste: any[];
    if (m.tamYenile || !onbellek || !sonrasi) {
      liste = m.degisenler ?? [];
    } else {
      const harita = new Map<string, any>();
      for (const x of onbellek.liste ?? []) harita.set(kimlik(x[kimlikAlani]), x);
      for (const x of m.degisenler ?? []) harita.set(kimlik(x[kimlikAlani]), x);
      for (const id of m.silinenler ?? []) harita.delete(kimlik(id));
      liste = Array.from(harita.values());
    }
    this.onbellekYaz(anahtar, { zaman: m.zaman, liste });
    return liste;
  }

  // ---------------------------------------------------------------- işlem logu (asıl işlemi engellemez)

  /** İşlem geçmişine yazar; sonucu beklenmez. Yazılamazsa uyarı verilir, asıl işlem etkilenmez. */
  islemLogu(metin: string, tur: string, referansId: string | null = null) {
    if (AppNetworkStatus.isOffline) return;
    this.istek('post', 'islem-logu', { govde: { referansId, metin, tur }, sessiz: true })
      .then((r) => {
        if (!r.success) {
          console.warn(`İşlem logu yazılamadı (${tur}): ${r.mesaj}`);
          Notiflix.Notify.warning(`İşlem kaydı sunucuya yazılamadı: ${r.mesaj}`);
        }
      })
      .catch((e) => console.warn('İşlem logu yazılamadı', e));
  }

  // ---------------------------------------------------------------- hız testi (İG-K8)

  /**
   * 10 MB indirir ve süreyi döner (yan etkisiz: önbelleğe yazmaz, ekran verisine dokunmaz). Hata olursa reddedilir.
   */
  async hizTesti(): Promise<number> {
    const belirtec = Oturum.belirtec();
    const bas = performance.now();
    await httpClient.get(`${this.apiKok()}/baglanti/hiz-testi`, {
      responseType: 'arraybuffer',
      headers: belirtec ? { Authorization: `Bearer ${belirtec}` } : {},
    });
    return (performance.now() - bas) / 1000;
  }

  // ---------------------------------------------------------------- döküm ve dara (çevrimdışı kuyruk)

  /**
   * Çevrimiçi: POST dokum. Çevrimdışı: kuyruğa alınır, fiş verisi yerel listelerden hazırlanır.
   * 5b: işletim sistemi çevrimiçiyken sunucuya ulaşılamazsa döküm kaybolmaz: isteğin gönderilmediği kesinse normal kuyruğa
   * (otomatik gönderim; sunucu aynı kaydı tanırsa önceki fişi döner), sonucu belirsizse "sonucu belirsiz" olarak kuyruğa alınır
   * (otomatik gönderilmez). İş kuralı / yetki reddi kuyruğa alınmaz, mesajı gösterilir. Kuyruğa yazılamazsa kuyrukHatasi döner
   * (form temizlenmez).
   */
  async dokumKaydet(govde: any, kamuFis: boolean, belgeNo: string): Promise<ApiSonuc> {
    // İG-K23: kaydın sahibi istekten önce alınır (401'de oturum temizlenir; kayıt yine bu kullanıcıya ait kalır).
    const kaynak = DataSource.kuyrukKaynagi(govde?.depolamaAlanId);
    if (AppNetworkStatus.isOffline) return this.cevrimdisiDokum(govde, kamuFis, belgeNo, kaynak);
    const baslangic = Date.now();
    const r = await this.istek('post', 'dokum', { govde, basariMesaji: true, sessiz: true, zamanAsimi: this.dokumZamanAsimi() });
    if (r.success) return r;
    if (r.status === 429) {
      // İG-K23 (5): hız sınırı kalıcı ret değildir; istek işlenmeden reddedildi → normal kuyruk, bekleme sonrası yeniden denenir.
      const bekleme = hizSiniriBeklemesi(r.retryAfter, 1);
      const sonraki = new Date(Date.now() + bekleme * 1000).toISOString();
      kuyrukBeklemesiYaz(sonraki);
      // İG-K24: sunucu onayı alınmadan fiş basılmaz, bariyer açılmaz (sunucuOnayiYok); kayıt kuyrukta korunur.
      return this.cevrimdisiDokum(govde, kamuFis, belgeNo, kaynak, 'gonderilmedi',
        `Sunucu yoğun (hız sınırı). Döküm yerel kuyruğa alındı; yaklaşık ${bekleme} sn sonra otomatik gönderilecek. `
        + 'Sunucu onayı olmadığı için fiş basılmadı ve bariyer açılmadı; kayıt gönderildikten sonra fiş listeden yazdırılabilir.',
        { sonrakiDeneme: sonraki, hizSiniriDeneme: 1, sonuc: `Hız sınırı (429): ${moment(sonraki).format('HH:mm:ss')} sonrası yeniden denenecek.`,
          sunucuOnayiYok: true });
    }
    const tur = await this.dokumHataTuru(r, baslangic);
    if (tur === 'ret') {
      // İş kuralı / yetki reddi (400, 403, 404, 409 …): mesaj gösterilir, kuyruğa alınmaz, bağlantı hatası sayılmaz.
      Notiflix.Notify.failure(r.mesaj);
      return r;
    }
    return this.cevrimdisiDokum(govde, kamuFis, belgeNo, kaynak, tur, r.status === 401
      ? 'Oturumunuz sona erdi. Döküm yerel kuyruğa alındı; aynı kullanıcıyla yeniden giriş yaptığınızda (kullanıcı ve saha yetkisi '
      + 'doğrulanınca) otomatik gönderilecek.' : undefined);
  }

  /** İG-K23: kuyruk kaydının sahibi (güncel oturum); oturum yoksa null (kayıt yetki doğrulanmadan gönderilmez). */
  private static kuyrukKaynagi(depolamaAlanId?: string | null): KuyrukKaynagi | null {
    const o = Oturum.get();
    if (!o?.kullaniciId) return null;
    return { kullaniciId: o.kullaniciId, kullaniciAdi: o.kullaniciAdi, oturumNo: o.oturumNo, depolamaAlanId: depolamaAlanId ?? null };
  }

  /**
   * İG-K23: kayıt anındaki alan bilgisi (yerel depolama alanı önbelleği): kantarlı mı ve seçilen sahanın adı. Önbellekteki alan
   * kaydın alanı değilse bilinmiyor (null) sayılır; mutabakat o durumda daha sıkı davranır.
   */
  private alanBilgisi(depolamaAlanId: string, sahaId: string | null): { kantarli: boolean | null; sahaAdi: string | null } {
    const a = this.onbellekOku<any>('depolamaAlani');
    if (!a || !ayniKimlik(a.depolamaAlanId, depolamaAlanId)) return { kantarli: null, sahaAdi: null };
    const saha = sahaId ? (a.sahalar ?? []).find((x: any) => ayniKimlik(x.sahaId, sahaId)) : null;
    return { kantarli: typeof a.kantarVarMi === 'boolean' ? a.kantarVarMi : null, sahaAdi: saha?.sahaAdi ?? null };
  }

  /** POST dokum hatasının sınıfı (5b). */
  private async dokumHataTuru(r: ApiSonuc, baslangic: number): Promise<DokumHataTuru> {
    if (r.status) {
      // 401: istek kimlik doğrulamada reddedildi (işlenmedi); oturum açılınca gönderilir.
      if (r.status === 401) return 'gonderilmedi';
      if (r.status === 408 || r.status >= 500) return 'belirsiz';
      return 'ret';
    }
    if (r.zamanAsimi) return 'belirsiz';
    const neden = await this.dokumAgHatasi(baslangic);
    return neden && GONDERILMEDI_HATALARI.test(neden) ? 'gonderilmedi' : 'belirsiz';
  }

  /**
   * POST dokum'un Chromium ağ hatası nedeni (ana süreç webRequest.onErrorOccurred, "dokum-ag-hatasi"). XHR yalnız "Network
   * Error" verir; neden bilinemezse null (belirsiz sayılır).
   */
  private async dokumAgHatasi(baslangic: number): Promise<string | null> {
    const ipc = (window as any).ipcRenderer;
    if (!ipc?.invoke) return null;
    for (let i = 0; i < 10; i++) {
      try {
        const neden = await ipc.invoke('dokum-ag-hatasi', baslangic);
        if (typeof neden === 'string' && neden) return neden;
      } catch {
        return null;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  }

  /** Çevrimiçi: PUT arac/{id}/dara. Çevrimdışı: kuyruğa alınır, önbellekteki aracın darası güncellenir. */
  async daraKaydet(aracId: string, govde: any): Promise<ApiSonuc> {
    const yol = `arac/${aracId}/dara`;
    if (!AppNetworkStatus.isOffline) return this.put(yol, govde);
    const kaynak = DataSource.kuyrukKaynagi();
    this.kuyrugaEkle({ v: 2, kid: DataSource.yeniKid(), yontem: 'PUT', yol, govde, sonuc: 'Sunucuya Gönderilemedi', ...(kaynak ? { kaynak } : {}) });
    const onbellek = this.onbellekOku<{ zaman: string; liste: any[] }>('arac');
    const arac = onbellek?.liste?.find((a) => ayniKimlik(a.aracId, aracId));
    if (arac) {
      arac.dara = govde.dara;
      this.onbellekYaz('arac', onbellek);
    }
    Notiflix.Notify.success('Başarılı');
    return { success: true, data: null, cevrimdisi: true };
  }

  kuyruk(): any[] {
    try {
      return JSON.parse(window.localStorage.getItem(KUYRUK)) ?? [];
    } catch {
      return [];
    }
  }

  kuyrukYaz(liste: any[]) {
    window.localStorage.setItem(KUYRUK, JSON.stringify(liste));
    kuyrukDurumunuBildir();
  }

  private static yeniKid(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 10)}`;
  }

  /** Kaydı kuyruğa yazar ve geri okuyarak doğrular; yazılamazsa false. */
  private kuyrugaEkle(kayit: CevrimdisiIstek): boolean {
    try {
      const liste = this.kuyruk();
      liste.push(kayit);
      this.kuyrukYaz(liste);
      return this.kuyruk().some((x) => x && x.v === 2 && x.kid === kayit.kid);
    } catch (e) {
      console.warn('Çevrimdışı kuyruğa yazılamadı', e);
      return false;
    }
  }

  /** v2 kaydını güncel kuyrukta bulur (yerel kimlikle; kimliksiz eski v2 kaydında içerikle). */
  private kuyrukSirasi(liste: any[], kayit: any): number {
    if (kayit?.kid) return liste.findIndex((x) => x && x.v === 2 && x.kid === kayit.kid);
    const anahtar = JSON.stringify(kayit);
    return liste.findIndex((x) => x && x.v === 2 && JSON.stringify(x) === anahtar);
  }

  /**
   * Gönderim sonucunu güncel kuyruğa uygular (başka akış kuyruğu bu arada değiştirmiş olabilir): başarıda kayıt çıkar,
   * hatada sonuç mesajı yazılır. Kayıt bulunamazsa bir şey yapılmaz.
   * sonuc: gönderimin sonucu; kalıcı iş kuralı reddiyse kayda arşivlenebilirlik işareti (kaliciRet, İG-K18) yazılır, başka her
   * sonuçta kaldırılır. Sonucu belirsiz kayıtta işaret yalnız mutabakat "bulunamadı" sonrasındaki açık yeniden gönderimde yazılır.
   */
  kuyrukSonucuYaz(kayit: any, basarili: boolean, mesaj?: string, sunucuYaniti = false, sonuc?: ApiSonuc) {
    const liste = this.kuyruk();
    const i = this.kuyrukSirasi(liste, kayit);
    if (i < 0) return;
    if (basarili) liste.splice(i, 1);
    else {
      if (sonuc?.status === 429) {
        // İG-K23 (5): hız sınırı; kayıt normal bekler, bekleme sonrası sunucu dönüş yoklaması da yeniden dener.
        const deneme = (Number(liste[i].hizSiniriDeneme) || 0) + 1;
        const sonraki = new Date(Date.now() + hizSiniriBeklemesi(sonuc.retryAfter, deneme) * 1000).toISOString();
        liste[i].hizSiniriDeneme = deneme;
        liste[i].sonrakiDeneme = sonraki;
        kuyrukBeklemesiYaz(sonraki);
        mesaj = liste[i].belirsiz
          ? `${BELIRSIZ_SONUC} Son yeniden gönderim: hız sınırı (429).`
          : `Hız sınırı (429): ${moment(sonraki).format('HH:mm:ss')} sonrası yeniden denenecek.`;
        sunucuYaniti = false;
      } else if (!sonuc?.ertelendi) {
        delete liste[i].sonrakiDeneme;
        delete liste[i].hizSiniriDeneme;
      }
      if (sonuc?.yetkiDogrulanamadi) liste[i].yetkiDogrulanamadi = true;
      else delete liste[i].yetkiDogrulanamadi;
      if (liste[i].gorunum) {
        if (sonuc?.yetkiDogrulanamadi) liste[i].gorunum.yetkiDogrulanamadi = true;
        else delete liste[i].gorunum.yetkiDogrulanamadi;
      }
      liste[i].sonuc = mesaj;
      if (liste[i].gorunum) liste[i].gorunum.sonuc = mesaj;
      // İG-K26: deneme geçmişi (gönderim yapılmayan yetki / bekleme sonucu deneme sayılmaz).
      if (!sonuc?.yetkiDogrulanamadi && !sonuc?.ertelendi) gecmisEkle(liste[i], sonuc?.status ?? null, mesaj);
      // Sunucu HTTP yanıtı verdi (ret vb.): sunucu dönüş yoklaması bu kaydı yeniden denemez (pencere tekrar tekrar açılmasın);
      // mevcut tetikler (çevrimiçi olayı, giriş, açılış) aynen sürer.
      if (sunucuYaniti) liste[i].sunucuYaniti = true;
      else delete liste[i].sunucuYaniti;
      const ret = sonuc ? kaliciRetBilgisi(sonuc.status, sonuc.sunucuMesaji) : null;
      if (ret && (!liste[i].belirsiz || liste[i].mutabakat?.durum === 'bulunamadi')) liste[i].kaliciRet = ret;
      else delete liste[i].kaliciRet;
    }
    this.kuyrukYaz(liste);
  }

  /**
   * Sunucu dönüş yoklamasıyla gönderilecek kayıt var mı (v2, belirsiz değil, sunucudan hiç yanıt almamış; İG-K23: gönderim
   * yetkisi bu oturumda doğrulanmış ve hız sınırı beklemesinde değil).
   */
  yoklamaylaGonderilecekVar(): boolean {
    const o = Oturum.get();
    return this.kuyruk().some((x) => otomatikGonderilebilir(x, o) && !x.sunucuYaniti);
  }

  /** Yerel kimliğiyle kuyruk kaydı. */
  kuyrukKaydi(kid: string): any | null {
    return kid ? this.kuyruk().find((x) => x && x.v === 2 && x.kid === kid) ?? null : null;
  }

  /**
   * Kuyruktaki bir kaydı gönderir. Döküm yeniden gönderimi gövdesi değişmeden yapılır (cevrimdisi = true); sunucu aynı kaydı
   * tanırsa önceki fişi "mukerrer" ile döner, bu da başarıdır. Sonucu belirsiz kayıt otomatik gönderilmez (yalnız operatörün
   * açık onayıyla: belirsizYenidenGonder).
   */
  async kuyrukKaydiGonder(kayit: any): Promise<ApiSonuc> {
    if (!kayit || kayit.v !== 2) {
      return { success: false, mesaj: 'Önceki sürümde kaydedilmiş istek yeni sunucu sözleşmesiyle gönderilemez (girişte eski uçla gönderilir).' };
    }
    if (kayit.belirsiz) return { success: false, mesaj: BELIRSIZ_SONUC };
    // İG-K23 (1): yeniden girişten sonra kullanıcı ve saha yetkisi doğrulanmadan gönderilmez (kayıt korunur).
    const yetki = kuyrukYetkisi(kayit, Oturum.get());
    if (!yetki.ok) return { success: false, yetkiDogrulanamadi: true, mesaj: yetki.neden };
    // İG-K23 (5): hız sınırı beklemesi sürüyorsa gönderilmez (kayıt ve son sonucu değişmez).
    if (beklemede(kayit)) return { success: false, ertelendi: true, mesaj: kayit.sonuc };
    const yontem = kayit.yontem === 'PUT' ? 'put' : 'post';
    return this.istek(yontem, kayit.yol, { govde: kayit.govde, sessiz: true, ...(kayit.yol === 'dokum' ? { zamanAsimi: this.dokumZamanAsimi() } : {}) });
  }

  /**
   * Sonucu belirsiz dökümün sunucuda oluşup oluşmadığını denetler (rapor/dokum; ekrandaki filtrelerden bağımsız: bütün türler,
   * kaydın alanı, işlem gününden bugüne).
   * İG-K23 (4): yalnız tarih-saat yakınlığına dayanılmaz. Aday: aynı plaka, aynı depolama alanı, işlem zamanından en çok 5 dk önce
   * / 10 dk sonra (sunucunun aynı araç ve alan için tekrarlayan geçiş süresi 10 dk). Kesin eşleşme ayrıca şunları ister:
   *  - saha: seçilen sahanın adı (yoksa sahasız satır); saha adı bilinmiyorsa kesin değildir;
   *  - kimlik: barkod verildiyse sunucunun yazdığı temizlenmiş barkod (DokumBarkodu.Temizle) aynı; kamu fişinde fiş numarası aynı;
   *  - ağırlık: kantarlı (ya da bilinmeyen) alanda brüt (net + dara) = gönderilen tonaj (sunucunun mükerrer denetimindeki değişmez;
   *    dara ayrıca karşılaştırılmaz: sunucu araç cinsi darasını öncelikli yazar). Kantarsız alanda tonaj sunucuda hesaplandığı
   *    için ağırlık karşılaştırılamaz; kesin eşleşme yalnız tek kullanımlık barkod / kamu fişiyle olur.
   * Tek kesin eşleşme → bulundu (kayıt kuyruktan çıkar). Birden çok kesin eşleşme ya da yalnız aday → belirsiz kalır (bilgi
   * verilir). Hiç aday yoksa "bulunamadi": bu, işlemin yapılmadığını kanıtlamaz; kayıt belirsiz kalır, yeniden gönderim yalnız
   * operatörün mükerrer uyarısını onaylamasıyla yapılır. Kesin mükerrerlik koruması (CG-IST-1, canlı geçiş engeli) gelene kadar
   * bu kontrol sezgiseldir. "Bulunamadı" yalnız başarılı rapor yanıtından çıkarılır.
   */
  async belirsizKontrol(kid: string): Promise<{ durum: 'bulundu' | 'bulunamadi' | 'belirsiz' | 'hata'; satir?: any; adaylar?: any[]; mesaj?: string }> {
    const kayit = this.kuyrukKaydi(kid);
    if (!kayit?.belirsiz) return { durum: 'hata', mesaj: 'Kayıt kuyrukta bulunamadı.' };
    if (AppNetworkStatus.isOffline) return { durum: 'hata', mesaj: 'Çevrimdışıyken kontrol yapılamaz.' };
    const g = kayit.govde ?? {};
    const zaman = moment(g.islemZamani);
    const bugun = moment();
    const params: any = {
      baslangic: zaman.format('YYYY-MM-DD'),
      bitis: (bugun.isBefore(zaman, 'day') ? zaman : bugun).format('YYYY-MM-DD'),
      ozel: true,
      dokumFisi: true,
      kamuFis: true,
      manuel: false,
    };
    if (g.depolamaAlanId) params.depolamaAlanId = g.depolamaAlanId;
    const r = await this.get<any[]>('rapor/dokum', params, true);
    if (!r.success) return { durum: 'hata', mesaj: r.mesaj ?? 'Sunucuya ulaşılamadı.' };
    const plakaNorm = (p: any) => String(p ?? '').replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
    const plaka = plakaNorm(kayit.gorunum?.PlakaNo);
    const t = zaman.valueOf();
    const adaylar = (r.data ?? []).map(raporSatiriGorunumu).filter((s) => {
      const st = moment(s.IslemTarihi).valueOf();
      return plaka && plakaNorm(s.PlakaNo) === plaka && ayniKimlik(s.DepolamaAlanId, g.depolamaAlanId)
        && st >= t - 5 * 60000 && st <= t + 10 * 60000;
    });
    const alan = kayit.alan ?? (g.depolamaAlanId ? this.alanBilgisi(g.depolamaAlanId, g.sahaId ?? null) : { kantarli: null, sahaAdi: null });
    const tam = adaylar.filter((s) => DataSource.kesinEslesme(s, g, alan));
    const liste = this.kuyruk();
    const i = this.kuyrukSirasi(liste, kayit);
    if (tam.length === 1) {
      this.kuyrukSonucuYaz(kayit, true);
      return { durum: 'bulundu', satir: tam[0] };
    }
    const zamanDamgasi = new Date().toISOString();
    if (adaylar.length === 0) {
      // İG-K18: belirsiz kayıt ancak bu kontrolden sonra yapılan açık yeniden gönderim kalıcı ret alırsa arşivlenebilir.
      if (i >= 0) {
        liste[i].mutabakat = { durum: 'bulunamadi', zaman: zamanDamgasi };
        this.kuyrukYaz(liste);
      }
      return { durum: 'bulunamadi' };
    }
    const mesaj = tam.length > 1
      ? `Bu kayıtla kesin eşleşen ${tam.length} döküm var; hangisinin bu kayıt olduğu belirlenemedi.`
      : `Aynı plaka, alan ve zaman aralığında ${adaylar.length} döküm var ancak saha, barkod ya da ağırlık kesin eşleşmiyor.`;
    if (i >= 0) {
      liste[i].mutabakat = { durum: 'belirsiz', zaman: zamanDamgasi, adaySayisi: adaylar.length, kesinSayisi: tam.length };
      this.kuyrukYaz(liste);
    }
    return { durum: 'belirsiz', adaylar: tam.length > 1 ? tam : adaylar, mesaj };
  }

  /** Sunucunun yazdığı barkod biçimi (HYBSCORE DokumBarkodu.Temizle: okuyucu artıkları, "*" → "-", büyük harf). */
  private static barkodTemizle(b: any): string {
    let s = String(b ?? '');
    for (const artik of ['BACKSPACE', 'ARROWDOWN', 'Control', 'QR', 'Shift', 'qr', 'alt']) s = s.split(artik).join('');
    return s.replace(/\*/g, '-').toLocaleUpperCase('tr-TR');
  }

  /** Tek kullanımlık barkod mu (DokumBarkodu.Coz ile aynı ayrım: kamu fişi, "{barkod}A{belge no}", "{barkod}A{firma}A{il}"). */
  private static tekKullanimlik(etiket: string): boolean {
    if (/^KF-.*-KF$/.test(etiket)) return true;
    if (etiket.includes('-')) return etiket.includes('A') && !etiket.includes('Ş');
    return etiket.split('A').length === 3;
  }

  /** Rapor satırı (aday) kuyruk kaydıyla kesin eşleşiyor mu (İG-K23 (4); belirsizKontrol açıklaması). */
  private static kesinEslesme(s: any, g: any, alan: { kantarli: boolean | null; sahaAdi: string | null }): boolean {
    if (g.sahaId) {
      if (!alan.sahaAdi || String(s.SahaAdi ?? '').trim() !== String(alan.sahaAdi).trim()) return false;
    } else if (String(s.SahaAdi ?? '').trim()) return false;
    const etiket = g.barkod ? DataSource.barkodTemizle(g.barkod) : '';
    let kimlikEslesti = false;
    if (etiket) {
      const kf = /^KF-(\d+)-KF$/.exec(etiket);
      if (kf) {
        if (!s.KamuFis || Number(s.FisNo) !== Number(kf[1])) return false;
      } else if (DataSource.barkodTemizle(s.BarkodNo) !== etiket) return false;
      kimlikEslesti = true;
    }
    if (alan.kantarli === false) return kimlikEslesti && DataSource.tekKullanimlik(etiket);
    const brut = (Number(s.Tonaj) || 0) + (Number(s.Dara) || 0);
    return Number.isFinite(Number(g.tonaj)) && brut === Number(g.tonaj);
  }

  /**
   * Operatörün açık onayıyla sonucu belirsiz dökümü yeniden gönderir (gövde değişmeden). Başarıda kayıt kuyruktan çıkar; aksi
   * halde "sonucu belirsiz" kalır (yeniden otomatik gönderime geçmez), mesajı kayda yazılır. İG-K23: gönderim yetkisi (kullanıcı /
   * saha) bu oturumda doğrulanamazsa gönderilmez.
   */
  async belirsizYenidenGonder(kid: string): Promise<ApiSonuc> {
    const kayit = this.kuyrukKaydi(kid);
    if (!kayit?.belirsiz) return { success: false, mesaj: 'Kayıt kuyrukta bulunamadı.' };
    const yetki = kuyrukYetkisi(kayit, Oturum.get());
    if (!yetki.ok) return { success: false, yetkiDogrulanamadi: true, mesaj: yetki.neden };
    const r = await this.istek('post', kayit.yol, { govde: kayit.govde, sessiz: true, zamanAsimi: this.dokumZamanAsimi() });
    if (r.success) this.kuyrukSonucuYaz(kayit, true);
    else this.kuyrukSonucuYaz(kayit, false, `${BELIRSIZ_SONUC} Son yeniden gönderim: ${r.mesaj ?? 'başarısız'}`, false, r);
    return r;
  }

  /**
   * belgeNo: fiş ve ızgarada gösterilen belge numarası (istek gövdesindeki barkoddan farklı olabilir).
   * neden: 5b (çevrimiçi gönderim başarısız) — "gonderilmedi" normal kuyruk, "belirsiz" sonucu belirsiz kuyruk kaydı. Bu yolda
   * yerel "Tekrarlayan Geçiş" denetimi yapılmaz (kayıt sunucuya gönderilmeye çalışıldı; kural sunucuda uygulanır).
   */
  private cevrimdisiDokum(govde: any, kamuFis: boolean, belgeNo: string, kaynak: KuyrukKaynagi | null, neden?: 'gonderilmedi' | 'belirsiz',
    bildirim?: string, ek?: { sonrakiDeneme?: string; hizSiniriDeneme?: number; sonuc?: string; sunucuOnayiYok?: boolean }): ApiSonuc {
    try {
      govde = { ...govde, cevrimdisi: true };
      const arac = (this.onbellekOku<{ liste: any[] }>('arac')?.liste ?? [])
        .map(aracGorunumu)
        .find((a) => ayniKimlik(a.AracId, govde.aracId));
      if (!arac) {
        if (neden) {
          Notiflix.Notify.failure('Döküm sunucuya gönderilemedi ve araç yerel listede olmadığı için kuyruğa alınamadı. Form korunuyor; tekrar deneyiniz.');
          return { success: false, kuyrukHatasi: true };
        }
        Notiflix.Notify.failure('Araç yerel listede bulunamadı.');
        return { success: false };
      }
      const kantarAdi = this.kantarConfig.kantarAdi;

      // Tekrarlayan geçiş: aynı plaka son 10 dakikada dökülmüşse (eski davranış; yerel döküm listesi).
      const dokumList: any[] = this.onbellekOku<any[]>('dokumRaporu') ?? [];
      if (!neden && dokumList.some((d) => d.PlakaNo == arac.PlakaNo && moment(new Date()).diff(d.IslemTarihi, 'minutes') < 10)) {
        Notiflix.Notify.failure('Tekrarlayan Geçiş.');
        return { success: false, data: {} };
      }

      let atikCinsiAdi = '';
      if (this.kantarConfig.serbestDokum && govde.atikCinsiId) {
        const atik = (this.onbellekOku<any[]>('atikCinsleri') ?? []).map(atikCinsiGorunumu)
          .find((x) => ayniKimlik(x.AtikCinsiId, govde.atikCinsiId));
        if (atik) atikCinsiAdi = atik.AtikCinsi;
      }

      const fisData = {
        KantarAdi: kantarAdi,
        HafriyatDokumId: null,
        BelgeNo: belgeNo || govde.barkod,
        PlakaNo: arac.PlakaNo,
        IslemTarihi: moment(govde.islemZamani).format('DD.MM.yyyy HH:mm'),
        FirmaAdi: arac.FirmaAdi,
        Dara: arac.Dara,
        Tonaj: govde.tonaj,
        NetTonaj: govde.tonaj - arac.Dara,
        Tutar: 0,
        Bakiye: 0,
        BelgeMiktari: 0,
        BelgeTopDok: 0,
        BelgeKalMik: 0,
        AtikCinsi: atikCinsiAdi,
        GeldigiYer: this.kantarConfig.serbestDokum ? govde.geldigiYer || '' : '',
        GittigiYer: this.kantarConfig.serbestDokum ? govde.gittigiYer || '' : '',
      };
      const belirsiz = neden === 'belirsiz';
      const sonuc = belirsiz ? BELIRSIZ_SONUC : ek?.sonuc ?? 'Sunucuya Gönderilemedi';
      const kid = DataSource.yeniKid();
      // Izgara satırı: tarih ISO, kayıt kimliği yok (yerel kayıt), çevrimdışı işareti.
      const gorunum = { ...fisData, IslemTarihi: govde.islemZamani, KamuFis: kamuFis, isOffline: true, sonuc, kid, ...(belirsiz ? { belirsiz: true } : {}),
        ...(ek?.sunucuOnayiYok ? { sunucuOnayiYok: true } : {}) };
      const kayit: CevrimdisiIstek = {
        v: 2, kid, yontem: 'POST', yol: 'dokum', govde, gorunum, sonuc, ...(belirsiz ? { belirsiz: true } : {}),
        // İG-K23: sahip, alan bilgisi ve 429 beklemesi kaydın üst düzeyinde (gönderilen gövdeye girmez).
        ...(kaynak ? { kaynak } : {}),
        alan: govde.depolamaAlanId ? this.alanBilgisi(govde.depolamaAlanId, govde.sahaId ?? null) : { kantarli: null, sahaAdi: null },
        ...(ek?.sonrakiDeneme ? { sonrakiDeneme: ek.sonrakiDeneme, hizSiniriDeneme: ek.hizSiniriDeneme ?? 1 } : {}),
      };
      if (!this.kuyrugaEkle(kayit)) {
        Notiflix.Notify.failure('Döküm yerel kuyruğa yazılamadı. Form korunuyor; tekrar deneyiniz.');
        return { success: false, kuyrukHatasi: true };
      }
      if (!neden) Notiflix.Notify.success('Başarılı');
      else if (belirsiz)
        Notiflix.Notify.warning('Sunucu yanıtı alınamadı; dökümün kaydedilip kaydedilmediği belirsiz. Kayıt yerel kuyrukta "sonucu belirsiz" '
          + 'olarak saklandı ve otomatik gönderilmeyecek. Fiş basılmadı: kaydı listede seçip "Kontrol Et" ile doğrulayınız.',
          { timeout: 20000, clickToClose: true, messageMaxLength: 600, width: '440px' });
      else
        Notiflix.Notify.warning(bildirim ?? 'Sunucuya ulaşılamadı. Döküm yerel kuyruğa alındı; sunucuya ulaşılınca otomatik gönderilecek.',
          { timeout: ek?.sunucuOnayiYok ? 20000 : 10000, clickToClose: true, messageMaxLength: 500, width: '420px' });
      return { success: true, data: fisData, cevrimdisi: true, belirsiz, ...(ek?.sunucuOnayiYok ? { sunucuOnayiYok: true } : {}) };
    } catch (error) {
      Notiflix.Notify.failure(String(error));
      return { success: false, kuyrukHatasi: !!neden };
    }
  }
}

export enum ButtonType {
  Yeni,
  Duzenle,
  Sil,
  Excel,
  Pdf,
  Kaydet,
  Kapat,
  Dogrula,
  Ara,
}
