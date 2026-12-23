import { Injectable } from '@angular/core';
import httpClient from '../service/http-client';
import { DialogService } from '@progress/kendo-angular-dialog';
import { GradientConfig } from '../app-config';
import * as Notiflix from 'node_modules/notiflix/dist/notiflix-3.2.6.min.js';
import { Router } from '@angular/router';
import { AppNetworkStatus } from '../network-status';
import * as moment from 'moment';
import { KantarConfig, VARSAYILAN_LOGO } from '../helper/kantar-config';
import { Oturum } from './oturum';
import { KANTAR_API_YOLU, aracGorunumu, atikCinsiGorunumu, ayniKimlik, guidMi, kimlik, raporSatiriGorunumu } from './kantar-sozlesme';
import { kaliciRetBilgisi, kuyrukDurumunuBildir } from './kuyruk-durumu';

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

/** POST dokum istemci zaman aşımı (ms). Yanıtsız kalan istek "belirsiz" sayılır; diğer uçlarda zaman aşımı yoktur. */
export const DOKUM_ZAMAN_ASIMI = 45000;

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
  public gradientConfig: any;
  router: Router;
  public loading: boolean;
  private yenileme: Promise<void> | null = null;

  constructor(private dialogService: DialogService, private rout: Router, private kantarConfig: KantarConfig) {
    this.gradientConfig = GradientConfig.config;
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
    return { success: false, status, mesaj, ag: !err?.response, zamanAsimi: !err?.response && err?.code === 'ECONNABORTED', sunucuMesaji: sunucuMesaji ?? undefined };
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

  oturumYenile(): Promise<void> {
    if (this.yenileme) return this.yenileme;
    this.yenileme = (async () => {
      const r = await this.istek('post', 'oturum/yenile', { sessiz: true, yenidenDenendi: true });
      if (r.success && r.data?.oturum) Oturum.kaydet(r.data.oturum);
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

  /** Belediye logosu: sunucudaki göreli yol yayın adresiyle ({url}/HYS.WebApi/); tanımsız ya da yüklenemediyse varsayılan. */
  logoAdresi(): string {
    const yol = this.belediye()?.logoYolu;
    if (!yol || !this.kantarConfig.url) return VARSAYILAN_LOGO;
    const adres = `${String(this.kantarConfig.url).replace(/\/+$/, '')}/HYS.WebApi/${yol.replace(/^\/+/, '')}`;
    return adres === this.hataliLogo ? VARSAYILAN_LOGO : adres;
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
    if (AppNetworkStatus.isOffline) return this.cevrimdisiDokum(govde, kamuFis, belgeNo);
    const baslangic = Date.now();
    const r = await this.istek('post', 'dokum', { govde, basariMesaji: true, sessiz: true, zamanAsimi: DOKUM_ZAMAN_ASIMI });
    if (r.success) return r;
    const tur = await this.dokumHataTuru(r, baslangic);
    if (tur === 'ret') {
      // İş kuralı / yetki reddi (400, 403, 404, 409, 429 …): mesaj gösterilir, kuyruğa alınmaz, bağlantı hatası sayılmaz.
      Notiflix.Notify.failure(r.mesaj);
      return r;
    }
    return this.cevrimdisiDokum(govde, kamuFis, belgeNo, tur, r.status === 401
      ? 'Oturumunuz sona erdi. Döküm yerel kuyruğa alındı; yeniden giriş yaptığınızda otomatik gönderilecek.' : undefined);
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
    this.kuyrugaEkle({ v: 2, kid: DataSource.yeniKid(), yontem: 'PUT', yol, govde, sonuc: 'Sunucuya Gönderilemedi' });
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
      liste[i].sonuc = mesaj;
      if (liste[i].gorunum) liste[i].gorunum.sonuc = mesaj;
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

  /** Sunucu dönüş yoklamasıyla gönderilecek kayıt var mı (v2, belirsiz değil, sunucudan hiç yanıt almamış). */
  yoklamaylaGonderilecekVar(): boolean {
    return this.kuyruk().some((x) => x && x.v === 2 && !x.belirsiz && !x.sunucuYaniti);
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
    const yontem = kayit.yontem === 'PUT' ? 'put' : 'post';
    return this.istek(yontem, kayit.yol, { govde: kayit.govde, sessiz: true, ...(kayit.yol === 'dokum' ? { zamanAsimi: DOKUM_ZAMAN_ASIMI } : {}) });
  }

  /**
   * Sonucu belirsiz dökümün sunucuda oluşup oluşmadığını denetler (rapor/dokum; ekrandaki filtrelerden bağımsız: bütün türler,
   * kaydın alanı, işlem gününden bugüne). Eşleşme: aynı plaka, işlem zamanından en çok 5 dk önce / 10 dk sonra (sunucunun aynı
   * araç için tekrarlayan geçiş süresi 10 dk) ve kantarlı kayıtta brüt (net + dara) = gönderilen tonaj. Bulunursa kayıt kuyruktan
   * çıkar. "Bulunamadı" yalnız başarılı rapor yanıtından çıkarılır.
   */
  async belirsizKontrol(kid: string): Promise<{ durum: 'bulundu' | 'bulunamadi' | 'hata'; satir?: any; mesaj?: string }> {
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
    const plaka = String(kayit.gorunum?.PlakaNo ?? '').replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
    const t = zaman.valueOf();
    const adaylar = (r.data ?? []).map(raporSatiriGorunumu).filter((s) => {
      const p = String(s.PlakaNo ?? '').replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
      const st = moment(s.IslemTarihi).valueOf();
      return p && p === plaka && st >= t - 5 * 60000 && st <= t + 10 * 60000;
    });
    const brut = (s: any) => (Number(s.Tonaj) || 0) + (Number(s.Dara) || 0);
    const satir = adaylar.find((s) => brut(s) === Number(g.tonaj)) ?? adaylar[0];
    if (!satir) {
      // İG-K18: belirsiz kayıt ancak bu kontrolden sonra yapılan açık yeniden gönderim kalıcı ret alırsa arşivlenebilir.
      const liste = this.kuyruk();
      const i = this.kuyrukSirasi(liste, kayit);
      if (i >= 0) {
        liste[i].mutabakat = { durum: 'bulunamadi', zaman: new Date().toISOString() };
        this.kuyrukYaz(liste);
      }
      return { durum: 'bulunamadi' };
    }
    this.kuyrukSonucuYaz(kayit, true);
    return { durum: 'bulundu', satir };
  }

  /**
   * Operatörün açık onayıyla sonucu belirsiz dökümü yeniden gönderir (gövde değişmeden). Başarıda kayıt kuyruktan çıkar; aksi
   * halde "sonucu belirsiz" kalır (yeniden otomatik gönderime geçmez), mesajı kayda yazılır.
   */
  async belirsizYenidenGonder(kid: string): Promise<ApiSonuc> {
    const kayit = this.kuyrukKaydi(kid);
    if (!kayit?.belirsiz) return { success: false, mesaj: 'Kayıt kuyrukta bulunamadı.' };
    const r = await this.istek('post', kayit.yol, { govde: kayit.govde, sessiz: true, zamanAsimi: DOKUM_ZAMAN_ASIMI });
    if (r.success) this.kuyrukSonucuYaz(kayit, true);
    else this.kuyrukSonucuYaz(kayit, false, `${BELIRSIZ_SONUC} Son yeniden gönderim: ${r.mesaj ?? 'başarısız'}`, false, r);
    return r;
  }

  /**
   * belgeNo: fiş ve ızgarada gösterilen belge numarası (istek gövdesindeki barkoddan farklı olabilir).
   * neden: 5b (çevrimiçi gönderim başarısız) — "gonderilmedi" normal kuyruk, "belirsiz" sonucu belirsiz kuyruk kaydı. Bu yolda
   * yerel "Tekrarlayan Geçiş" denetimi yapılmaz (kayıt sunucuya gönderilmeye çalışıldı; kural sunucuda uygulanır).
   */
  private cevrimdisiDokum(govde: any, kamuFis: boolean, belgeNo: string, neden?: 'gonderilmedi' | 'belirsiz', bildirim?: string): ApiSonuc {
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
      const sonuc = belirsiz ? BELIRSIZ_SONUC : 'Sunucuya Gönderilemedi';
      const kid = DataSource.yeniKid();
      // Izgara satırı: tarih ISO, kayıt kimliği yok (yerel kayıt), çevrimdışı işareti.
      const gorunum = { ...fisData, IslemTarihi: govde.islemZamani, KamuFis: kamuFis, isOffline: true, sonuc, kid, ...(belirsiz ? { belirsiz: true } : {}) };
      const kayit: CevrimdisiIstek = { v: 2, kid, yontem: 'POST', yol: 'dokum', govde, gorunum, sonuc, ...(belirsiz ? { belirsiz: true } : {}) };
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
          { timeout: 10000, clickToClose: true, messageMaxLength: 400, width: '400px' });
      return { success: true, data: fisData, cevrimdisi: true, belirsiz };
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
