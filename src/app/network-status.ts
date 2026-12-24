/**
 * Bağlantı durumu. İG-K35 (2026-12-24 kullanıcı kararı): internet bağlantısı (işletim sistemi, navigator.onLine / online-offline
 * olayları) ile API erişilebilirliği ayrı tutulur. API durumu her HTTP denemesinin sonucundan ve arka plandaki hafif sağlık
 * yoklamasından (anonim GET saglik) güncellenir: sunucudan HTTP yanıtı geldiyse erişilebilir; yanıt yoksa (bağlantı kurulamadı,
 * zaman aşımı) ya da vekil sunucu uygulamaya ulaşamadıysa (502 / 503 / 504) erişilemez. Henüz denenmediyse null (bilinmiyor).
 * Yalnız gösterim içindir; çevrimdışı akışın kararı (AppNetworkStatus.isOffline) değişmez.
 */
export class AppNetworkStatus {
    static isOffline: boolean = !(navigator.onLine);
    static apiErisilebilir: boolean | null = null;
    static apiKontrolZamani: number | null = null;

    static apiSonucu(erisilebilir: boolean) {
        AppNetworkStatus.apiErisilebilir = erisilebilir;
        AppNetworkStatus.apiKontrolZamani = Date.now();
    }
}
