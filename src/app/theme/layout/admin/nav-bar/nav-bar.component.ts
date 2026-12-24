import { Component, NgZone, OnDestroy } from '@angular/core';
import { KantarConfig } from 'src/app/helper/kantar-config';
import { DataSource } from 'src/app/service/datasource';
import { AppNetworkStatus } from 'src/app/network-status';
import { KuyrukSayilari, kuyrukSayilari } from 'src/app/service/kuyruk-durumu';

@Component({
  selector: 'app-nav-bar',
  templateUrl: './nav-bar.component.html',
  styleUrls: ['./nav-bar.component.scss']
})
export class NavBarComponent implements OnDestroy {
  /** Belediye logosu (GET belediye); tanımsız ya da yüklenemezse paketteki varsayılan logo. */
  public get logoSrc(): string {
    return this.ds.logoAdresi();
  }

  /**
   * Üst çubuk göstergeleri (yalnız okuma): internet bağlantısı ve API erişilebilirliği ayrı (İG-K35), çevrimdışı kuyruk sayıları.
   * api: true erişilebilir, false erişilemiyor, null henüz denetlenmedi.
   */
  public cevrimdisi = AppNetworkStatus.isOffline;
  public api: boolean | null = AppNetworkStatus.apiErisilebilir;
  public kuyruk: KuyrukSayilari = kuyrukSayilari();
  private zamanlayici: any;

  constructor(public kantarConfig: KantarConfig, public ds: DataSource, private zone: NgZone) {
    // Kuyruk localStorage'dadır (aynı pencerede değişiklik olayı yok): saniyede bir okunur; değişmedikçe ekran yenilenmez.
    this.zone.runOutsideAngular(() => {
      this.zamanlayici = setInterval(() => {
        const k = kuyrukSayilari();
        const c = AppNetworkStatus.isOffline;
        const a = AppNetworkStatus.apiErisilebilir;
        if (c !== this.cevrimdisi || a !== this.api || k.toplam !== this.kuyruk.toplam || k.belirsiz !== this.kuyruk.belirsiz
          || k.yetkiDogrulanamadi !== this.kuyruk.yetkiDogrulanamadi)
          this.zone.run(() => { this.cevrimdisi = c; this.api = a; this.kuyruk = k; });
      }, 1000);
    });
  }

  ngOnDestroy() {
    clearInterval(this.zamanlayici);
  }
}
