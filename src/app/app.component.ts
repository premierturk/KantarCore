

import { Component, ChangeDetectorRef, Injector, NgZone, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ElectronService } from 'ngx-electron';
import helper from 'src/app/service/helper';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { ConnectionService } from 'ng-connection-service';
import * as Notiflix from 'notiflix';
import { UpdateModalComponent } from './ui/update-modal/update-modal.component';
import { OfflineRequestsComponent } from './ui/offline-requests/offline-requests.component';
import { DashboardComponent } from './ui/dashboard/dashboard.component';
import { AppNetworkStatus } from './network-status';
import { enableProdMode, isDevMode } from '@angular/core';
import { environment } from 'src/environments/environment';
import { Oturum } from './service/oturum';
import { kuyrukDurumunuBildir, kuyrukSayilari, otomatikGonderilebilir, yetkiDurumlariniIsle } from './service/kuyruk-durumu';
import { DataSource } from './service/datasource';

/** Önceki sürümün (eski kantar API) önbellek anahtarları: yeni sözleşmeyle uyumsuz, yalnız önbellek; silinir. */
const ESKI_ONBELLEK = ['user', 'araclistesi', 'FirmaListesiByCariHesapTuru', 'DepolamaAlani', 'AtikCinsi',
  'VehicleFromsTos', 'KamuFisListesiNew', 'TasimaKabulListesiAktif', 'GetRaporMulti', 'GridNowDateData'];
@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss',
  ]
})
export class AppComponent implements OnInit {
  static componentInstance: any;
  static isOffline: boolean = false;
  /** Güncelleme indirildi; kuyruk dolu olduğu için kurulmadıysa kuyruk boşalınca yeniden sunulur. */
  private guncellemeIndirildi = false;
  private guncellemePenceresi: any = null;
  constructor(private rout: Router, private route: ActivatedRoute,
    private ref: ChangeDetectorRef,
    private _electronService: ElectronService,
    public help: helper,
    public modalService: NgbModal, private connectionService: ConnectionService, private zone: NgZone, private injector: Injector) {
    AppComponent.componentInstance = this;
    if (this._electronService.ipcRenderer) {
      // IPC geri çağrıları Angular bölgesi dışında çalışır; pencere bölge içinde açılmazsa ilk etkileşime kadar görünmez kalabilir.
      this._electronService.ipcRenderer.on('update_available', (event, data) => this.zone.run(() => this.update(event, data)));
      this._electronService.ipcRenderer.on('print', this.printAll);
      this._electronService.ipcRenderer.on('basarili', (event, data) => Notiflix.Notify.success(data));
      this._electronService.ipcRenderer.on('successRestart', (event, data) => Notiflix.Notify.success(data));
      this._electronService.ipcRenderer.on('kantarConfig', (event, data) => window.localStorage.setItem("kantarConfig", data));
      this._electronService.ipcRenderer.on('kuyruk-durumu-sor', () => kuyrukDurumunuBildir());
      this._electronService.ipcRenderer.on('update_downloaded', () => (this.guncellemeIndirildi = true));
      this._electronService.ipcRenderer.on('guncelleme_engellendi', () => this.zone.run(() => this.checkOfflineRequests()));
      this._electronService.ipcRenderer.on('kamera-gorsel-hatasi', (event, data) => this.kameraGorselHatasi(data));
      kuyrukDurumunuBildir();

    }
    window.addEventListener("online", () => {
      setTimeout(() => {
        AppNetworkStatus.isOffline = false;
        this.checkOfflineRequests();
      }, 2000);
    });

    window.addEventListener("offline", () => {
      AppNetworkStatus.isOffline = true
    });
    // İG-K35: açılışta API erişilebilirliği hemen yoklanır (gösterge "bilinmiyor"da kalmasın).
    setTimeout(() => this.zone.run(() => this.sunucuDonusKontrol()), 3000);
    this.checkOfflineRequests();
    // 5b: işletim sistemi çevrimiçiyken sunucu yeniden erişilebilir olunca ("online" olayı gelmez) bekleyen kayıtlar gönderilir.
    setInterval(() => this.zone.run(() => this.sunucuDonusKontrol()), 30000);

  }

  private sunucuKontrolEdiliyor = false;

  /**
   * Sunucuya hiç ulaşamamış (v2, sonucu belirsiz olmayan, sunucudan yanıt almamış) kayıt varsa sunucu erişilebilirliği sessizce
   * denenir (anonim, veritabanına dokunmayan "saglik"); erişilebilirse gönderim penceresi açılır. Sunucu kapalıyken ya da kayıt
   * sunucuca reddedildiyse pencere tekrar tekrar açılmaz.
   */
  private async sunucuDonusKontrol() {
    if (AppNetworkStatus.isOffline || this.sunucuKontrolEdiliyor) return;
    // DataSource tembel çözülür (Injector); üretim kipi main.ts'te önyüklemeden önce açıldığı için sıra artık sorun değildir.
    const ds = this.injector.get(DataSource);
    const gonderilecek = !this.kuyrukGonderiliyor && !!Oturum.belirtec() && ds.yoklamaylaGonderilecekVar();
    // İG-K35: son 25 sn içinde başka bir istek API durumunu güncellediyse ve gönderilecek kayıt yoksa yoklama yapılmaz.
    const son = AppNetworkStatus.apiKontrolZamani;
    if (!gonderilecek && son != null && Date.now() - son < 25000) return;
    this.sunucuKontrolEdiliyor = true;
    try {
      const r = await ds.get('saglik', undefined, true);
      if (r.success && gonderilecek) this.checkOfflineRequests();
    } finally {
      this.sunucuKontrolEdiliyor = false;
    }
  }


  private kuyrukGonderiliyor = false;

  /**
   * Çevrimdışı kuyruk: yalnız oturum varken ve çevrimiçiyken gönderilir (girişten sonra da çağrılır). Önceki sürümün kayıtları
   * yeni sözleşmeyle gönderilemez: girişte yeni oturumdan önce eski uçlara gönderilir (EskiKuyruk); yalnız onlar kaldıysa
   * pencere açılmaz (kayıtlar silinmez, ızgarada ve kalıcı uyarıda görünmeye devam eder).
   */
  checkOfflineRequests() {
    if (!AppNetworkStatus.isOffline && !this.kuyrukGonderiliyor && Oturum.belirtec()) {
      var s = window.localStorage.getItem("offlineRequests");
      if (s == null) return this.guncellemeyiYenidenSun();

      var list = JSON.parse(s);
      // Sonucu belirsiz kayıtlar (5b), gönderim yetkisi bu oturumda doğrulanamayan ve hız sınırı beklemesindeki kayıtlar (İG-K23)
      // otomatik gönderilmez: yalnız onlar kaldıysa pencere açılmaz (kayıtlar kuyrukta ve ızgarada kalır).
      const oturum = Oturum.get();
      this.yetkiBekleyenleriBildir(oturum);
      if (!Array.isArray(list) || !list.some((x) => otomatikGonderilebilir(x, oturum))) return this.guncellemeyiYenidenSun();

      this.kuyrukGonderiliyor = true;
      const modalRef = this.help.openModal(this.modalService, OfflineRequestsComponent, "xl");
      modalRef.result.then(() => {
        this.kuyrukGonderiliyor = false;
        // Gönderilen kayıtların sunucu satırları ızgarada görünsün (çevrimdışı satırların yerine).
        DashboardComponent.componentInstance?.BindGrid?.();
        this.ngOnInit();
        // Kapanan pencere modal yığınından animasyon bitince çıkar; yeniden sunum ondan sonra denenir.
        setTimeout(() => this.guncellemeyiYenidenSun(), 1000);

      }, () => (this.kuyrukGonderiliyor = false));
    }
  }

  /**
   * İG-K23: gönderim yetkisi bu oturumda doğrulanamayan kayıtlar operatöre bildirilir (oturum başına bir kez); kayıtlar ızgarada ve
   * Bekleyen Kayıtlar penceresinde "Yetki doğrulanamadı" olarak görünür, otomatik gönderilmez.
   */
  private yetkiBildirilenOturum: string | null = null;
  private yetkiBekleyenleriBildir(oturum: any) {
    const sayi = yetkiDurumlariniIsle(oturum);
    if (!sayi || !oturum?.oturumNo || this.yetkiBildirilenOturum === oturum.oturumNo) return;
    this.yetkiBildirilenOturum = oturum.oturumNo;
    Notiflix.Notify.warning(`${sayi} bekleyen kaydın gönderim yetkisi bu oturumda doğrulanamadı; kayıtlar gönderilmedi ve korunuyor. `
      + 'Kaydı oluşturan kullanıcı yetkili alanla giriş yapınca gönderilir. Ayrıntı: Bekleyen Kayıtlar.',
      { timeout: 15000, clickToClose: true, messageMaxLength: 500, width: '440px' });
  }

  /**
   * İG-K18: bekleyen kayıtlar ve arşiv penceresi (gönderim yapmadan; ana ekrandan). Açıkken otomatik gönderim penceresi açılmaz
   * (arşivleme ile gönderim aynı kaydı aynı anda işlemesin). Kapanınca, kuyruk boşaldıysa indirilmiş güncelleme yeniden sunulur.
   */
  kuyrukPenceresiAc(): Promise<void> {
    if (this.kuyrukGonderiliyor) {
      Notiflix.Notify.info('Bekleyen kayıtlar gönderiliyor; gönderim bitince tekrar deneyiniz.');
      return Promise.resolve();
    }
    this.kuyrukGonderiliyor = true;
    OfflineRequestsComponent.sonrakiKip = 'liste';
    const modalRef = this.help.openModal(this.modalService, OfflineRequestsComponent, "xl");
    // Elle açılan pencerede ızgarayı ana ekran kendisi yeniler (dashboard: pencere kapanınca BindGrid); burada ikinci yükleme yapılmaz.
    const bitti = () => {
      this.kuyrukGonderiliyor = false;
      setTimeout(() => this.guncellemeyiYenidenSun(), 1000);
    };
    return modalRef.result.then(bitti, bitti);
  }

  /** İndirilmiş ama kuyruk nedeniyle kurulmamış güncelleme, kuyruk boşalınca kurulum penceresiyle yeniden sunulur. */
  private guncellemeyiYenidenSun() {
    if (!this.guncellemeIndirildi || kuyrukSayilari().toplam > 0) return;
    if (this.guncellemePenceresi || this.modalService.hasOpenModals()) return;
    this.guncellemePenceresi = this.help.openModal(this.modalService, UpdateModalComponent);
    UpdateModalComponent.componentInstance.finished = true;
    const bitti = () => (this.guncellemePenceresi = null);
    this.guncellemePenceresi.result.then(bitti, bitti);
  }

  /**
   * Kamera görseli alınamadı / yüklenemedi (Electron "kamera-gorsel-hatasi"). Döküm kaydedilmiştir; bildirim dökümü engellemez,
   * odak ve klavye akışını bozmamak için pencere değil kısa süreli uyarıdır.
   */
  kameraGorselHatasi(data: any) {
    const hatalar: any[] = Array.isArray(data?.hatalar) ? data.hatalar : [];
    if (!hatalar.length) return;
    const ayrinti = hatalar.map((h) => (h.kamera ? `${h.kamera}: ${h.mesaj}` : h.mesaj)).join(' | ');
    const plaka = data?.plaka ? ` (${data.plaka})` : '';
    Notiflix.Notify.warning(`Döküm kaydedildi; kamera görseli yüklenemedi${plaka}. ${ayrinti}`, { timeout: 15000, clickToClose: true, messageMaxLength: 600, width: '440px' });
  }

  ngOnInit() {

    if (environment.production) {
      enableProdMode();
    }


    ESKI_ONBELLEK.forEach((k) => window.localStorage.removeItem(k));
    // Oturumun geçerliliğine sunucu karar verir (401 → giriş); istemci saati yalnız yenileme zamanı için kullanılır.
    if (Oturum.get() == null) {
      this.rout.navigate(['giris']);
    }
    else {
      if (this.rout.url == undefined || this.rout.url == "/")
        this.rout.config[0].children[0].redirectTo = "/dashboard";
      // İG-K27: uygulama açıkken kalan oturumda yetkili alanlar henüz alınmadıysa alınır.
      if (!Array.isArray(Oturum.get()?.yetkiliAlanlar) && !this.yetkiliAlanIstendi) {
        this.yetkiliAlanIstendi = true;
        this.injector.get(DataSource).yetkiliAlanlariYukle().catch(() => null)
          .finally(() => this.zone.run(() => this.checkOfflineRequests()));
      }
    }
  }

  private yetkiliAlanIstendi = false;
  update(event, data) {
    const modalRef = AppComponent.componentInstance.help.openModal(AppComponent.componentInstance.modalService, UpdateModalComponent);
    setTimeout(() => {
      UpdateModalComponent.componentInstance.ref.detectChanges();
    }, 2000);
  }

  printAll(event, data) {
    console.log(data);
  }
}

