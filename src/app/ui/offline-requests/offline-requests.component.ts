import { ChangeDetectorRef, Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { LabelSettings, ProgressBarAnimation } from '@progress/kendo-angular-progressbar';
import { ElectronService } from 'ngx-electron';
import * as moment from 'moment';
import * as Notiflix from 'node_modules/notiflix/dist/notiflix-3.2.6.min.js';
import { ButtonType, DataSource } from 'src/app/service/datasource';
import { GEREKCE_EN_AZ, KuyrukArsivi } from 'src/app/service/kuyruk-arsivi';
import { ARSIV_NEDENI_METNI } from 'src/app/service/kuyruk-durumu';

@Component({
  selector: 'app-offline-requests',
  templateUrl: './offline-requests.component.html',
  styleUrls: ['./offline-requests.component.scss']
})
export class OfflineRequestsComponent implements OnInit {
  static componentInstance: any;
  /** Bir sonraki açılışın kipi: "liste" gönderim yapmadan bekleyen kayıtları ve arşivi gösterir (ana ekrandan açılır). */
  static sonrakiKip: 'gonder' | 'liste' = 'gonder';
  constructor(
    private _electronService: ElectronService,
    public activeModal: NgbActiveModal,
    private ref: ChangeDetectorRef,
    private ds: DataSource,
    private arsiv: KuyrukArsivi,) {
    OfflineRequestsComponent.componentInstance = this;
    this.kip = OfflineRequestsComponent.sonrakiKip;
    OfflineRequestsComponent.sonrakiKip = 'gonder';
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

  public kip: 'gonder' | 'liste' = 'gonder';
  /** İG-K18: bekleyen kayıtlar ya da arşiv görünümü. */
  public gorunum: 'kuyruk' | 'arsiv' = 'kuyruk';
  public satirlar: any[] = [];
  public arsivKayitlari: any[] = [];
  public arsivBozukSatir = 0;
  public arsivMesaji: string | null = null;
  /** Arşiv onayı beklenen satır. */
  public onaySatiri: any = null;
  public gerekce = '';
  public onayHatasi: string | null = null;
  public onaylayanAdi = '';
  public islemde = false;
  public readonly GEREKCE_EN_AZ = GEREKCE_EN_AZ;

  public label: LabelSettings = {
    format: (value: number): string => {
      return `%${value.toFixed(2)}`;
    },
    position: "center",
  };

  ngOnInit(): void {
    if (this.kip === 'liste') {
      this.finished = true;
      this.yenile();
      return;
    }
    this.main();
  }

  /**
   * Kuyruktaki kayıtlar sırayla gönderilir (api/kantar-core/v1). Başarılı (sunucu aynı dökümü tanıyıp önceki fişi "mukerrer" ile
   * döndürdüyse de) kayıt kuyruktan çıkar; ret (400) ve bağlantı hatasında kayıt sunucu mesajıyla kalır; oturum düştüyse (401)
   * gönderim durur, kalan kayıtlar korunur. Önceki sürümün kayıtlarına dokunulmaz (girişte eski uçlara gönderilir: EskiKuyruk).
   * Sonucu belirsiz kayıtlar (5b) otomatik gönderilmez; operatör ana ekrandan kontrol eder. Sonuç güncel kuyruğa kayıt kimliğiyle
   * yazılır (gönderim sırasında eklenen ya da değişen kayıtlar korunur).
   * İG-K23: gönderim yetkisi (kullanıcı / saha) bu oturumda doğrulanamayan kayıt gönderilmez, "yetki doğrulanamadı" olarak bekler;
   * hız sınırı (429) beklemesindeki kayıt atlanır; 429 alınınca gönderim durur (kalanlar bekleme sonrası denenir).
   */
  public async main() {
    let hizSiniri = false;
    this.list = this.ds.kuyruk().filter((x) => x && x.v === 2 && !x.belirsiz);
    for (let i = 0; i < this.list.length; i++) {
      const request = this.list[i];
      const res = await this.ds.kuyrukKaydiGonder(request);
      this.percent = ((i + 1) / this.list.length) * 100;
      // Gönderilmeyen kayıt (hız sınırı beklemesi, yetki doğrulanamadı) değişmez: kalıcı ret işareti (İG-K18) korunur; yetki
      // işareti girişte AppComponent tarafından yazılır.
      if (res.ertelendi || res.yetkiDogrulanamadi) continue;
      // HTTP yanıtı alındıysa (ret, 5xx) sunucu dönüş yoklaması kaydı yeniden denemez (pencere döngüsü olmasın); yalnız bağlantı
      // hatasında yoklama sunucu dönünce yeniden dener. Mevcut tetikler (çevrimiçi olayı, giriş, açılış) her durumda dener.
      // Kalıcı iş kuralı reddi kayda arşivlenebilir olarak işaretlenir (İG-K18).
      this.ds.kuyrukSonucuYaz(request, res.success, res.mesaj, !!res.status, res);
      if (!res.success && res.status === 429) hizSiniri = true;
      if (!res.success && (res.status === 401 || res.status === 429)) break;
    }
    this.percent = 100;
    this.finished = true;
    this.yenile();
    // İG-K24: hız sınırında gönderim durduysa pencere kendiliğinden kapanır (açık pencere yoklamayı bekletmesin; kayıtlar bekleme
    // sonrası otomatik gönderilir).
    if (hizSiniri && this.kip === 'gonder') {
      Notiflix.Notify.info('Sunucu yoğun (hız sınırı); kalan kayıtlar bekleme süresinden sonra otomatik gönderilecek.', { timeout: 8000 });
      setTimeout(() => this.close(), 2500);
    }
  }

  /** Kuyruk sayıları ve satırları güncel kuyruktan yeniden okunur. */
  private yenile() {
    const kuyruk = this.ds.kuyruk();
    this.kalan = kuyruk.length;
    this.belirsiz = kuyruk.filter((x) => x && x.v === 2 && x.belirsiz).length;
    this.satirlar = this.arsiv.kuyrukSatirlari();
  }

  public tarih(t: any): string {
    if (!t) return '';
    // Önceki sürüm kayıtlarında işlem tarihi metindir ("GG.AA.YYYY SS:dd"); olduğu gibi gösterilir.
    if (typeof t === 'string' && /^\d{2}\.\d{2}\.\d{4}/.test(t)) return t;
    return moment(t).format('DD.MM.yyyy HH:mm');
  }

  public async gorunumSec(g: 'kuyruk' | 'arsiv') {
    this.gorunum = g;
    this.arsivleVazgec();
    if (g === 'kuyruk') {
      this.yenile();
      return;
    }
    const r = await this.arsiv.oku();
    this.arsivKayitlari = [...r.kayitlar].reverse();
    this.arsivBozukSatir = r.bozukSatir ?? 0;
    this.arsivMesaji = r.ok ? null : r.mesaj;
    this.ref.detectChanges();
  }

  /** Arşivle: önce onaylayan oturum denetlenir, sonra gerekçe ve onay paneli açılır. */
  public arsivleBaslat(satir: any) {
    const { oturum, neden } = this.arsiv.onaylayan();
    if (!oturum) {
      Notiflix.Notify.failure(neden, { messageMaxLength: 400, width: '420px' });
      return;
    }
    this.onaylayanAdi = oturum.adSoyad ? `${oturum.kullaniciAdi} (${oturum.adSoyad})` : oturum.kullaniciAdi;
    this.onaySatiri = satir;
    this.gerekce = '';
    this.onayHatasi = null;
    setTimeout(() => (document.querySelector('[data-testid="kuyruk-arsiv-gerekce"]') as HTMLElement)?.focus(), 0);
  }

  public nedenMetni(neden: string): string {
    return (ARSIV_NEDENI_METNI as any)[neden] ?? '';
  }

  public arsivleVazgec() {
    this.onaySatiri = null;
    this.gerekce = '';
    this.onayHatasi = null;
  }

  public async arsivleOnayla() {
    if (!this.onaySatiri || this.islemde) return;
    if (this.gerekce.trim().length < GEREKCE_EN_AZ) {
      this.onayHatasi = `Gerekçe en az ${GEREKCE_EN_AZ} karakter olmalıdır.`;
      return;
    }
    this.islemde = true;
    try {
      const r = await this.arsiv.arsivle(this.onaySatiri.kayit, this.gerekce);
      if (!r.ok) {
        this.onayHatasi = r.mesaj;
        return;
      }
      Notiflix.Notify.success('Kayıt arşivlendi ve bekleyen kayıtlardan çıkarıldı.');
      this.arsivleVazgec();
      this.yenile();
    } finally {
      this.islemde = false;
      this.ref.detectChanges();
    }
  }

  public async disaAktar() {
    const r = await this.arsiv.disaAktar();
    if (r.ok) Notiflix.Notify.success(`${r.kayitSayisi} arşiv kaydı dışa aktarıldı.`);
    else if (!r.iptal) Notiflix.Notify.failure(r.mesaj ?? 'Arşiv dışa aktarılamadı.');
  }

  /** Gerekçe alanındaki tuşlar ana ekranın barkod dinleyicisine (window keydown) ulaşmaz. */
  public tusYalit(e: KeyboardEvent) {
    e.stopPropagation();
  }

  public close() {
    this.result.emit();
    this.activeModal.close();
  }
}
