import {
  Component,
  OnInit,
  ChangeDetectorRef,
  ViewChild,
  HostListener,
} from '@angular/core';
import { ButtonType, DataSource } from 'src/app/service/datasource';
import { ElectronService } from 'ngx-electron';
import {
  DataStateChangeEvent,
  GridComponent,
  GridDataResult,
  RowClassArgs,
} from '@progress/kendo-angular-grid';
import { State, aggregateBy, process } from '@progress/kendo-data-query';
import { ExcelExportData } from '@progress/kendo-angular-excel-export';
import * as moment from 'moment';
import * as Notiflix from 'node_modules/notiflix/dist/notiflix-3.2.6.min.js';
import Swal from 'sweetalert2';
import { DropDownFilterSettings } from '@progress/kendo-angular-dropdowns';
import { KantarConfig } from 'src/app/helper/kantar-config';
import helper from 'src/app/service/helper';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { SahaSecimiComponent } from './saha-secimi/saha-secimi.component';
import onScan from 'onscan.js';
import { FormControl, FormGroup } from '@angular/forms';
import { AppNetworkStatus } from 'src/app/network-status';
import {
  aracGorunumu,
  atikCinsiGorunumu,
  ayniKimlik,
  depolamaAlaniGorunumu,
  firmaGorunumu,
  nakitFirmaBul,
  fisYazdirmaVerisi,
  kamuFisSatiriGorunumu,
  kontrolGorunumu,
  raporSatiriGorunumu,
  tkbGorunumu,
  KANTAR_API_YOLU,
} from 'src/app/service/kantar-sozlesme';
import { Oturum } from 'src/app/service/oturum';
import { EskiKuyruk } from 'src/app/service/eski-kuyruk';
import { AppComponent } from 'src/app/app.component';

let lastTagValue: string = '';
let lastTagTimeVal: number = 0;
let lastPlateValue: string = '';
let lastPlateTimeVal: number = 0;

@Component({
  selector: 'app-dashboard',
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
})
export class DashboardComponent implements OnInit {
  public ButtonType = ButtonType;
  @ViewChild('grid') grid: GridComponent;
  public view: GridDataResult;
  public list: any[] = [];
  // public listEnSon: any[] = [];
  public tasimaKabulListesi: any[] = [];
  public ddPlakaBelgeFilter: any[] = [];
  public ddTumPlakalar: any[] = [];
  public kamuFisListesi: any[] = [];
  public depolamaAlani;
  public mySelections: any[] = [];
  public selectedItem: any = {};
  static componentInstance: any;
  public ddPlaka: DropdownProps = new DropdownProps();
  public ddUrunData: DropdownProps = new DropdownProps();
  public ddFirma: DropdownProps = new DropdownProps();
  public ddGeldigiGittigiYer;
  public ddGeldigiYer;
  public ddGittigiYer;
  public formData: any;
  private emptyFormData: any = {
    FirmaAdi: null,
    Tonaj: 0,
    BelgeNo: '',
    Dara: 0,
    Aciklama: '',
    AtikCinsiId: null,
    GeldigiYer: '',
    GittigiYer: '',
  };
  public total: any = { Tonaj: { sum: 0 }, Tutar: { sum: 0 } };
  public basTar: Date;
  public bitTar: Date;
  public barcode: string = '';
  public barkodTuru: string = '';
  public isLoading: boolean = false;
  public plakaDisable: boolean = false;
  public aracTakipKontrol: boolean = true;
  public raporTuru: any = {
    kamufis: true,
    dokumfisi: true,
    ozel: true,
    manueldokum: false,
    gerikazanim: false,
    evsel: false,
    sanayi: false,
  };
  /**
   * Ceza / İ.ATK düğmeleri: belediyenin kantar cezası ve inşaat atığı yeteneği (GET belediye, eski "ilid === 1" yerine).
   */
  public get cezaVeInsaatAtigi(): boolean {
    return this.ds.cezaVeInsaatAtigi();
  }
  /**
   * "Dara Güncelle" düğmesi: belediyeye özel sunucu yeteneği (GET belediye; eski "ilid != 1" yerine). Dara güncelleme uyarısı
   * da sunucuda belediyeye göre yönetilir (kapalıysa listelerde daraDegisimiGerekli gelmez). İstemcide il kimliği koşulu yoktur;
   * eski istemcinin Malatya (il 57) plaka belge istisnası yeni istemcinin kapsamı dışındadır (plaka belgeye kayıtlı olmalıdır).
   */
  public get daraGuncellemeAcik(): boolean {
    return this.ds.daraGuncellemeAcik();
  }
  /**
   * GEÇİCİ (Legacy kaldırılınca silinir): önceki sürümden kalıp henüz gönderilemeyen çevrimdışı kayıt sayısı. Kayıtlar girişte
   * eski uçlara gönderilir (EskiKuyruk); kaldıkça kalıcı uyarı gösterilir, yeni dökümler engellenmez.
   */
  public eskiKuyrukSayisi = 0;
  /** Bunlardan sonucu belirsiz olanlar (KK-GUID-1: yeniden gönderilmez). */
  public eskiBelirsizSayisi = 0;
  /** Dökümün yapıldığı depolama alanı (Guid; ayar ya da oturumdaki kullanıcı alanı). */
  public get depolamaAlanId(): string | null {
    return this.ds.depolamaAlanId();
  }
  public setinterval;
  public speedTestInterval;
  // public tcpInterval;
  public OgsAracId = null;
  public OgsAracMatch = '';
  public countdown: number = 0;
  public countplakadown: number = 0;
  public countdownInterval;
  public countplakadownInterval;
  public clearBelgeTimeout;
  public clearPlakaTimeout;
  public isPulsingGreen: boolean = false;
  public barkodElleGiris: boolean = false;
  public ogsPlakaNo: string = '';

  form = new FormGroup({
    plakaNo: new FormControl(''),
    atikCinsi: new FormControl(''),
    geldigiYer: new FormControl(''),
    gittigiYer: new FormControl(''),
  });

  public state: State = {
    skip: 0,
    take: 19,
  };

  constructor(
    public ds: DataSource,
    private _electronService: ElectronService,
    private ref: ChangeDetectorRef,
    public kantarConfig: KantarConfig,
    public help: helper,
    public modalService: NgbModal,
    private eskiKuyruk: EskiKuyruk,
  ) {
    this.allData = this.allData.bind(this);
    DashboardComponent.componentInstance = this;

    if (this._electronService.ipcRenderer) {
      this._electronService.ipcRenderer.on('kantar', this.onDataKantar);
      this._electronService.ipcRenderer.on('hgs', this.onDataHgs);
      this._electronService.ipcRenderer.on('plaka', this.onDataPlaka);
      // this._electronService.ipcRenderer.on('pingHybs', this.pingOffline);
    }
    window.addEventListener('online', () => {
      this.formData.IsOffline = false;
      setTimeout(() => this.BindGrid(), 5000);
    });

    window.addEventListener('offline', () => {
      this.formData.IsOffline = true;
    });
  }
  public virtual: any = {
    itemHeight: 28,
  };
  ngOnInit(): void {
    this.initializeFormData();

    var now = new Date();
    this.basTar = new Date(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0),
    );

    this.bitTar = new Date(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0),
    );

    this.afterInit();
  }

  async afterInit() {
    await this.BindForm();
    this.BindGrid();
    if (!this.kantarConfig.serbestDokum) {
      onScan.attachTo(document, {
        onScan: function (sScanned) {
          console.log(sScanned);
          if (sScanned.includes('B')) {
            sScanned = sScanned.replaceAll('B', '').replace('*', '-');

            this.barcode = '';
            const component = DashboardComponent.componentInstance;
            component.belgeNoFromBarcode(sScanned);

            component.ref.detectChanges();
          }
        },
        minLength: 1,
        keyCodeMapper: function (oEvent) {
          let decodedChar = onScan.decodeKeyEvent(oEvent);

          if (oEvent.code.includes('Digit')) {
            decodedChar = decodedChar + 'B';
          }

          if (oEvent.keyCode === 56 && oEvent.shiftKey) {
            return '*';
          } else if (oEvent.keyCode === 223 && !oEvent.shiftKey) {
            return '*';
          } else if (oEvent.keyCode === 106) {
            return '*';
          } else if (oEvent.keyCode === 189 && !oEvent.shiftKey) {
            return '-';
          } else if (oEvent.keyCode === 109) {
            return '-';
          } else if (oEvent.keyCode === 13 || oEvent.keyCode === 9) {
            return 'Enter';
          }
          return decodedChar;
        },
      });
    }
  }

  ngOnDestroy() {
    if (!this.kantarConfig.serbestDokum) {
      onScan.detachFrom(document);
    }
    clearInterval(this.setinterval);
    clearInterval(this.speedTestInterval);
    // clearInterval(this.tcpInterval)
    this.Intervalclear(3);
  }

  @HostListener('window:keydown', ['$event'])
  keyEvent(event: KeyboardEvent) {
    if (this.kantarConfig.serbestDokum) {
      return;
    }
    const allowedCharactersRegex = /[0-9akf-]/i;
    if (event.key == 'Enter' && this.barkodElleGiris) {
      this.barcode = this.barcode.replace(/[^0-9akf-]/gi, '');
      console.log('Klavye Girişi: ' + this.barcode);
      this.belgeNoFromBarcode(this.barcode);

      this.barcode = '';
      return;
    }
    if (event.key.length === 1 && allowedCharactersRegex.test(event.key)) {
      this.barcode += event.key;
    }
  }

  public async belgeNoFromBarcode(code) {
    this.formData.Tonaj = 0;
    this.isLoading = true;
    console.log('Belgeyi Okutunca Parse Edilen Yer: ' + code);
    this.formData.BarkodNo = '';
    this.barcode = '';
    var barkodKontrol = code
      .replaceAll('Shift', '')
      .replaceAll('Control', '')
      .replaceAll('*', '-')
      .replaceAll('B', '')
      .toUpperCase();

    if (
      barkodKontrol.includes('KF-') &&
      barkodKontrol.includes('-KF')
    ) // KAMU FİŞ
    {
      this.barkodTuru = 'Kamu Fiş';
      var indexStart = barkodKontrol.indexOf('KF-');
      var indexEnd = barkodKontrol.indexOf('-KF');
      var fisTeslimId = barkodKontrol.substring(indexStart, indexEnd + 3);
      if (!this.formData.IsOffline) {
        // Bulunamayan / onayı aktif olmayan fiş: sunucu 400 + açıklama döner, ds bildirir (eski: 200 + null).
        var kamuFis = await this.ds.post('kontrol/kamu-fis', {
          fisNo: parseInt(fisTeslimId.split('-')[1]),
        });
        if (kamuFis.success) kamuFis.data = kontrolGorunumu(kamuFis.data);
        if (kamuFis.success) {
          this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
            kamuFis.data.Araclar.some((a) => a.PlakaNo == x.PlakaNo),
          );
          if (
            this.formData.AracId != null &&
            kamuFis.data.Araclar.filter(
              (x) => x.AracId == this.formData.AracId,
            )[0] == null
          ) {
            this.formData.AracId = null;
            this.formData.Dara = 0;
            this.Intervalclear(2);
          }
          this.belgeInterval();
          this.formData.FirmaAdi = kamuFis.data.FirmaAdi;
        } else {
          this.ddPlaka.f_list = [];
          this.formData.FirmaAdi = null;
          this.formData.Dara = 0;
          this.formData.BarkodNo = '';
          this.barcode = '';
        }
      } else {
        // Barkoddaki sayı basılı fiş numarasıdır (KF-{FisNo}-KF).
        var kamuFisListesi = this.kamuFisListesi.filter(
          (x) => x.FisNo == fisTeslimId.split('-')[1],
        )[0];
        if (kamuFisListesi != undefined && kamuFisListesi != null) {
          this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
            kamuFisListesi.Araclar.some((a) => ayniKimlik(a, x.AracId)),
          );
          this.belgeInterval();
          this.formData.FirmaAdi =
            kamuFisListesi.FirmaAdi ||
            this.ddFirma.list.filter((x) => ayniKimlik(x.FirmaId, kamuFisListesi.FirmaId))[0]?.FirmaAdi;
        } else {
          this.ddPlaka.f_list = [];
          this.formData.FirmaAdi = null;
          this.formData.BarkodNo = '';
          this.barcode = '';
          Notiflix.Notify.failure('HATALI/KULLANILMIŞ KAMUFİŞ NO');
          return;
        }
      }
      this.formData.BelgeNo = fisTeslimId;
      this.formData.BarkodNo = fisTeslimId;
    } else if (barkodKontrol.includes('-') && barkodKontrol.includes('A')) {
      // KABUL BELGESİ
      this.barkodTuru = 'Kabul Belgesi';
      var barkodBelge = this.getBelgeNo(barkodKontrol);

      if (this.formData.IsOffline) {
        var tasimaKabulKontrol = this.tasimaKabulListesi.filter(
          (x) => x.BelgeNo == barkodBelge,
        )[0];
        if (tasimaKabulKontrol != undefined && tasimaKabulKontrol != null) {
          this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
            tasimaKabulKontrol.IlceBelediyeler_TasimaKabul_Araclar.some(
              (a) => a.PlakaNo == x.PlakaNo,
            ),
          );
          this.belgeInterval();
          this.formData.FirmaAdi = tasimaKabulKontrol.FirmaAdi;
        } else {
          this.formData.BarkodNo = '';
          this.barcode = '';
          this.formData.FirmaAdi = null;
          this.formData.Dara = 0;
          Notiflix.Notify.failure('Belge Bulunamadı.');
          return;
        }
      } else {
        if (this.formData.BelgeNo != barkodBelge || this.barkodElleGiris) {
          // Bulunamayan belge: sunucu 400 + açıklama döner, ds bildirir (eski: 200 + null).
          var kabulListesiSorgu = await this.ds.post('kontrol/belge', {
            belgeNo: barkodBelge,
          });
          if (kabulListesiSorgu.success)
            kabulListesiSorgu.data = tkbGorunumu(kabulListesiSorgu.data);
          if (kabulListesiSorgu.success) {
            if (
              !ayniKimlik(this.depolamaAlanId, kabulListesiSorgu.data.DepolamaAlanId) &&
              kabulListesiSorgu.data.DepolamaAlanId != undefined &&
              kabulListesiSorgu.data.DepolamaAlanId != null
            ) {
              Notiflix.Notify.warning(
                'Bu belge farklı depolama alanı için düzenlenmiştir. Döküm kaydını onaylıyor musunuz?',
              );
              // this.ds.postNoMess(`${this.url}/Tanimlar/Log?referanceId=${0}&logText=${barkodBelge} belgesi ${this.kantarConfig.kantarAdi} depolama alanına gelmiştir&logType=Kantar Farklı Depolama Alanı&data=null`, {
              //   referanceId: 0,
              //   logText: `${barkodBelge} belgesi ${this.kantarConfig.kantarAdi} depolama alanına gelmiştir`,
              //   logType: 'Kantar Farklı Depolama Alanı Kontrolü',
              //   data: null
              // });
            }
            this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
              kabulListesiSorgu.data.Araclar.some(
                (a) => a.PlakaNo == x.PlakaNo,
              ),
            );
            if (
              this.formData.AracId != null &&
              kabulListesiSorgu.data.Araclar.filter(
                (x) => x.AracId == this.formData.AracId,
              )[0] == null
            ) {
              this.formData.AracId = null;
              this.formData.Dara = 0;
              this.Intervalclear(2);
            }
            this.belgeInterval();
            this.formData.FirmaAdi = kabulListesiSorgu.data.FirmaAdi;
          } else {
            // Hata metni sunucudan (ds bildirdi).
            this.formData.BarkodNo = '';
            this.formData.BelgeNo = '';
            this.barcode = '';
            this.formData.FirmaAdi = null;
            return;
          }
        }
      }

      this.formData.BelgeNo = barkodBelge;
      this.formData.BarkodNo = barkodKontrol;
    } else if (!barkodKontrol.includes('-') && barkodKontrol.includes('A')) {
      // NAKİT DÖKÜM

      this.barkodTuru = 'Nakit Döküm';
      var firmId = barkodKontrol.split('A')[1];
      if (this.formData.IsOffline) {
        // Barkoddaki firma numarası önbellekteki FirmaNo ile (Firmalar.OwnerId; çevrimiçi kontrolle aynı eşleme).
        var firma = nakitFirmaBul(this.ddFirma.f_list, firmId);
        if (firma == null) {
          this.formData.BarkodNo = '';
          this.barcode = '';
          Notiflix.Notify.failure('Firma Bulunamadı');
          return;
        } else {
          var araclist = this.ddPlaka.list;
          var arac = araclist.filter((x) => x.FirmaAdi == firma.FirmaAdi);
          if (arac == null) {
            this.formData.BarkodNo = '';
            this.barcode = '';
            Notiflix.Notify.failure('Firmaya ait araç bulunamadı');
            return;
          }
          this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
            arac.some((a) => a.PlakaNo == x.PlakaNo),
          );
          this.belgeInterval();
          this.formData.BelgeNo = barkodKontrol;
          this.formData.FirmaAdi = firma.FirmaAdi;
        }
      } else {
        // Barkoddaki firma numarası; bulunamazsa sunucu 400 + açıklama döner (ds bildirir).
        var nakitDokum = await this.ds.post('kontrol/nakit', { firmaNo: firmId });
        if (nakitDokum.success) nakitDokum.data = kontrolGorunumu(nakitDokum.data);
        if (nakitDokum.success) {
          this.belgeInterval();
          this.formData.BelgeNo = barkodKontrol;
          this.formData.BarkodNo = barkodKontrol;
          this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
            nakitDokum.data.Araclar.some((a) => a.PlakaNo == x.PlakaNo),
          );
          if (
            this.formData.AracId != null &&
            nakitDokum.data.Araclar.filter(
              (x) => x.AracId == this.formData.AracId,
            )[0] == null
          ) {
            this.formData.AracId = null;
            this.formData.Dara = 0;
            this.Intervalclear(2);
          }
          this.formData.FirmaAdi = nakitDokum.data.FirmaAdi;
        } else {
          this.formData.BarkodNo = '';
          this.formData.BelgeNo = '';
          this.barcode = '';
          this.formData.FirmaAdi = null;
        }
      }
    } else if (barkodKontrol.includes('-') && !barkodKontrol.includes('A')) {
      // ÇOKLU KABUL BELGESİ
      this.barkodTuru = 'Kabul Belgesi';
      var barkodBelge = this.getBelgeNo(barkodKontrol);
      if (this.formData.IsOffline) {
        var tasimaKabulKontrol = this.tasimaKabulListesi.filter(
          (x) => x.BelgeNo == barkodKontrol,
        )[0];
        if (tasimaKabulKontrol != undefined && tasimaKabulKontrol != null) {
          this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
            tasimaKabulKontrol.IlceBelediyeler_TasimaKabul_Araclar.some(
              (a) => a.PlakaNo == x.PlakaNo,
            ),
          );
          this.belgeInterval();
          this.formData.FirmaAdi = tasimaKabulKontrol.FirmaAdi;
        } else {
          this.formData.BarkodNo = '';
          this.barcode = '';
          this.formData.FirmaAdi = null;
          this.formData.Dara = 0;
          Notiflix.Notify.failure('Belge Bulunamadı.');
          return;
        }
      } else {
        if (this.formData.BelgeNo != barkodBelge || this.barkodElleGiris) {
          // Bulunamayan belge: sunucu 400 + açıklama döner, ds bildirir (eski: 200 + null).
          var kabulListesiSorgu = await this.ds.post('kontrol/belge', {
            belgeNo: barkodBelge,
          });
          if (kabulListesiSorgu.success)
            kabulListesiSorgu.data = tkbGorunumu(kabulListesiSorgu.data);
          if (kabulListesiSorgu.success) {
            if (
              !ayniKimlik(this.depolamaAlanId, kabulListesiSorgu.data.DepolamaAlanId) &&
              kabulListesiSorgu.data.DepolamaAlanId != undefined &&
              kabulListesiSorgu.data.DepolamaAlanId != null
            ) {
              Notiflix.Notify.warning(
                'Bu belge farklı depolama alanı için düzenlenmiştir. Döküm kaydını onaylıyor musunuz?',
              );
              // this.ds.postNoMess(`${this.url}/Tanimlar/Log?referanceId=${0}&logText=${barkodBelge} belgesi ${this.kantarConfig.kantarAdi} depolama alanına gelmiştir&logType=Kantar Farklı Depolama Alanı&data=null`, {
              //   referanceId: 0,
              //   logText: `${barkodBelge} belgesi ${this.kantarConfig.kantarAdi} depolama alanına gelmiştir`,
              //   logType: 'Kantar Farklı Depolama Alanı Kontrolü',
              //   data: null
              // });
            }
            this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
              kabulListesiSorgu.data.Araclar.some(
                (a) => a.PlakaNo == x.PlakaNo,
              ),
            );
            if (
              this.formData.AracId != null &&
              kabulListesiSorgu.data.Araclar.filter(
                (x) => x.AracId == this.formData.AracId,
              )[0] == null
            ) {
              this.formData.AracId = null;
              this.formData.Dara = 0;
              this.Intervalclear(2);
            }
            this.belgeInterval();
            this.formData.FirmaAdi = kabulListesiSorgu.data.FirmaAdi;
          } else {
            // Hata metni sunucudan (ds bildirdi).
            this.formData.BarkodNo = '';
            this.formData.BelgeNo = '';
            this.barcode = '';
            this.formData.FirmaAdi = null;
            return;
          }
        }
      }

      this.formData.BelgeNo = barkodKontrol;
      this.formData.BarkodNo = barkodKontrol;
    } else if (!barkodKontrol.includes('-') && !barkodKontrol.includes('A')) {
      // ÇOKLU NAKİT DÖKÜM
      this.barkodTuru = 'Nakit Döküm';
      if (this.formData.IsOffline) {
        var firma = nakitFirmaBul(this.ddFirma.f_list, barkodKontrol);
        if (firma == null) {
          this.formData.BarkodNo = '';
          this.barcode = '';
          Notiflix.Notify.failure('Firma Bulunamadı');
          return;
        } else {
          var araclist = this.ddPlaka.list;
          var arac = araclist.filter((x) => x.FirmaAdi == firma.FirmaAdi);
          if (arac == null) {
            this.formData.BarkodNo = '';
            this.barcode = '';
            Notiflix.Notify.failure('Firmaya ait araç bulunamadı');
            return;
          }
          this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
            arac.some((a) => a.PlakaNo == x.PlakaNo),
          );
          this.belgeInterval();
          this.formData.BelgeNo = barkodKontrol;
          this.formData.FirmaAdi = firma.FirmaAdi;
        }
      } else {
        var nakitDokum = await this.ds.post('kontrol/nakit', { firmaNo: barkodKontrol });
        if (nakitDokum.success) nakitDokum.data = kontrolGorunumu(nakitDokum.data);
        if (nakitDokum.success) {
          this.belgeInterval();
          this.formData.BelgeNo = barkodKontrol;
          this.formData.BarkodNo = barkodKontrol;
          this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
            nakitDokum.data.Araclar.some((a) => a.PlakaNo == x.PlakaNo),
          );
          if (
            this.formData.AracId != null &&
            nakitDokum.data.Araclar.filter(
              (x) => x.AracId == this.formData.AracId,
            )[0] == null
          ) {
            this.formData.AracId = null;
            this.formData.Dara = 0;
            this.Intervalclear(2);
          }
          this.formData.FirmaAdi = nakitDokum.data.FirmaAdi;
        } else {
          this.formData.BarkodNo = '';
          this.formData.BelgeNo = '';
          this.barcode = '';
          this.formData.FirmaAdi = null;
        }
      }
    }
    this.ddPlakaBelgeFilter = [];
    this.ddPlaka.f_list.forEach((element) => {
      this.ddPlakaBelgeFilter.push(element);
    });

    if (this.barkodTuru == 'Kamu Fiş' || this.barkodTuru == 'Nakit Döküm') {
      this.plakaDisable = false;
    } else {
      if (this.depolamaAlani.DepoalamaAlani.OgsAktif) {
        this.plakaDisable = true;
      } else {
        this.plakaDisable = false;
      }
    }

    this.GecmisIzleme(2);
    if (this.OgsAracId != null) {
      this.plakaChange(this.OgsAracId);
    }
    this.isLoading = false;
  }

  getBelgeNo(readed: any) {
    var index = Math.max(readed.indexOf('*'), readed.indexOf('-'));
    if (index < 0) return '';

    var left = '';
    for (let i = index - 1; i >= 0; i--) {
      const c = readed[i];
      if (c >= '0' && c <= '9') left = c + left;
      else break; //2
    }

    var right = readed.substring(index, index + 5); //-2023

    return left + right;
  }

  public plakaChange(aracId) {
    const arac = this.ddPlaka.list.filter((x) => x.AracId == aracId)[0];

    if (arac != undefined && arac != null) {
      var aracEkliMi = this.ddPlaka.f_list.filter(
        (x) => x.AracId == arac.AracId,
      )[0];

      if (aracEkliMi == null || aracEkliMi == undefined) {
        this.formData.AracId = null;
        this.formData.Dara = 0;
        return;
      }

      if (!this.kantarConfig.serbestDokum) {
        if (this.barkodTuru == 'Nakit Döküm' && this.formData.Tonaj > 80000) {
          if (!arac.AracTakipVarmi) {
            this.aracTakipKontrol = false;
            this.Intervalclear(2);
            Notiflix.Notify.failure('Araç Takip Sözleşmesi Yoktur.');
            return;
          } else if (arac.TasimaIzinAktif == 'Pasif') {
            this.aracTakipKontrol = false;
            this.Intervalclear(2);
            Notiflix.Notify.failure('Taşıma İzin Süresi Dolmuştur');
            return;
          }
        } else if (this.barkodTuru != 'Nakit Döküm') {
          if (!arac.AracTakipVarmi) {
            this.aracTakipKontrol = false;
            this.Intervalclear(2);
            Notiflix.Notify.failure('Araç Takip Sözleşmesi Yoktur.');
            return;
          } else if (arac.TasimaIzinAktif == 'Pasif') {
            this.aracTakipKontrol = false;
            this.Intervalclear(2);
            Notiflix.Notify.failure('Taşıma İzin Süresi Dolmuştur');
            return;
          }
        }
      }

      // Uyarı belediyeye göre sunucuda yönetilir (kapalıysa IsDaraDegisimi false gelir).
      if (
        arac.IsDaraDegisimi &&
        this.formData.AracId != null &&
        this.formData.AracId != this.OgsAracId
      ) {
        Notiflix.Notify.warning('Aracın Darasını Güncelleyiniz');
      }

      if (this.formData.BelgeNo == '' || this.formData.BelgeNo == null) {
        this.formData.BarkodNo = '';
        this.barcode = '';
      }

      this.GecmisIzleme(1);

      this.plakaInterval();

      if (this.OgsAracId == null || this.OgsAracId == '') {
        this.ogsPlakaNo = '';
      }

      this.formData.AracId = aracId;
      this.aracTakipKontrol = true;
      this.formData.Dara = arac.Dara;
      if (this.kantarConfig.serbestDokum) {
        this.formData.FirmaAdi = arac.FirmaAdi || 'SERBEST DÖKÜM';
      }
      this.OgsAracId = null;
    }
  }

  private async GecmisIzleme(type) {
    if (this.kantarConfig.serbestDokum) {
      return;
    }
    if (
      type === 1 &&
      (this.OgsAracId == this.formData.AracId || this.formData.BelgeNo == null)
    ) {
      return;
    } else if (type === 2 && this.formData.AracId == null) {
      return;
    }
    const arac = this.ddPlaka.list.filter(
      (x) => x.AracId == this.formData.AracId,
    )[0];
    if (!arac?.AracTakipId || AppNetworkStatus.isOffline) {
      return;
    }
    // Yalnız uyarı: sonucu beklenmez, dökümü engellemez (hata sessiz).
    this.ds
      .post(
        'rapor/gecmis-izleme',
        {
          aracTakipId: arac.AracTakipId,
          baslangic: moment().subtract(1, 'hours').format(),
          bitis: moment().format(),
        },
        false,
        true,
      )
      .then((result) => {
        const ilk = result.success && result.data?.length > 0 ? result.data[0] : null;
        if (ilk && ilk.belgeNo != this.formData.BelgeNo) {
          Notiflix.Notify.warning(
            `${moment(new Date()).format('DD/MM/YYYY')} tarihinde ${ilk.belgeNo} numaralı geçiş tespit edilmiştir`,
          );

          this.ds.islemLogu(
            ` ${arac?.PlakaNo} Plakası için ${ilk.belgeNo} nolu belge geçişi beklenirken ${this.formData.BelgeNo} nolu belge ile geçiş yapılmaya çalışıldı`,
            'Kantar Belge Uyarısı',
          );
        }
      })
      .catch((error) => {
        console.error('İşlem sırasında bir hata oluştu: ', error);
      });
  }

  /**
   * İG-K8: saatlik 10 MB hız testi. Arka planda çalışır, sonucu beklenmez (döküm kaydını geciktirmez); saatlik sınır
   * localStorage zaman damgasıyla korunur. Sonuç ve hata işlem geçmişine eski metinle yazılır.
   */
  public SpeedTest() {
    var speedTarih = localStorage.getItem('speedTest');
    if (speedTarih == null) {
      localStorage.setItem('speedTest', new Date().toString());
      return;
    }
    if (new Date(speedTarih).getTime() + 3600000 >= new Date().getTime()) return;
    if (AppNetworkStatus.isOffline) return;
    localStorage.setItem('speedTest', new Date().toString());
    this.ds
      .hizTesti()
      .then((apiSaniye) => {
        const dosyaBoyut = 10 * 1024 * 1024; // 10mb dosyayı byte a çeviriyorum
        const speedMbps = (dosyaBoyut * 8) / (apiSaniye * 1000 * 1000);

        // DEPOLAMA ALANI YAZILACAK LOGA
        const logMsg = `${this.kantarConfig.kantarAdi} depolama alanında ${speedMbps.toFixed(2)} mbps speed test tespit edilmiştir`;
        this.ds.islemLogu(logMsg, 'Kantar Speed Test Hesabı');
      })
      .catch((error) => {
        console.error('Hız testi sırasında bir hata oluştu:', error);
        this.ds.islemLogu(
          `Hız testi sırasında hata oluştu: ${error?.message}`,
          'Kantar Speed Test Hata',
        );
      });
  }

  /** Araç listesi (İG-K7 artımlı senkron); seçim listeleri yeni nesnelerle güncellenir. */
  private async aracListesiniYenile(tam = false, sessiz = false) {
    const liste = (await this.ds.senkron('liste/arac', 'arac', 'aracId', tam, sessiz)).map(aracGorunumu);
    this.listeyiGuncelle(this.ddPlaka, liste);
    this.ddTumPlakalar = liste;
  }

  private listeyiGuncelle(dd: DropdownProps, liste: any[]) {
    const filtresiz = dd.f_list === dd.list;
    dd.list = liste;
    if (filtresiz) dd.f_list = liste;
  }

  /**
   * Çevrimdışı önbellek listeleri (İG-K7): araç ve firma artımlı; aktif taşıma kabul belgeleri ve kamu fişleri sunucudan her
   * istekte tam liste gelir (önbellek değiştirilir). Silinen / pasifleşen / süresi dolan kayıtlar önbellekten çıkar.
   */
  private async listeleriYenile(tam: boolean, sessiz: boolean) {
    const [araclar, firmalar, tkb, kamuFis] = await Promise.all([
      this.ds.senkron('liste/arac', 'arac', 'aracId', tam, sessiz),
      this.ds.senkron('tanim/firmalar', 'firma', 'firmaId', tam, sessiz),
      this.kantarConfig.serbestDokum
        ? Promise.resolve([])
        : this.ds.senkron('liste/aktif-tkb', 'aktifTkb', 'belgeId', tam, sessiz),
      this.kantarConfig.serbestDokum
        ? Promise.resolve([])
        : this.ds.senkron('liste/kamu-fisleri', 'kamuFis', 'fisTeslimId', tam, sessiz),
    ]);
    return {
      araclar: araclar.map(aracGorunumu),
      firmalar: firmalar.map(firmaGorunumu),
      tkb: tkb.map(tkbGorunumu),
      kamuFis: kamuFis.map(kamuFisSatiriGorunumu),
    };
  }

  public async BindForm() {
    this.barkodElleGiris = this.kantarConfig.barkodOkuyucu;
    // Belediye yetenekleri (ceza / İ.ATK) ve logo: girişten / açılıştan sonra bir kez (önbellekli, sessiz).
    this.ds.belediyeYenile().then(() => this.ref.detectChanges()).catch(() => { });

    this.isLoading = true;

    const alanId = this.depolamaAlanId;
    if (!alanId) {
      Notiflix.Notify.failure(
        'Depolama alanı tanımlı değil. Kantar ayarlarında depolama alanı kimliğini giriniz.',
      );
    }
    const [listeler, depolamaAlaniData] = await Promise.all([
      this.listeleriYenile(true, false),
      alanId
        ? this.ds.onbellekliGet('tanim/depolama-alani', 'depolamaAlani', {
          depolamaAlanId: alanId,
        })
        : Promise.resolve(null),
    ]);
    if (this.kantarConfig.serbestDokum) {
      const urunData = ((await this.ds.onbellekliGet<any[]>(
        'tanim/atik-cinsleri',
        'atikCinsleri',
      )) ?? []).map(atikCinsiGorunumu);
      // Mardin Geldiği,Gittiği Yer
      this.ddGeldigiGittigiYer = await this.ds.onbellekliGet(
        'tanim/geldigi-gittigi-yer',
        'geldigiGittigiYer',
      );

      this.ddGeldigiYer = this.ddGeldigiGittigiYer?.geldigiYerler ?? [];
      this.ddGittigiYer = this.ddGeldigiGittigiYer?.gittigiYerler ?? [];

      this.ddUrunData = new DropdownProps('AtikCinsi', urunData);
    }

    this.ddPlaka = new DropdownProps('PlakaNo', listeler.araclar);
    this.ddTumPlakalar = this.ddPlaka.list;
    this.ddFirma = new DropdownProps('FirmaAdi', listeler.firmalar);
    this.kamuFisListesi = listeler.kamuFis;
    this.tasimaKabulListesi = listeler.tkb;
    this.isLoading = false;

    this.depolamaAlani = depolamaAlaniGorunumu(depolamaAlaniData);
    if (this.kantarConfig.serbestDokum) {
      this.plakaDisable = false;
    } else if (
      this.depolamaAlani &&
      this.depolamaAlani.DepoalamaAlani != null
    ) {
      if (this.depolamaAlani.DepoalamaAlani.OgsAktif) {
        this.plakaDisable = true;
      }
    }

    // 5 dakikada bir artımlı senkron (sonrasi = son yanıtın zamanı).
    this.setinterval = setInterval(async () => {
      const yeni = await this.listeleriYenile(false, true);
      this.listeyiGuncelle(this.ddPlaka, yeni.araclar);
      this.ddTumPlakalar = yeni.araclar;
      this.listeyiGuncelle(this.ddFirma, yeni.firmalar);
      if (!this.kantarConfig.serbestDokum) {
        this.tasimaKabulListesi = yeni.tkb;
        this.kamuFisListesi = yeni.kamuFis;
      }
      console.clear();
    }, 300000);

    this.SpeedTest();
  }

  public async BindGrid() {
    if (this.formData.firmaId == undefined) {
      this.formData.firmaId = '';
    }
    this.clearSelections();
    if (this.basTar != undefined && this.bitTar != undefined) {
      // Geri kazanım, evsel ve sanayi satırları yeni sözleşmede yoktur (KK22); kutular yalnız görünür kalır.
      const params: any = {
        baslangic: moment(this.basTar).format('YYYY-MM-DD'),
        bitis: moment(this.bitTar).format('YYYY-MM-DD'),
        ozel: this.raporTuru.ozel,
        dokumFisi: this.raporTuru.dokumfisi,
        kamuFis: this.raporTuru.kamufis,
        manuel: this.raporTuru.manueldokum,
      };
      if (this.formData.firmaId) params.firmaId = this.formData.firmaId;
      if (this.depolamaAlanId) params.depolamaAlanId = this.depolamaAlanId;

      this.isLoading = true;
      let satirlar: any[];
      if (AppNetworkStatus.isOffline) {
        satirlar = this.ds.onbellekOku<any[]>('dokumRaporu') ?? [];
      } else {
        const r = await this.ds.get<any[]>('rapor/dokum', params);
        if (r.success) {
          satirlar = (r.data ?? []).map(raporSatiriGorunumu);
          this.ds.onbellekYaz('dokumRaporu', satirlar);
        } else {
          satirlar = r.ag ? this.ds.onbellekOku<any[]>('dokumRaporu') ?? [] : [];
        }
      }
      satirlar.forEach((x) => {
        if (x.sort == null) x.sort = 1;
      });
      this.list = satirlar;
      this.isLoading = false;

      // Offline kayıtların grid de sürekli gösteriminin sağlanması (dara kayıtları gösterilmez).
      const kuyruk = this.ds.kuyruk();
      this.eskiKuyrukSayisi = kuyruk.filter((x) => x && x.v !== 2).length;
      this.eskiBelirsizSayisi = kuyruk.filter((x) => x && x.v !== 2 && x.eskiBelirsiz).length;
      kuyruk.forEach((element) => {
        const satir = element.v === 2 ? element.gorunum : element.data;
        if (!satir) return;
        satir.sort = 0;
        this.list.push(satir);
      });
      this.list = this.list.sort(function (a, b) {
        if (b.sort == a.sort)
          return (
            new Date(b.IslemTarihi).getTime() -
            new Date(a.IslemTarihi).getTime()
          );
        else return a.sort - b.sort;
      });
      this.view = process(this.list, this.state);
      this.total = aggregateBy(this.list, [
        { field: 'Tonaj', aggregate: 'sum' },
        { field: 'Tutar', aggregate: 'sum' },
      ]);
    }
  }

  public Intervalclear(type) {
    if (type === 1) {
      this.formData.BelgeNo = '';
      this.formData.FirmaAdi = null;
      this.countdown = 0;
      clearInterval(this.countdownInterval);
      // this.formData.AracId = null;
      // this.formData.Dara = 0;
      // this.countplakadown = 0;
      // clearInterval(this.countplakadownInterval);

      return;
    } else if (type === 2) {
      this.formData.AracId = null;
      this.formData.Dara = 0;
      this.countplakadown = 0;
      clearInterval(this.countplakadownInterval);
      return;
    } else if (type === 3) {
      this.formData.BelgeNo = '';
      this.formData.FirmaAdi = null;
      this.countdown = 0;
      this.formData.AracId = null;
      this.formData.Dara = 0;
      this.countplakadown = 0;
      clearInterval(this.countdownInterval);
      clearInterval(this.countplakadownInterval);
      return;
    }
  }

  public belgeInterval() {
    if (this.kantarConfig.serbestDokum) {
      return;
    }
    this.Intervalclear(1);
    this.countdown = 30;
    this.countdownInterval = setInterval(() => {
      this.countdown--;
      if (this.countdown <= 0) {
        this.Intervalclear(1);
      }
    }, 1000);
  }

  public plakaInterval() {
    if (this.kantarConfig.serbestDokum) {
      return;
    }
    this.Intervalclear(2);
    this.countplakadown = 30;
    this.countplakadownInterval = setInterval(() => {
      this.countplakadown--;
      this.ref.detectChanges();
      if (this.countplakadown <= 0) {
        this.OgsAracMatch = '';
        this.ogsPlakaNo = '';
        this.Intervalclear(2);
        this.ref.detectChanges();
      }
    }, 1000);
  }

  public initializeFormData() {
    var IsOfflineBackUp = this.formData?.IsOffline;
    this.formData = {};
    this.formData.IsOffline = IsOfflineBackUp ?? AppNetworkStatus.isOffline;
    this.formData.BarkodNo = '';
    this.formData.Tonaj = 0;
    this.barcode = '';
    this.ref.detectChanges();
    for (const property in this.emptyFormData)
      this.formData[property] = this.emptyFormData[property];
    if (this.kantarConfig && this.kantarConfig.serbestDokum) {
      if (this.ddPlaka) {
        this.ddPlaka.f_list = this.ddPlaka.list;
      }
    }
    this.ref.detectChanges();
  }

  public onCellClick(a) {
    this.selectedItem = a.dataItem;
  }

  public dataStateChange(state: DataStateChangeEvent): void {
    this.state = state;
    this.view = process(this.list, this.state);
  }

  public rowCallback = (context: RowClassArgs) => {
    if (context.dataItem.isOffline == true) {
      return { offline: true };
    } else if (context.dataItem.HafriyatDokumId == null) {
      return { localData: true };
    } else return null;
  };

  async excel() {
    this.grid.saveAsExcel();
  }

  async cezaYaz(item) {
    const willDelete = await Swal.fire({
      title: `Ceza Yazmak İstediğinize Emin Misiniz?`,
      type: 'warning',
      showCloseButton: false,
      showCancelButton: true,
      allowOutsideClick: false,
      cancelButtonText: 'Hayır',
      confirmButtonText: 'Evet',
    });

    if (willDelete.value != true) return;

    this.isLoading = true;
    // KK8: yalnız ceza yeteneği olan belediyede; diğerinde sunucu 400 + açıklama döner.
    var result = await this.ds.post(`dokum/${item.HafriyatDokumId}/ceza`, null, false);
    this.isLoading = false;
    if (result.success) {
      this.gridToPrint(item);
      this.BindGrid();
    }
    this.selectedItem = null;
  }

  async copAtigiYaz(item) {
    const willDelete = await Swal.fire({
      title: `İnşaat Atığı Yazmak İstediğinize Emin Misiniz?`,
      type: 'warning',
      showCloseButton: false,
      showCancelButton: true,
      allowOutsideClick: false,
      cancelButtonText: 'Hayır',
      confirmButtonText: 'Evet',
    });

    if (willDelete.value != true) return;

    this.isLoading = true;
    var result = await this.ds.post(`dokum/${item.HafriyatDokumId}/insaat-atigi`, null, false);
    this.isLoading = false;
    if (result.success) {
      this.BindGrid();
    }
    this.selectedItem = null;
  }

  public allData(): ExcelExportData {
    var excelList = this.list;
    for (var item of excelList) {
      item.IslemTarihi = moment(new Date(item.IslemTarihi)).format(
        'DD/MM/yyyy HH:mm',
      );
    }
    const result: ExcelExportData = process(excelList, {});
    return result;
  }

  /** Fiş yazdırma: data fiş şablonu alanlarıyla gelir (çevrimdışı kayıt ya da `fisYazdirmaVerisi` ile eşlenmiş döküm yanıtı). */
  public responseToPrint(print) {
    if (print == null) return;

    if (this._electronService.ipcRenderer)
      this._electronService.ipcRenderer.send('onprint', [print]);

    this.clearSelections();
  }

  public gridToPrint(data) {
    if (data == null) return;
    else if (data.KamuFis === true) return;
    else if (data.belirsiz) return;
    // İG-K24: sunucu onayı olmayan (429 ile kuyruğa alınmış) kayıtta fiş yok; gönderildikten sonra sunucu kaydı yazdırılır.
    else if (data.sunucuOnayiYok) {
      Notiflix.Notify.info('Kayıt henüz sunucu tarafından onaylanmadı; fiş, kayıt gönderildikten sonra yazdırılabilir.');
      return;
    }

    var print = {
      KantarAdi: JSON.parse(window.localStorage.getItem('kantarConfig'))
        .kantarAdi,
      // Basılı fiş numarası (kayıt kimliği Guid'dir).
      HafriyatDokumId: data.FisNo,
      BelgeNo: data.BelgeNo,
      PlakaNo: data.PlakaNo,
      IslemTarihi: moment(new Date(data.IslemTarihi)).format(
        'DD.MM.yyyy HH:mm',
      ),
      FirmaAdi: data.FirmaAdi,
      Dara: data.Dara,
      Tonaj: data.Tonaj + data.Dara,
      NetTonaj: data.Tonaj,
      Tutar: data.Tutar,
      Bakiye: data.Bakiye,
      BelgeMiktari: data.BelgeMiktari,
      BelgeTopDok: data.ToplamDokumMiktari,
      BelgeKalMik: data.BelgeMiktari - data.ToplamDokumMiktari,
      AtikCinsi: this.kantarConfig.serbestDokum ? data.AtikCinsi : '',
      GeldigiYer: this.kantarConfig.serbestDokum ? data.VehicleFrom : '',
      GittigiYer: this.kantarConfig.serbestDokum ? data.VehicleTo : '',
    };
    if (this._electronService.ipcRenderer)
      this._electronService.ipcRenderer.send('onprint', [print]);

    this.clearSelections();
  }

  public clearSelections() {
    this.selectedItem = undefined;
    this.mySelections = [];
  }

  onDataKantar(event, data) {
    console.log(data);
    const component = DashboardComponent.componentInstance;
    component.formData.Tonaj = parseInt(data);
    console.log(component.formData.Tonaj);
    component.ref.detectChanges();
    // setTimeout(() => {
    //   component.save();
    // }, 3000);
  }

  // ─────────────────────────────────────────────────────────────────
  // HGS ETİKET HANDLER — sadece 1001 / 4001 etiketleri işler
  // ─────────────────────────────────────────────────────────────────
  onDataHgs(event, data) {
    const component = DashboardComponent.componentInstance;
    const cleanData = data ? data.toString().trim() : '';

    // Sadece 1001 veya 4001 ile başlayanları işle
    if (!cleanData.startsWith('1001') && !cleanData.startsWith('4001')) {
      console.warn('[HGS] Beklenmeyen format, atlandı:', cleanData);
      return;
    }

    console.log('[HGS] ETİKET =>', cleanData);

    component.isPulsingGreen = true;
    component.ref.detectChanges();
    setTimeout(() => {
      component.isPulsingGreen = false;
      component.ref.detectChanges();
    }, 500);

    const now = Date.now();
    lastTagValue = cleanData;
    lastTagTimeVal = now;

    // Son 5 saniyede PTS plakası okunduysa HGS'nin ezmesini engelle
    const plateActive = now - lastPlateTimeVal < 5000 && lastPlateValue !== '';
    if (plateActive) {
      console.log('[HGS] PTS aktif olduğu için HGS atlandı.');
      component.ref.detectChanges();
      return;
    }

    // OGSEtiket ile eşleştir
    const arac = component.ddTumPlakalar.find(
      (x: any) => x.OGSEtiket === cleanData,
    );

    if (!arac) {
      component.OgsAracMatch = `*(${cleanData}) - Plaka Bulunamadı`;
      component.ogsPlakaNo = cleanData + ' - Eşleşme yok';
      component.ref.detectChanges();
      return;
    }

    component.OgsAracId = arac.AracId;
    component.OgsAracMatch = `*(${cleanData}) - (${arac.PlakaNo})`;
    component.ogsPlakaNo = cleanData + ' - ' + arac.PlakaNo;

    if (
      component.formData.AracId == null ||
      component.formData.AracId !== arac.AracId
    ) {
      component.plakaChange(arac.AracId);
    }
    component.ref.detectChanges();
  }

  // ─────────────────────────────────────────────────────────────────
  // KAMERA PLAKA HANDLER — PlakaTespit.exe JSON plaka verisi işler
  // ─────────────────────────────────────────────────────────────────
  onDataPlaka(event, raw) {
    const component = DashboardComponent.componentInstance;
    const cleanRaw = raw ? raw.toString().trim() : '';

    component.OgsAracMatch = '';
    component.isPulsingGreen = true;
    component.ref.detectChanges();
    setTimeout(() => {
      component.isPulsingGreen = false;
      component.ref.detectChanges();
    }, 500);

    // JSON parse — plate alanını çıkar
    let actualPlate = cleanRaw;
    try {
      if (cleanRaw.startsWith('{')) {
        const parsed = JSON.parse(cleanRaw);
        if (parsed && parsed.plate) {
          actualPlate = parsed.plate;
        }
      }
    } catch (e) {
      // Regex fallback
      const m = cleanRaw.match(/"plate"\s*:\s*"([^"]+)"/);
      if (m && m[1]) {
        actualPlate = m[1];
      }
    }

    if (!actualPlate || actualPlate.length < 3) {
      console.warn('[PTS] Geçersiz plaka verisi:', cleanRaw);
      return;
    }

    console.log('[PTS] PLAKA =>', actualPlate);

    const now = Date.now();
    lastPlateValue = actualPlate;
    lastPlateTimeVal = now;

    // ddTumPlakalar henüz yüklenmediyse beklet
    if (!component.ddTumPlakalar || component.ddTumPlakalar.length === 0) {
      console.warn(
        '[PTS] Araç listesi henüz yüklenmedi, veri atlandı:',
        actualPlate,
      );
      component.OgsAracMatch = `${actualPlate} (PTS) - Liste Yükleniyor`;
      component.ref.detectChanges();
      return;
    }

    // Plaka eşleştir (nokta/boşluk/tire normalize)
    const cleanPlate = actualPlate.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const arac = component.ddTumPlakalar.find((x: any) => {
      if (!x.PlakaNo) return false;
      return (
        x.PlakaNo.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() === cleanPlate
      );
    });

    if (!arac) {
      component.OgsAracMatch = `${actualPlate} (PTS) - Plaka Bulunamadı`;
      component.ogsPlakaNo = actualPlate + ' (PTS) - Eşleşme yok';
      component.ref.detectChanges();
      return;
    }

    component.OgsAracId = arac.AracId;

    // Son 3 saniyede HGS etiketi de okunduysa teyit mesajı ekle
    const tagActive = now - lastTagTimeVal < 3000 && lastTagValue !== '';
    if (tagActive) {
      component.OgsAracMatch = `${arac.PlakaNo} (PTS + HGS ✓)`;
      component.ogsPlakaNo = arac.PlakaNo + ' (PTS + HGS)';
    } else {
      component.OgsAracMatch = `${arac.PlakaNo} (PTS) - HGS Etiketi Bulunamadı`;
      component.ogsPlakaNo = arac.PlakaNo + ' (PTS) - HGS Etiketi Yok';
    }

    if (
      component.formData.AracId == null ||
      component.formData.AracId !== arac.AracId
    ) {
      component.plakaChange(arac.AracId);
    }
    component.ref.detectChanges();
  }

  async daraGuncelle() {
    if (
      this.formData.AracId == null ||
      this.formData.Tonaj == null ||
      this.formData.Tonaj < 1
    ) {
      Notiflix.Notify.failure('Araç veya tonaj bilgisi alınamadı!');
      return;
    }

    const arac = this.ddPlaka.list.filter(
      (x) => x.AracId == this.formData.AracId,
    )[0];

    const willDelete = await Swal.fire({
      title: `${arac.PlakaNo} plakalı aracın darası ${this.formData.Tonaj} kg olarak güncellensin mi?`,
      type: 'warning',
      showCloseButton: false,
      showCancelButton: true,
      allowOutsideClick: false,
      cancelButtonText: 'Hayır',
      confirmButtonText: 'Evet',
    });

    if (willDelete.value != true) return;

    this.isLoading = true;
    var result = await this.ds.daraKaydet(this.formData.AracId, {
      dara: Math.round(Number(this.formData.Tonaj)),
      dokumId: null,
    });
    this.isLoading = false;
    if (result.success) {
      this.initializeFormData();
      await this.aracListesiniYenile();
    }
  }

  async daraGuncelleSerbest(selectedItem) {
    if (this.formData.Tonaj == null || this.formData.Tonaj < 1) {
      Notiflix.Notify.failure('Tonaj bilgisi alınamadı!');
      return;
    }
    if (selectedItem == null) {
      Notiflix.Notify.failure('Ekrandan Kayıt Seçmeniz Gerekmektedir');
      return;
    }
    if (this.formData.AracId == null) {
      Notiflix.Notify.failure('Sağ Taraftaki Plaka kısmından Plaka Seçiniz');
      return;
    }

    const willDelete = await Swal.fire({
      title: `${selectedItem.PlakaNo} plakalı aracın darası ${this.formData.Tonaj} kg olarak güncellensin mi?`,
      type: 'warning',
      showCloseButton: false,
      showCancelButton: true,
      allowOutsideClick: false,
      cancelButtonText: 'Hayır',
      confirmButtonText: 'Evet',
    });

    if (willDelete.value != true) return;

    this.isLoading = true;
    // KK4: döküm darası (seçili kayıt) yalnız serbest döküm modunda; karar sunucudadır.
    var result = await this.ds.daraKaydet(this.formData.AracId, {
      dara: Math.round(Number(this.formData.Tonaj)),
      dokumId: selectedItem.HafriyatDokumId,
    });
    this.isLoading = false;
    if (result.success) {
      await this.aracListesiniYenile();
      this.BindGrid();
    }
  }

  async save() {
    var sahaId = null;
    if (this.depolamaAlani.Saha.length > 0) {
      // Depolama Alanı Altında Saha varsa Saha seçilir
      const modalRef = this.help.openModal(
        this.modalService,
        SahaSecimiComponent,
        's',
      );
      modalRef.componentInstance.list = this.depolamaAlani;
      await modalRef.result.then(
        (element) => {
          sahaId = element;
        },
        () => {},
      );
    }
    var err = this.validations();

    if (err != '') {
      Notiflix.Notify.failure(err);
      return;
    }

    if (!this.kantarConfig.serbestDokum) {
      var plakaNo = this.ddPlakaBelgeFilter.filter(
        (x) => x.AracId == this.formData.AracId,
      )[0];
      if (plakaNo == null || plakaNo == undefined) {
        Notiflix.Notify.failure(`Plaka Belgeye Kayıtlı Değildir`);
        return;
      }
    }

    if (!this.depolamaAlanId) {
      Notiflix.Notify.failure(
        'Depolama alanı tanımlı değil. Kantar ayarlarında depolama alanı kimliğini giriniz.',
      );
      return;
    }

    if (this.isLoading == false && this.aracTakipKontrol) {
      this.isLoading = true;
      const kamuFis = this.barkodTuru == 'Kamu Fiş';
      // POST dokum gövdesi; çevrimdışı kuyruğa da aynen yazılır ve değişmeden yeniden gönderilir (sunucu mükerrer kontrolü).
      const govde = {
        depolamaAlanId: this.depolamaAlanId,
        aracId: this.formData.AracId,
        sahaId: sahaId,
        barkod: this.kantarConfig.serbestDokum
          ? null
          : this.formData.BarkodNo || this.formData.BelgeNo,
        tonaj: Math.round(Number(this.formData.Tonaj) || 0),
        dara: Math.round(Number(this.formData.Dara) || 0),
        ogsPlakaNo: this.ogsPlakaNo,
        cevrimdisi: this.formData.IsOffline === true,
        islemZamani: moment().format(),
        atikCinsiId: this.kantarConfig.serbestDokum
          ? this.formData.AtikCinsiId
          : null,
        geldigiYer: this.kantarConfig.serbestDokum
          ? this.formData.GeldigiYer
          : null,
        gittigiYer: this.kantarConfig.serbestDokum
          ? this.formData.GittigiYer
          : null,
      };
      // 5b: kayıt sonuçlanana (sunucu yanıtı ya da yerel kuyruk) kadar 30 sn'lik belge / plaka sayaçları formu temizlemesin.
      clearInterval(this.countdownInterval);
      clearInterval(this.countplakadownInterval);
      var result = await this.ds.dokumKaydet(govde, kamuFis, this.formData.BelgeNo);
      this.isLoading = false;
      // 5b: sunucuya gönderilemeyen döküm yerel kuyruğa da yazılamadıysa form temizlenmez (kayıt kaybolmasın).
      if (!result.success && result.kuyrukHatasi) return;
      if (result.success && result.data && !result.cevrimdisi && result.data.mukerrer) {
        Notiflix.Notify.info('Bu döküm daha önce kaydedilmiş; kayıtlı fiş kullanıldı.');
      }
      // Sonucu belirsiz dökümde fiş basılmaz (kaydedilmiş gibi fiş yok); kontrol sonrası bulunan fiş yazdırılabilir.
      // İG-K24: 429 ile kuyruğa alınan dökümde sunucu onayı yoktur: fiş basılmaz, bariyer açılmaz.
      if (result.success && !result.belirsiz && !result.sunucuOnayiYok && !kamuFis && !(result.data && result.data.kamuFis === true)) {
        this.responseToPrint(
          result.cevrimdisi
            ? result.data
            : fisYazdirmaVerisi(result.data, this.kantarConfig.kantarAdi, this.kantarConfig.serbestDokum),
        );
      }
      if (result.success) {
        if (this.list.length < 1 && !result.cevrimdisi) {
          // Alanın günlük durumu (AÇIK); arka planda, sonucu beklenmez.
          this.ds.post(
            'rapor/depolama-alani-durum',
            { depolamaAlanId: this.depolamaAlanId, acik: true, aciklama: '' },
            false,
            true,
          );
        }

        // İG-K23 (2): sonucu belirsiz dökümde bariyer otomatik açılmaz (kayıt sunucuda oluşmamış olabilir; CG-IST-1 kesin mükerrerlik
        // koruması canlı geçiş engelidir). Normal çevrimdışı (gönderilmediği kesin) kayıtta mevcut davranış sürer.
        if (this._electronService.ipcRenderer && !result.belirsiz && !result.sunucuOnayiYok) {
          this._electronService.ipcRenderer.send('bariyer');
        }
        console.log(`Kamera length : ${this.kantarConfig.cameras.length}`);
        // Kamera görseli yalnız sunucuya kaydedilmiş dökümde (kayıt kimliği gerekir); Electron yardımcısı oturum belirteciyle yükler.
        if (
          this.kantarConfig.cameras &&
          this.kantarConfig.cameras.length > 0 &&
          !result.cevrimdisi &&
          result.data?.id &&
          this._electronService.ipcRenderer
        ) {
          console.log(`IPC Renderer : ${this._electronService.ipcRenderer}`);

          const plaka = result.data.plakaNo ? result.data.plakaNo : 'BilinmeyenPlaka';
          this._electronService.ipcRenderer.send('capture-cameras', {
            plaka: plaka,
            cameras: this.kantarConfig.cameras,
            uploadUrl: `${this.kantarConfig.serviceUrl}/${KANTAR_API_YOLU}/dokum/${result.data.id}/gorsel`,
            token: Oturum.belirtec(),
          });
        }

        this.formData.BarkodNo = '';
        this.barcode = '';
        this.OgsAracId = null;
        this.BindGrid();
      }
      this.OgsAracMatch = '';
      this.ogsPlakaNo = '';

      this.Intervalclear(3);
      this.SpeedTest();
      this.initializeFormData();
    }
  }

  /** İG-K18: bekleyen kayıtlar / arşiv penceresi; kapanınca ızgara güncellenir (arşivlenen kayıt listeden çıkar). */
  async kuyrukPenceresi() {
    await AppComponent.componentInstance?.kuyrukPenceresiAc();
    this.BindGrid();
  }

  /**
   * GEÇİCİ (Legacy kaldırılınca silinir), B1: önceki sürüm kayıtlarının operatör isteğiyle yeniden gönderimi. Eski giriş
   * kullanıcının diğer oturumlarını kapattığı için (sp_Login) önce onay alınır; gönderim yeni oturumdan önce yapılmalıdır:
   * çıkış yapılır ve bir sonraki girişte (aynı uygulama oturumunda) gönderilir. Kayıtlar hiçbir durumda silinmez.
   */
  async eskiKayitlariGonder() {
    if (AppNetworkStatus.isOffline) {
      Notiflix.Notify.failure('Çevrimdışıyken önceki sürüm kayıtları gönderilemez.');
      return;
    }
    const onay = await Swal.fire({
      title: 'Önceki sürüm kayıtları gönderilsin mi?',
      html:
        'Gönderim önceki sürümün giriş yöntemiyle yapılır. <b>Bu işlem aynı kullanıcının diğer açık oturumlarını (mobil, kantar ve web) ' +
        'kapatabilir.</b><br>Devam ederseniz bu kantar oturumu kapanır; yeniden giriş yaptığınızda kayıtlar gönderilir. ' +
        'Gönderilemeyen kayıtlar silinmez.',
      type: 'warning',
      showCloseButton: false,
      showCancelButton: true,
      allowOutsideClick: false,
      cancelButtonText: 'Vazgeç',
      confirmButtonText: 'Evet, çıkış yap ve gönder',
    });
    if (onay.value != true) return;
    this.eskiKuyruk.elleGonderimIste();
    await this.ds.cikis();
    this.ds.router.navigate(['/giris']);
  }

  /**
   * 5b: sonucu belirsiz döküm. Önce sunucuda oluşup oluşmadığı rapor/dokum ile denetlenir; bulunursa kayıt kuyruktan çıkar ve
   * bulunan fiş yazdırılabilir. Bulunamazsa operatör uyarıyla açıkça onaylarsa yeniden gönderilir; aksi halde kayıt belirsiz kalır.
   */
  async belirsizKontrol(item) {
    if (!item?.belirsiz || this.isLoading) return;
    this.isLoading = true;
    let k: { durum: string; satir?: any; adaylar?: any[]; mesaj?: string };
    try {
      k = await this.ds.belirsizKontrol(item.kid);
    } finally {
      this.isLoading = false;
    }
    if (k.durum === 'hata') {
      Notiflix.Notify.failure(`Kontrol yapılamadı: ${k.mesaj}`);
      return;
    }
    if (k.durum === 'bulundu') {
      const s = k.satir;
      this.BindGrid();
      const yazdir = await Swal.fire({
        title: 'Döküm sunucuda kayıtlı',
        html: `Fiş No: <b>${s.FisNo ?? '-'}</b><br>Plaka: ${s.PlakaNo ?? ''}<br>Tarih: ${moment(s.IslemTarihi).format('DD.MM.yyyy HH:mm')}`
          + `<br>Net: ${s.Tonaj ?? ''} kg<br><br>Kayıt kuyruktan çıkarıldı. Fişi yazdırmak ister misiniz?`,
        type: 'success',
        showCancelButton: true,
        allowOutsideClick: false,
        cancelButtonText: 'Hayır',
        confirmButtonText: 'Yazdır',
      });
      if (yazdir.value == true) this.gridToPrint(s);
      return;
    }
    // İG-K23 (4): kesin eşleşme yoksa kayıt belirsiz kalır; "bulunamadı" işlemin yapılmadığını kanıtlamaz. Yeniden gönderim yalnız
    // operatörün mükerrer uyarısını açıkça onaylamasıyla yapılır ve kesin yanıt alana kadar kayıt belirsiz kalır.
    const adayHtml = (k.adaylar ?? []).slice(0, 5).map((s: any) =>
      `Fiş ${s.FisNo ?? '-'} · ${moment(s.IslemTarihi).format('DD.MM.yyyy HH:mm')} · net ${s.Tonaj ?? '-'} kg · dara ${s.Dara ?? '-'}`
      + `${s.SahaAdi ? ' · ' + s.SahaAdi : ''}${s.BarkodNo ? ' · ' + s.BarkodNo : ''}`).join('<br>');
    const gonder = await Swal.fire({
      title: k.durum === 'belirsiz' ? 'Kesin eşleşme sağlanamadı' : 'Kesin eşleşen döküm bulunamadı',
      html: (k.durum === 'belirsiz'
        ? `${k.mesaj}<br><small>${adayHtml}</small><br><br>`
        : 'Sunucu raporunda bu kayıtla kesin eşleşen (plaka, alan, saha, barkod / fiş, ağırlık ve zaman) döküm bulunamadı. '
        + '<b>Bu sonuç dökümün yapılmadığını kanıtlamaz.</b><br><br>')
        + 'Kayıt "sonucu belirsiz" olarak saklanmaya devam eder. Yeniden gönderim <b>mükerrer döküme</b> yol açabilir; yalnız dökümün '
        + 'sunucuda olmadığından eminseniz gönderiniz.',
      type: 'warning',
      showCancelButton: true,
      allowOutsideClick: false,
      cancelButtonText: 'Vazgeç (belirsiz kalsın)',
      confirmButtonText: 'Mükerrer riskini kabul ediyorum, yeniden gönder',
    });
    if (gonder.value != true) return;
    this.isLoading = true;
    let r;
    try {
      r = await this.ds.belirsizYenidenGonder(item.kid);
    } finally {
      this.isLoading = false;
    }
    if (r.success) {
      if (r.data?.mukerrer) Notiflix.Notify.info('Bu döküm daha önce kaydedilmiş; kayıtlı fiş kullanıldı.');
      else Notiflix.Notify.success('Döküm kaydedildi.');
      if (!item.KamuFis && r.data && r.data.kamuFis !== true)
        this.responseToPrint(fisYazdirmaVerisi(r.data, this.kantarConfig.kantarAdi, this.kantarConfig.serbestDokum));
    } else {
      Notiflix.Notify.failure(`Yeniden gönderilemedi; kayıt "sonucu belirsiz" olarak saklandı. ${r.mesaj ?? ''}`);
    }
    this.BindGrid();
  }

  public validations(): string {
    var s = '';
    if (this.formData.AracId == null) s = 'Lütfen plaka seçin.';
    else if (this.formData.FirmaAdi == null) s = 'Firma Adı bulunamadı.';
    else if (
      !this.kantarConfig.serbestDokum &&
      (this.formData.BelgeNo == null || this.formData.BelgeNo == '')
    )
      s = 'Barkod Okutunuz.';
    else if (
      this.kantarConfig.serbestDokum &&
      this.formData.AtikCinsiId == null
    )
      s = 'Ürün Seçiniz.';
    else if (this.kantarConfig.serbestDokum && this.formData.GeldigiYer == '')
      s = 'Geldiği Yeri Giriniz.';
    else if (this.kantarConfig.serbestDokum && this.formData.GittigiYer == '')
      s = 'Gittiği Yeri Giriniz.';
    else if (
      !this.kantarConfig.serbestDokum &&
      (this.formData.Dara == null || this.formData.Dara < 1)
    )
      s = 'Dara bulunamadı.';
    else if (this.formData.Tonaj == null || this.formData.Tonaj < 1) {
      if (this.kantarConfig.kantar) {
        s = 'Tonaj bulunamadı.';
      }
    } else if (this.formData.Tonaj < this.formData.Dara) {
      if (this.kantarConfig.kantar) {
        s = 'Dara Tonajdan büyük olamaz.';
      }
    }
    return s;
  }

  public filterSettings: DropDownFilterSettings = {
    caseSensitive: false,
    operator: 'contains',
  };

  public handleFilter(value, dropdownName) {
    if (dropdownName == 'Plaka') {
      if (value.length < 1) {
        this.ddPlaka.f_list = [];
      } else {
        this.ddPlaka.f_list = this.ddPlaka.f_list;
      }
    } else {
      if (value.length < 1) {
        this.ddFirma.f_list = [];
      } else {
        this.ddFirma.f_list = this.ddFirma.f_list;
      }
    }
  }
}

class DropdownProps {
  list: any[] = [];
  f_list: any[] = [];
  displayField: string = '';

  constructor(displayField = '', list = []) {
    this.displayField = displayField;
    this.list = list;
    this.f_list = list;
  }

  onChange(keyword) {
    this.f_list = this.list.filter(
      (x) =>
        x[this.displayField] &&
        x[this.displayField].toUpperCase().includes(keyword.toUpperCase()),
    );
  }

  onPLakaFilter(keyword) {
    if (DashboardComponent.componentInstance.kantarConfig.serbestDokum) {
      this.f_list = this.list.filter(
        (x) =>
          x[this.displayField] &&
          x[this.displayField].toUpperCase().includes(keyword.toUpperCase()),
      );
    } else {
      this.f_list =
        DashboardComponent.componentInstance.ddPlakaBelgeFilter.filter(
          (x) =>
            x[this.displayField] &&
            x[this.displayField].toUpperCase().includes(keyword.toUpperCase()),
        );
    }
  }
}
