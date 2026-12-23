import { ChangeDetectorRef, Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { LabelSettings, ProgressBarAnimation } from '@progress/kendo-angular-progressbar';
import { ElectronService } from 'ngx-electron';
import { ButtonType, DataSource } from 'src/app/service/datasource';

@Component({
  selector: 'app-offline-requests',
  templateUrl: './offline-requests.component.html',
  styleUrls: ['./offline-requests.component.scss']
})
export class OfflineRequestsComponent implements OnInit {
  static componentInstance: any;
  constructor(
    private _electronService: ElectronService,
    public activeModal: NgbActiveModal,
    private ref: ChangeDetectorRef,
    private ds: DataSource,) {
    OfflineRequestsComponent.componentInstance = this;
  }
  @Output() result: EventEmitter<any> = new EventEmitter();
  public list: any[] = [];
  public ButtonType = ButtonType;
  public percent: number = 0.0;
  public speed: string;
  public animation: ProgressBarAnimation = { duration: 2000 }
  public finished: boolean = false;
  /** Gönderilemeyip kuyrukta kalan kayıt sayısı. */
  public kalan: number = 0;

  public label: LabelSettings = {
    format: (value: number): string => {
      return `%${value.toFixed(2)}`;
    },
    position: "center",
  };

  ngOnInit(): void {
    this.main();
  }

  /**
   * Kuyruktaki kayıtlar sırayla gönderilir (api/kantar-core/v1). Başarılı (sunucu aynı dökümü tanıyıp önceki fişi "mukerrer" ile
   * döndürdüyse de) kayıt kuyruktan çıkar; ret (400) ve bağlantı hatasında kayıt sunucu mesajıyla kalır; oturum düştüyse (401)
   * gönderim durur, kalan kayıtlar korunur. Önceki sürümün kayıtlarına dokunulmaz (girişte eski uçlara gönderilir: EskiKuyruk).
   */
  public async main() {
    this.list = this.ds.kuyruk();
    const ilkSayi = this.list.length;
    for (let i = 0; i < this.list.length; i++) {
      const request = this.list[i];
      if (!request || request.v !== 2) continue;
      const res = await this.ds.kuyrukKaydiGonder(request);

      if (res.success) this.list[i] = null;
      else {
        if (request) {
          request.sonuc = res.mesaj;
          if (request.gorunum) request.gorunum.sonuc = res.mesaj;
          else if (request.data) request.data.sonuc = res.mesaj;
        }
        if (res.status === 401) break;
      }
      this.percent = ((i + 1) / this.list.length) * 100;
    }
    // Gönderim sırasında kuyruğa eklenen kayıtlar (çevrimdışına düşülürse) korunur.
    this.list = this.list.filter(a => a != null).concat(this.ds.kuyruk().slice(ilkSayi));
    this.ds.kuyrukYaz(this.list);
    this.kalan = this.list.length;
    this.percent = 100;
    this.finished = true;
  }

  public close() {
    this.result.emit();
    this.activeModal.close();
  }
}
