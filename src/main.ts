import { enableProdMode } from '@angular/core';
import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';

import { AppModule } from './app/app.module';
import { environment } from './environments/environment';

// Üretim kipi önyüklemeden ÖNCE açılır. Önceden AppComponent.ngOnInit'te açılıyordu: kurucuda açılan bekleyen kayıt penceresi
// KantarConfig'i (isDevMode) daha önce oluşturunca kip geliştirme olarak kilitleniyor, sunucu adresi "/api" kalıyor ve açılışta
// hiçbir istek sunucuya ulaşmıyordu (Electron E2E bulgusu Y1).
if (environment.production) {
  enableProdMode();
}

platformBrowserDynamic().bootstrapModule(AppModule)
  .catch(err => console.error(err));
