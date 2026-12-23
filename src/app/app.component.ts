

import { Component, ChangeDetectorRef, OnInit } from '@angular/core';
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
  constructor(private rout: Router, private route: ActivatedRoute,
    private ref: ChangeDetectorRef,
    private _electronService: ElectronService,
    public help: helper,
    public modalService: NgbModal, private connectionService: ConnectionService) {
    AppComponent.componentInstance = this;
    if (this._electronService.ipcRenderer) {
      this._electronService.ipcRenderer.on('update_available', this.update);
      this._electronService.ipcRenderer.on('print', this.printAll);
      this._electronService.ipcRenderer.on('basarili', (event, data) => Notiflix.Notify.success(data));
      this._electronService.ipcRenderer.on('successRestart', (event, data) => Notiflix.Notify.success(data));
      this._electronService.ipcRenderer.on('kantarConfig', (event, data) => window.localStorage.setItem("kantarConfig", data));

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
    this.checkOfflineRequests();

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
      if (s == null) return;

      var list = JSON.parse(s);
      if (!Array.isArray(list) || !list.some((x) => x && x.v === 2)) return;

      this.kuyrukGonderiliyor = true;
      const modalRef = this.help.openModal(this.modalService, OfflineRequestsComponent);
      modalRef.result.then(() => {
        this.kuyrukGonderiliyor = false;
        this.ngOnInit();

      }, () => (this.kuyrukGonderiliyor = false));
    }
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
    }
  }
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

