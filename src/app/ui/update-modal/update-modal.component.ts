import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { LabelSettings, ProgressBarAnimation } from '@progress/kendo-angular-progressbar';
import { ElectronService } from 'ngx-electron';
import { ButtonType } from 'src/app/service/datasource';
import { KuyrukSayilari, kuyrukSayilari } from 'src/app/service/kuyruk-durumu';

@Component({
  selector: 'app-update-modal',
  templateUrl: './update-modal.component.html',
  styleUrls: ['./update-modal.component.scss']
})
export class UpdateModalComponent implements OnInit, OnDestroy {
  static componentInstance: any;
  public ButtonType = ButtonType;
  public percent: number = 0.00;
  public speed: number = 0.00;
  public animation: ProgressBarAnimation = { duration: 2000 }
  public finished: boolean = false;
  /** Çevrimdışı kuyrukta bekleyen kayıtlar: doluyken güncelleme kurulmaz (ana süreç de denetler). */
  public kuyruk: KuyrukSayilari = kuyrukSayilari();
  /** Ana süreç kurulumu engelledi ("guncelleme_engellendi"); null = sayı doğrulanamadı. */
  public engellendi: boolean = false;
  public engelSayisi: number | null = null;
  private kuyrukZamanlayici: any;
  public label: LabelSettings = {
    format: (value: number): string => {
      return `%${value.toFixed(2)}`;
    },
    position: "center",
  };

  constructor(private _electronService: ElectronService, public activeModal: NgbActiveModal, private ref: ChangeDetectorRef) {
    UpdateModalComponent.componentInstance = this;
    if (this._electronService.ipcRenderer) {
      this._electronService.ipcRenderer.on('download_progress', this.downloadProgress);
      this._electronService.ipcRenderer.on('update_downloaded', this.updateFinished);
      this._electronService.ipcRenderer.on('guncelleme_engellendi', this.guncellemeEngellendi);
    }
    // Kuyruk gönderildikçe (başka pencerede) sayı güncel gösterilir.
    this.kuyrukZamanlayici = setInterval(() => {
      const k = kuyrukSayilari();
      if (k.toplam !== this.kuyruk.toplam || k.yeni !== this.kuyruk.yeni || k.belirsiz !== this.kuyruk.belirsiz) {
        this.kuyruk = k;
        if (k.toplam === 0) this.engellendi = false;
        this.ref.detectChanges();
      }
    }, 1000);
  }

  guncellemeEngellendi(event, sayi) {
    const component = UpdateModalComponent.componentInstance;
    component.engellendi = true;
    component.engelSayisi = Number.isInteger(sayi) ? sayi : null;
    component.kuyruk = kuyrukSayilari();
    component.ref.detectChanges();
  }

  downloadProgress(event, data) {
    const component = UpdateModalComponent.componentInstance;
    component.percent = data.data.percent;
    component.speed = (data.data.bytesPerSecond / 100000).toFixed(2);
    component.ref.detectChanges();
  }

  updateFinished(event, data) {
    const component = UpdateModalComponent.componentInstance;
    console.log("FINISHED");
    component.finished = true;
    component.ref.detectChanges();

  }

  update() {
    // Kurulum kararı ana süreçtedir: güncel kuyruk sayısını sorar, boşsa kurar, değilse "guncelleme_engellendi" döner.
    this.engellendi = false;
    this._electronService.ipcRenderer.send("restart_update");
  }

  /** Pencere kapanır; güncelleme kurulmaz, indirilen sürüm saklanır. Kuyruk boşalınca yeniden sunulur. */
  sonra() {
    this.activeModal.dismiss();
  }

  ngOnInit(): void {
  }

  ngOnDestroy(): void {
    clearInterval(this.kuyrukZamanlayici);
    if (this._electronService.ipcRenderer) {
      this._electronService.ipcRenderer.removeListener('download_progress', this.downloadProgress);
      this._electronService.ipcRenderer.removeListener('update_downloaded', this.updateFinished);
      this._electronService.ipcRenderer.removeListener('guncelleme_engellendi', this.guncellemeEngellendi);
    }
  }
}
