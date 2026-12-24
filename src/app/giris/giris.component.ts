import { Component, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import * as Notiflix from 'node_modules/notiflix/dist/notiflix-3.2.6.min.js';
import { DataSource } from '../service/datasource';
import { KantarConfig } from '../helper/kantar-config';
import { Oturum } from '../service/oturum';
import { AppComponent } from '../app.component';
import { EskiKuyruk } from '../service/eski-kuyruk';

/**
 * Kantar girişi (HYBSCORE api/kantar-core/v1, İG-K2): kullanıcı adı + parola, gerekiyorsa güvenlik kodu (CAPTCHA) ve giriş
 * SMS'i. Kurallar (CAPTCHA muafiyeti, kilit, SMS) sunucudadır; ekran yalnız adımları gösterir.
 */
@Component({
  selector: 'app-giris',
  templateUrl: './giris.component.html',
  styleUrls: ['./giris.component.scss']
})
export class GirisComponent implements OnDestroy {
  public remember: boolean = false;

  constructor(
    public ds: DataSource,
    private router: Router,
    public kantarConfig: KantarConfig,
    private eskiKuyruk: EskiKuyruk
  ) { }

  private getLoginInfo() {
    var info = window.localStorage.getItem("login");
    if (info != null) {
      this.formData = JSON.parse(info);
      this.remember = true;
    }
  };

  ngOnInit() {
    this.getLoginInfo();
    // Belediye logosu ve yetenekleri (anonim; önbelleğe yazılır, dashboard da kullanır).
    this.ds.belediyeYenile();
  }

  ngOnDestroy() {
    clearInterval(this.smsSayacInterval);
  }

  isLoading: boolean = false;
  /** Belediye logosu (GET belediye); tanımsız ya da yüklenemezse paketteki varsayılan logo. */
  public get logoSrc(): string {
    return this.ds.logoAdresi();
  }
  public formData: any = {
    username: '',
    password: '',
    isMobile: false
  };

  /** Güvenlik kodu adımı. */
  public captcha: { id: string; gorsel: string } | null = null;
  public captchaMetni = '';
  private captchaKullanici: string | null = null;

  /** Giriş SMS'i adımı. */
  public sms: { islemId: string; telefonMaske: string } | null = null;
  public smsKodu = '';
  public smsYenidenSaniye = 0;
  private smsSayacInterval: any;

  async giris() {
    if (this.isLoading) return;
    const kullaniciAdi = (this.formData.username ?? '').trim();
    if (!kullaniciAdi || !this.formData.password) {
      Notiflix.Notify.failure('Kullanıcı adı ve şifre giriniz.');
      return;
    }
    this.isLoading = true;
    try {
      // CAPTCHA gerekliliği kullanıcıya bağlıdır (muafiyet sunucuda); kullanıcı adı değişince yeniden sorulur.
      if (this.captchaKullanici !== kullaniciAdi) {
        this.captcha = null;
        this.captchaMetni = '';
        const gerekli = await this.ds.get('oturum/captcha-gerekli', { kullaniciAdi });
        if (!gerekli.success) return;
        this.captchaKullanici = kullaniciAdi;
        if (gerekli.data?.gerekli) {
          await this.captchaYenile();
          Notiflix.Notify.info('Güvenlik kodunu giriniz.');
          return;
        }
      }
      if (this.captcha && !this.captchaMetni.trim()) {
        Notiflix.Notify.failure('Güvenlik kodunu giriniz.');
        return;
      }
      await this.eskiKuyrukBosalt(kullaniciAdi, this.formData.password);
      const sonuc = await this.ds.post('oturum/giris', {
        kullaniciAdi,
        parola: this.formData.password,
        captchaId: this.captcha?.id ?? null,
        captchaMetni: this.captcha ? this.captchaMetni.trim() : null,
      }, false);
      if (!sonuc.success) {
        // Kod tek kullanımlıktır: hatadan sonra yeni kod (hata metni ds tarafından gösterildi).
        if (this.captcha) await this.captchaYenile();
        return;
      }
      this.girisYaniti(sonuc.data);
    } finally {
      this.isLoading = false;
    }
  }

  /** Aynı kimlik bilgileriyle (güvenlik kodu / SMS adımlarında) eski giriş tekrarlanmaz. */
  private eskiKuyrukDenenen: string | null = null;

  /**
   * GEÇİCİ (Legacy kaldırılınca silinir): önceki sürümden kalan çevrimdışı kayıtlar yeni oturum açılmadan önce eski uçlara
   * gönderilir (EskiKuyruk). Eski giriş kullanıcının diğer oturumlarını kapattığı için (sp_Login, B1) otomatik deneme uygulama
   * oturumu başına en çok bir kez yapılır; sonrası yalnız operatörün ana ekrandan açık isteğiyle. Başarısız olsa da giriş sürer;
   * kalan kayıtlar silinmez, dashboard'da kalıcı uyarı gösterilir.
   */
  private async eskiKuyrukBosalt(kullaniciAdi: string, parola: string) {
    const anahtar = `${kullaniciAdi}\n${parola}`;
    if (this.eskiKuyrukDenenen === anahtar) return;
    const deneme = this.eskiKuyruk.girisDenemesi();
    if (!deneme) return;
    this.eskiKuyrukDenenen = anahtar;
    Notiflix.Notify.info(deneme === 'elle'
      ? 'İsteğiniz üzerine önceki sürümden kalan çevrimdışı kayıtlar gönderiliyor...'
      : 'Önceki sürümden kalan çevrimdışı kayıtlar gönderiliyor...');
    const s = await this.eskiKuyruk.bosalt(kullaniciAdi, parola);
    if (s.kalan === 0) Notiflix.Notify.success(`Önceki sürümden kalan ${s.gonderilen} kayıt gönderildi.`);
    // Kalıcı uyarı dashboard'dadır (kalan kayıt sayısı); bu bildirim girişin sonraki mesajıyla kapanabilir.
    else Notiflix.Notify.warning(`Önceki sürümden ${s.gonderilen} kayıt gönderildi, ${s.kalan} kayıt gönderilemedi.`
      + `${s.hata ? ' ' + s.hata : ''} Kayıtlar silinmedi; yeniden denemek için ana ekrandaki "Eski Kayıtları Gönder"i kullanınız.`, { timeout: 10000 });
  }

  async captchaYenile() {
    const r = await this.ds.get('oturum/captcha', this.captcha ? { oncekiId: this.captcha.id } : undefined);
    this.captchaMetni = '';
    if (r.success && r.data) {
      const gorsel: string = r.data.gorselBase64 ?? '';
      this.captcha = {
        id: r.data.captchaId,
        gorsel: gorsel.startsWith('data:') ? gorsel : `data:image/png;base64,${gorsel}`,
      };
    }
  }

  async smsDogrula() {
    if (!this.sms || this.isLoading) return;
    if (!this.smsKodu.trim()) {
      Notiflix.Notify.failure('SMS doğrulama kodunu giriniz.');
      return;
    }
    this.isLoading = true;
    try {
      const sonuc = await this.ds.post('oturum/sms-dogrula', { islemId: this.sms.islemId, kod: this.smsKodu.trim() }, false);
      if (sonuc.success) this.girisYaniti(sonuc.data);
    } finally {
      this.isLoading = false;
    }
  }

  async smsYeniden() {
    if (!this.sms || this.isLoading || this.smsYenidenSaniye > 0) return;
    this.isLoading = true;
    try {
      const sonuc = await this.ds.post('oturum/sms-yeniden', { islemId: this.sms.islemId }, false);
      if (sonuc.success) this.girisYaniti(sonuc.data);
    } finally {
      this.isLoading = false;
    }
  }

  smsVazgec() {
    clearInterval(this.smsSayacInterval);
    this.sms = null;
    this.smsKodu = '';
    this.captchaKullanici = null;
  }

  private girisYaniti(yanit: any) {
    if (yanit?.smsGerekli && yanit.sms) {
      this.sms = { islemId: yanit.sms.islemId, telefonMaske: yanit.sms.telefonMaske };
      this.smsKodu = '';
      this.smsYenidenSaniye = yanit.sms.yenidenGonderimSaniye ?? 0;
      clearInterval(this.smsSayacInterval);
      this.smsSayacInterval = setInterval(() => {
        if (this.smsYenidenSaniye > 0) this.smsYenidenSaniye--;
        else clearInterval(this.smsSayacInterval);
      }, 1000);
      Notiflix.Notify.info(`${yanit.sms.telefonMaske ?? ''} numarasına doğrulama kodu gönderildi.`);
      return;
    }
    if (!yanit?.oturum?.belirtec) {
      Notiflix.Notify.failure('Giriş yapılamadı.');
      return;
    }
    clearInterval(this.smsSayacInterval);
    Oturum.kaydet(yanit.oturum);
    if (this.remember) window.localStorage.setItem("login", JSON.stringify(this.formData));
    else window.localStorage.removeItem("login");
    Notiflix.Notify.success('Hoşgeldiniz');
    this.router.navigate(["/dashboard"]);
    // İG-K27: yetkili alanlar alınır (girişi bekletmez); bekleyen çevrimdışı kayıtlar ondan sonra gönderilir (yetki doğrulaması
    // alan listesini kullanır; alınamazsa oturumdaki alanla doğrulanır).
    this.ds.yetkiliAlanlariYukle().catch(() => null)
      .finally(() => AppComponent.componentInstance?.checkOfflineRequests());
  }
}
