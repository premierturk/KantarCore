import { Injectable, isDevMode } from '@angular/core';

/** Paketteki varsayılan logo (belediye logosu tanımsız ya da yüklenemediğinde). */
export const VARSAYILAN_LOGO = 'assets/images/logo.png';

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
    /**
     * Geçici, kullanıcı kararı bekliyor: eski istemcinin il kimliği (1 = Kocaeli: "Dara Güncelle" düğmesi ve dara uyarısı
     * gizli; 57 = Malatya: plaka belge kısıtı yok). Bu iki kuralın sunucuda karşılığı (yetenek / ayar) yoktur. Ceza / İ.ATK
     * düğmeleri bu değeri okumaz (sunucudaki belediye yeteneği: GET belediye). Ayarlarda verilmezse il kuralı uygulanmaz.
     */
    ilId?: number;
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