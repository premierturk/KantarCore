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
import { KANTAR_API_YOLU, aracGorunumu, atikCinsiGorunumu, ayniKimlik, guidMi, kimlik } from './kantar-sozlesme';
import { kuyrukDurumunuBildir } from './kuyruk-durumu';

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
}

export interface IstekSecenekleri {
  govde?: any;
  params?: any;
  /** Hata bildirimi gösterilmez (arka plan çağrıları). */
  sessiz?: boolean;
  /** Başarıda "Başarılı" bildirimi. */
  basariMesaji?: boolean;
  /** İç kullanım: 401 sonrası tek yeniden deneme yapıldı. */
  yenidenDenendi?: boolean;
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
    return { success: false, status, mesaj, ag: !err?.response };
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

  /** Çevrimiçi: POST dokum. Çevrimdışı: kuyruğa alınır, fiş verisi yerel listelerden hazırlanır. */
  async dokumKaydet(govde: any, kamuFis: boolean, belgeNo: string): Promise<ApiSonuc> {
    if (AppNetworkStatus.isOffline) return this.cevrimdisiDokum(govde, kamuFis, belgeNo);
    return this.post('dokum', govde);
  }

  /** Çevrimiçi: PUT arac/{id}/dara. Çevrimdışı: kuyruğa alınır, önbellekteki aracın darası güncellenir. */
  async daraKaydet(aracId: string, govde: any): Promise<ApiSonuc> {
    const yol = `arac/${aracId}/dara`;
    if (!AppNetworkStatus.isOffline) return this.put(yol, govde);
    this.kuyrugaEkle({ v: 2, yontem: 'PUT', yol, govde, sonuc: 'Sunucuya Gönderilemedi' });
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

  private kuyrugaEkle(kayit: CevrimdisiIstek) {
    const liste = this.kuyruk();
    liste.push(kayit);
    this.kuyrukYaz(liste);
  }

  /**
   * Kuyruktaki bir kaydı gönderir. Döküm yeniden gönderimi gövdesi değişmeden yapılır (cevrimdisi = true); sunucu aynı kaydı
   * tanırsa önceki fişi "mukerrer" ile döner, bu da başarıdır.
   */
  async kuyrukKaydiGonder(kayit: any): Promise<ApiSonuc> {
    if (!kayit || kayit.v !== 2) {
      return { success: false, mesaj: 'Önceki sürümde kaydedilmiş istek yeni sunucu sözleşmesiyle gönderilemez (girişte eski uçla gönderilir).' };
    }
    const yontem = kayit.yontem === 'PUT' ? 'put' : 'post';
    return this.istek(yontem, kayit.yol, { govde: kayit.govde, sessiz: true });
  }

  /** belgeNo: fiş ve ızgarada gösterilen belge numarası (istek gövdesindeki barkoddan farklı olabilir). */
  private cevrimdisiDokum(govde: any, kamuFis: boolean, belgeNo: string): ApiSonuc {
    try {
      govde = { ...govde, cevrimdisi: true };
      const arac = (this.onbellekOku<{ liste: any[] }>('arac')?.liste ?? [])
        .map(aracGorunumu)
        .find((a) => ayniKimlik(a.AracId, govde.aracId));
      if (!arac) {
        Notiflix.Notify.failure('Araç yerel listede bulunamadı.');
        return { success: false };
      }
      const kantarAdi = this.kantarConfig.kantarAdi;

      // Tekrarlayan geçiş: aynı plaka son 10 dakikada dökülmüşse (eski davranış; yerel döküm listesi).
      const dokumList: any[] = this.onbellekOku<any[]>('dokumRaporu') ?? [];
      if (dokumList.some((d) => d.PlakaNo == arac.PlakaNo && moment(new Date()).diff(d.IslemTarihi, 'minutes') < 10)) {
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
      const sonuc = 'Sunucuya Gönderilemedi';
      // Izgara satırı: tarih ISO, kayıt kimliği yok (yerel kayıt), çevrimdışı işareti.
      const gorunum = { ...fisData, IslemTarihi: govde.islemZamani, KamuFis: kamuFis, isOffline: true, sonuc };
      this.kuyrugaEkle({ v: 2, yontem: 'POST', yol: 'dokum', govde, gorunum, sonuc });
      Notiflix.Notify.success('Başarılı');
      return { success: true, data: fisData, cevrimdisi: true };
    } catch (error) {
      Notiflix.Notify.failure(String(error));
      return { success: false };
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
