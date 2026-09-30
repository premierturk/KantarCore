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
  private url: string = this.kantarConfig.serviceUrl;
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
  public user = JSON.parse(window.localStorage.getItem('user'));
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
        var kamuFis = await this.ds.post(`${this.url}/kantar/KamuFisKontrol`, {
          FisTeslimId: parseInt(fisTeslimId.split('-')[1]),
        });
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
        var kamuFisListesi = this.kamuFisListesi.filter(
          (x) => x.FisTeslimId == fisTeslimId.split('-')[1],
        )[0];
        if (kamuFisListesi != undefined && kamuFisListesi != null) {
          this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
            kamuFisListesi.Araclar.some((a) => a == x.AracId),
          );
          this.belgeInterval();
          this.formData.FirmaAdi = this.ddFirma.f_list.filter(
            (x) => x.FirmaId == kamuFisListesi.FirmaId,
          )[0].FirmaAdi;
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
          if (this.user.ilid !== 57) {
            this.ddPlaka.f_list = this.ddPlaka.list.filter((x) =>
              tasimaKabulKontrol.IlceBelediyeler_TasimaKabul_Araclar.some(
                (a) => a.PlakaNo == x.PlakaNo,
              ),
            );
          }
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
          var kabulListesiSorgu = await this.ds.post(
            `${this.url}/kantar/KabulBelgesiKontrolV2`,
            { BelgeNo: barkodBelge, BarkodNo: barkodKontrol },
          );
          if (kabulListesiSorgu.success) {
            if (
              this.kantarConfig.depolamaAlanId !=
                kabulListesiSorgu.data.DepolamaAlanId &&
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
            if (this.user.ilid !== 57) {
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
            }
            this.belgeInterval();
            this.formData.FirmaAdi = kabulListesiSorgu.data.FirmaAdi;
          } else {
            Notiflix.Notify.failure(
              'Hatalı Belge Numarası (KabulBelgesiKontrolV2).',
            );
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
        var firma = this.ddFirma.f_list.filter((x) => x.FirmaId == firmId)[0];
        if (firma == null) {
          this.formData.BarkodNo = '';
          this.barcode = '';
          Notiflix.Notify.failure('Firma Bulunamadı');
          return;
        } else {
          var araclist = JSON.parse(localStorage.getItem('araclistesi'));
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
        var nakitDokum = await this.ds.post(
          `${this.url}/kantar/NakitDokumKontrol`,
          { BelgeNo: firmId },
        );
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
          var kabulListesiSorgu = await this.ds.post(
            `${this.url}/kantar/KabulBelgesiKontrolV2`,
            { BelgeNo: barkodBelge, BarkodNo: barkodKontrol },
          );
          if (kabulListesiSorgu.success) {
            if (
              this.kantarConfig.depolamaAlanId !=
                kabulListesiSorgu.data.DepolamaAlanId &&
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
            Notiflix.Notify.failure(
              'Hatalı Belge Numarası (KabulBelgesiKontrolV2).',
            );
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
        var firma = this.ddFirma.f_list.filter(
          (x) => x.FirmaId == barkodKontrol,
        )[0];
        if (firma == null) {
          this.formData.BarkodNo = '';
          this.barcode = '';
          Notiflix.Notify.failure('Firma Bulunamadı');
          return;
        } else {
          var araclist = JSON.parse(localStorage.getItem('araclistesi'));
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
        var nakitDokum = await this.ds.post(
          `${this.url}/kantar/NakitDokumKontrol`,
          { BelgeNo: barkodKontrol },
        );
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
        if (this.user.ilid === 57) {
          this.ddPlaka.f_list.push(arac);
        } else {
          this.formData.AracId = null;
          this.formData.Dara = 0;
          return;
        }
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

      if (
        this.user.ilid != 1 &&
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
    this.ds
      .postNoMess(`${this.url}/Harita/GecmisIzlemeKabulParseliBul`, {
        basTar: moment(),
        bitTar: moment().subtract(1, 'hours'),
        aracTakipId: arac?.AracTakipId,
        ticket: null,
      })
      .then((result) => {
        if (
          result.success &&
          result.data.List.length > 0 &&
          result.data.List[0].BelgeNo != this.formData.BelgeNo
        ) {
          Notiflix.Notify.warning(
            `${moment(new Date()).format('DD/MM/YYYY')} tarihinde ${result.data.List[0].BelgeNo} numaralı geçiş tespit edilmiştir`,
          );

          this.ds.postNoMess(
            `${this.url}/Tanimlar/Log?referanceId=${0}&logText=${arac?.PlakaNo} Plakası için ${result.data.List[0].BelgeNo} nolu belge geçişi beklenirken ${this.formData.BelgeNo} nolu belge ile geçiş yapılmaya çalışıldı&logType=Kantar Belge Uyarısı&data=null`,
            {
              referanceId: 0,
              logText: ` ${arac?.PlakaNo} Plakası için ${result.data.List[0].BelgeNo} nolu belge geçişi beklenirken ${this.formData.BelgeNo} nolu belge ile geçiş yapılmaya çalışıldı`,
              logType: 'Kantar Belge Uyarısı',
              data: null,
            },
          );
        }
      })
      .catch((error) => {
        console.error('İşlem sırasında bir hata oluştu: ', error);
      });
  }

  public SpeedTest() {
    var speedTarih = localStorage.getItem('speedTest');
    if (speedTarih != null) {
      if (new Date(speedTarih).getTime() + 3600000 < new Date().getTime()) {
        localStorage.setItem('speedTest', new Date().toString());
        try {
          const basTar = performance.now();
          this.ds.getNoMessage(`${this.url}/donw10mb`).then(() => {
            const bitTar = performance.now();
            const apiSaniye = (bitTar - basTar) / 1000;
            const dosyaBoyut = 10 * 1024 * 1024; // 10mb dosyayı byte a çeviriyorum
            const speedMbps = (dosyaBoyut * 8) / (apiSaniye * 1000 * 1000);

            // DEPOLAMA ALANI YAZILACAK LOGA
            const logMsg = `${this.kantarConfig.kantarAdi} depolama alanında ${speedMbps.toFixed(2)} mbps speed test tespit edilmiştir`;
            this.ds.postNoMess(
              `${this.url}/Tanimlar/Log?referanceId=${0}&logText=${logMsg}&logType=Kantar Speed Test Hesabı&data=null`,
              {
                referanceId: 0,
                logText: logMsg,
                logType: 'Kantar Speed Test Hesabı',
                data: null,
              },
            );
          });
        } catch (error) {
          console.error('Hız testi sırasında bir hata oluştu:', error);
          this.ds.postNoMess(
            `${this.url}/Tanimlar/Log?referanceId=${0}&logText=Hız testi sırasında hata oluştu: ${error.message}&logType=Kantar Speed Test Hata&data=null`,
            {
              referanceId: 0,
              logText: `Hız testi sırasında hata oluştu: ${error.message}`,
              logType: 'Kantar Speed Test Hata',
              data: null,
            },
          );
        }
      }
    } else {
      localStorage.setItem('speedTest', new Date().toString());
    }
  }

  public async BindForm() {
    this.barkodElleGiris = this.kantarConfig.barkodOkuyucu;

    this.isLoading = true;

    let araclistesiData,
      firmaData,
      kamuFisData,
      tasimaKabulData,
      depolamaAlaniData,
      urunData;

    [araclistesiData, firmaData, depolamaAlaniData] = await Promise.all([
      this.ds.get(`${this.url}/kantar/araclistesi?EtiketNo=`),
      this.ds.get(`${this.url}/FirmaListesiByCariHesapTuru`),
      this.ds.get(
        `${this.url}/kantar/DepolamaAlani?DepolamaAlaniId=${this.kantarConfig.depolamaAlanId}`,
      ),
    ]);
    if (this.kantarConfig.serbestDokum) {
      [urunData] = await Promise.all([
        this.ds.get(`${this.url}/Tanimlar/AtikCinsi`),
      ]);
      // Mardin Geldiği,Gittiği Yer
      this.ddGeldigiGittigiYer = await this.ds.get(
        `${this.url}/kantar/VehicleFromsTos`,
      );

      this.ddGeldigiYer = this.ddGeldigiGittigiYer.VehicleFroms;
      this.ddGittigiYer = this.ddGeldigiGittigiYer.VehicleTos;

      kamuFisData = [];
      tasimaKabulData = [];
      this.ddUrunData = new DropdownProps('AtikCinsi', urunData);
    } else {
      [kamuFisData, tasimaKabulData] = await Promise.all([
        this.ds.get(`${this.url}/kantar/KamuFisListesiNew`),
        this.ds.get(`${this.url}/kantar/TasimaKabulListesiAktif`),
      ]);
    }

    this.ddPlaka = new DropdownProps('PlakaNo', araclistesiData);
    this.ddTumPlakalar = this.ddPlaka.list;
    this.ddFirma = new DropdownProps('FirmaAdi', firmaData);
    this.kamuFisListesi = kamuFisData;
    this.tasimaKabulListesi = tasimaKabulData;
    this.isLoading = false;

    this.depolamaAlani = depolamaAlaniData;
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

    this.setinterval = setInterval(async () => {
      const araclistesiDataUpdate = await this.ds.get(
        `${this.url}/kantar/araclistesi?EtiketNo=`,
      );
      if (!this.kantarConfig.serbestDokum) {
        const [tasimaKabulDataUpdate, kamuFisDataUpdate] = await Promise.all([
          this.ds.get(`${this.url}/kantar/TasimaKabulListesiAktif`),
          this.ds.get(`${this.url}/kantar/KamuFisListesiNew`),
        ]);

        this.tasimaKabulListesi = tasimaKabulDataUpdate;
        this.kamuFisListesi = kamuFisDataUpdate;
      }
      this.ddTumPlakalar = araclistesiDataUpdate;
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
      var query =
        this.user.buyuksehirid +
        '#' +
        this.basTar.toUTCString() +
        '#' +
        this.bitTar.toUTCString() +
        '#' +
        this.formData.firmaId +
        '#' +
        this.kantarConfig.depolamaAlanId +
        '#' +
        '' +
        '#' +
        this.raporTuru.kamufis +
        '#' +
        this.raporTuru.dokumfisi +
        '#' +
        this.raporTuru.ozel +
        '#' +
        this.raporTuru.manueldokum +
        '#' +
        this.raporTuru.gerikazanim +
        '#' +
        'Hayir' +
        '#' +
        this.raporTuru.evsel +
        '#' +
        this.raporTuru.sanayi +
        '#' +
        this.user.userid;

      var querySonKayit =
        this.user.buyuksehirid +
        '#' +
        new Date().toUTCString() +
        '#' +
        new Date().toUTCString() +
        '#' +
        this.formData.firmaId +
        '#' +
        this.kantarConfig.depolamaAlanId +
        '#' +
        '' +
        '#' +
        this.raporTuru.kamufis +
        '#' +
        this.raporTuru.dokumfisi +
        '#' +
        this.raporTuru.ozel +
        '#' +
        this.raporTuru.manueldokum +
        '#' +
        this.raporTuru.gerikazanim +
        '#' +
        'Hayir' +
        '#' +
        this.raporTuru.evsel +
        '#' +
        this.raporTuru.sanayi +
        '#' +
        this.user.userid;

      this.isLoading = true;
      this.list = await this.ds.get(
        `${this.url}/ParaYukleme/GetRaporMulti?q=${btoa(query)}`,
      );
      this.isLoading = false;

      var offlineKayit = JSON.parse(
        window.localStorage.getItem('offlineRequests'),
      ); // Offline kayıtların grid de sürekli gösteriminin sağlanması
      if (offlineKayit != null) {
        offlineKayit.forEach((element) => {
          element.data.sort = 0;
          this.list.push(element.data);
        });
      }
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
    this.formData.IsOffline = IsOfflineBackUp;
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
    var result = await this.ds.get(
      `${this.url}/kantar/ceza?HafriyatDokumId=${item.HafriyatDokumId}`,
    );
    this.isLoading = false;
    if (result != null || result != undefined) {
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
    var result = await this.ds.get(
      `${this.url}/kantar/cop?HafriyatDokumId=${item.HafriyatDokumId}`,
    );
    this.isLoading = false;
    if (result != null || result != undefined) {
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

  public responseToPrint(data) {
    if (data == null) return;
    var print = data; //offline request response
    if (data.fisno!) {
      //web service response
      print = {
        KantarAdi: JSON.parse(window.localStorage.getItem('kantarConfig'))
          .kantarAdi,
        HafriyatDokumId: data.fisno,
        IslemTarihi: data.islemtarihi + ' ' + data.islemsaat,
        FirmaAdi: data.firma,
        PlakaNo: data.plakano,
        Tonaj: data.tonaj,
        Dara: data.dara,
        NetTonaj: data.net,
        Tutar: data.tutar,
        Bakiye: data.bakiye,
        BelgeNo: data.belgeno,
        BelgeMiktari: data.belgemik,
        BelgeTopDok: data.belgetopdok,
        BelgeKalMik: data.belgekalmik,
        AtikCinsi: this.kantarConfig.serbestDokum ? data.atikCinsi : '',
        GeldigiYer: this.kantarConfig.serbestDokum ? data.vehicleFrom : '',
        GittigiYer: this.kantarConfig.serbestDokum ? data.vehicleTo : '',
      };
    }

    if (this._electronService.ipcRenderer)
      this._electronService.ipcRenderer.send('onprint', [print]);

    this.clearSelections();
  }

  public gridToPrint(data) {
    if (data == null) return;
    else if (data.BelgeNo.includes('KF')) return;

    var print = {
      KantarAdi: JSON.parse(window.localStorage.getItem('kantarConfig'))
        .kantarAdi,
      HafriyatDokumId: data.HafriyatDokumId,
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
    var result = await this.ds.post(`${this.url}/kantar/DaraDegisimi`, {
      AracId: this.formData.AracId,
      Dara: this.formData.Tonaj,
    });
    this.isLoading = false;
    if (result.success) {
      this.initializeFormData();
      this.ddPlaka = new DropdownProps(
        'PlakaNo',
        await this.ds.get(`${this.url}/kantar/araclistesi?EtiketNo=`),
      );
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
    var result = await this.ds.post(`${this.url}/kantar/DaraDegisimi`, {
      HafriyatDokumId: selectedItem.HafriyatDokumId,
      AracId: this.formData.AracId,
      Dara: this.formData.Tonaj,
    });
    this.isLoading = false;
    if (result.success) {
      this.ddPlaka = new DropdownProps(
        'PlakaNo',
        await this.ds.get(`${this.url}/kantar/araclistesi?EtiketNo=`),
      );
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

    if (!this.kantarConfig.serbestDokum && this.user.ilid !== 57) {
      var plakaNo = this.ddPlakaBelgeFilter.filter(
        (x) => x.AracId == this.formData.AracId,
      )[0];
      if (plakaNo == null || plakaNo == undefined) {
        Notiflix.Notify.failure(`Plaka Belgeye Kayıtlı Değildir`);
        return;
      }
    }

    if (this.isLoading == false && this.aracTakipKontrol) {
      this.isLoading = true;
      var result = await this.ds.post(
        `${this.url}/kantar/hafriyatkabul/KabulBelgesi`,
        {
          AracId: this.formData.AracId,
          FirmaId: null,
          SahaId: sahaId,
          UserId: this.user.userid,
          BelgeNo: this.formData.BelgeNo,
          BarkodNo: this.formData.BarkodNo,
          DepolamaAlanId: this.kantarConfig.depolamaAlanId,
          Tonaj: this.formData.Tonaj,
          Dara: this.formData.Dara,
          GirisCikis: 'Giriş',
          isOffline: this.formData.IsOffline,
          IslemTarihi: moment(new Date()).format('DD.MM.yyyy HH:mm'),
          OgsPlakaNo: this.ogsPlakaNo,
          AtikCinsiId: this.kantarConfig.serbestDokum
            ? this.formData.AtikCinsiId
            : null,
          VehicleFrom: this.kantarConfig.serbestDokum
            ? this.formData.GeldigiYer
            : null,
          VehicleTo: this.kantarConfig.serbestDokum
            ? this.formData.GittigiYer
            : null,
        },
      );
      this.isLoading = false;
      if (this.barkodTuru != 'Kamu Fiş') {
        this.responseToPrint(result.data);
      }
      if (result.success) {
        if (this.list.length < 1) {
          var depolamaDurum = this.ds.post(`${this.url}/DepolamaAlaniDurum`, {
            DepolamaAlaniDurumId: 0,
            DepolamaAlanId: this.kantarConfig.depolamaAlanId,
            Tarih: new Date(),
            DepolamaAlaniStatuId: '1',
            Durum: '',
            SMSDurum: false,
            Aciklama: '',
            Active: null,
            CreateUserId: this.user.userid,
            CreateDate: new Date(),
          });
        }

        if (this._electronService.ipcRenderer) {
          this._electronService.ipcRenderer.send('bariyer');
        }
        console.log(`Kamera length : ${this.kantarConfig.cameras.length}`);
        if (this.kantarConfig.cameras && this.kantarConfig.cameras.length > 0) {
          console.log(`IPC Renderer : ${this._electronService.ipcRenderer}`);

          const plaka =
            result.data && (result.data.plakano || result.data.PlakaNo)
              ? result.data.plakano || result.data.PlakaNo
              : 'BilinmeyenPlaka';
          const absoluteApiUrl = `${this.url}/kantar/DokumGorsel`;
          this._electronService.ipcRenderer.send('capture-cameras', {
            plaka: plaka,
            cameras: this.kantarConfig.cameras,
            uploadUrl: absoluteApiUrl,
            id: result.data.fisno,
            isHafriyatDokum: result.data.isHafriyatDokum,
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
