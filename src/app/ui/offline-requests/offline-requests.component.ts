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
  /** Kalanlardan sonucu belirsiz olanlar (otomatik gönderilmez). */
  public belirsiz: number = 0;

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
   * Sonucu belirsiz kayıtlar (5b) otomatik gönderilmez; operatör ana ekrandan kontrol eder. Sonuç güncel kuyruğa kayıt kimliğiyle
   * yazılır (gönderim sırasında eklenen ya da değişen kayıtlar korunur).
   */
  public async main() {
    this.list = this.ds.kuyruk().filter((x) => x && x.v === 2 && !x.belirsiz);
    for (let i = 0; i < this.list.length; i++) {
      const request = this.list[i];
      const res = await this.ds.kuyrukKaydiGonder(request);
      // HTTP yanıtı alındıysa (ret, 5xx) sunucu dönüş yoklaması kaydı yeniden denemez (pencere döngüsü olmasın); yalnız bağlantı
      // hatasında yoklama sunucu dönünce yeniden dener. Mevcut tetikler (çevrimiçi olayı, giriş, açılış) her durumda dener.
      this.ds.kuyrukSonucuYaz(request, res.success, res.mesaj, !!res.status);
      this.percent = ((i + 1) / this.list.length) * 100;
      if (!res.success && res.status === 401) break;
    }
    this.kalan = this.ds.kuyruk().length;
    this.belirsiz = this.ds.kuyruk().filter((x) => x && x.v === 2 && x.belirsiz).length;
    this.percent = 100;
    this.finished = true;
  }

  public close() {
    this.result.emit();
    this.activeModal.close();
  }
}
