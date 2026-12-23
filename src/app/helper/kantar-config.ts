import { Injectable, isDevMode } from '@angular/core';

/**
 * Paketteki varsayılan HYBS logosu (belediye logosu tanımsız, sunucuya ulaşılamıyor ya da görsel yüklenemediğinde; belediye
 * logosu yüklenene kadar da bu gösterilir). Görsel HYBS Mobil istemcisinin HYBS uygulama simgesidir.
 */
export const VARSAYILAN_LOGO = 'assets/images/hybs-logo.png';

export interface CameraConfig {
    name: string;
    url: string;
}

@Injectable({
    providedIn: 'root',
})
export class KantarConfig {
    kantarAdi: string;
    /** HYBSCORE depolama alanı kimliği (Guid). Boş ya da eski sayısal değerse oturumdaki kullanıcının alanı kullanılır. */
    depolamaAlanId: string | number;
    url: string;
    logoUrl: string;
    serviceUrl: string;
    isPrinterOn: boolean;
    barkodOkuyucu: boolean;
    serbestDokum: boolean;
    printerName: string;
    kantar: boolean;
    kantarMarka: string;
    serialPort: SerialPort;
    cameras?: CameraConfig[];
    /** İG-K23: döküm isteği zaman aşımı (sn; Ayarlar > Genel). Boşsa 45; DataSource.dokumZamanAsimi 15–180 aralığına sıkıştırır. */
    dokumZamanAsimiSn?: number;


    constructor() {
        var config = JSON.parse(localStorage.getItem("kantarConfig"));
        if (config) {
            for (const [key, value] of Object.entries(config)) {
                if (key != "serialPort") this[key] = value;
                else if (value) this[key] = new SerialPort(value);
            }
        }
        if (!this.cameras) {
            this.cameras = [];
        }
        // Paketteki varsayılan logo; belediye logosu sunucudan (GET belediye → DataSource.logoAdresi), yüklenemezse bu.
        this.logoUrl = VARSAYILAN_LOGO;

        // this.serviceUrl = isDevMode() ? "/api" : `${this.url}/HYS.WebApi/api`;
        this.serviceUrl = isDevMode() ? "/api" : `${this.url}/HYS.WebApi/api`;
        console.log(this.serviceUrl);
    }
}


class SerialPort {
    path: string;
    baudRate: number;
    dataBits: number;
    parity: string;
    constructor(_config) {
        for (const [key, value] of Object.entries(_config)) this[key] = value;
    }
}