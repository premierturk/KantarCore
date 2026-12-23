import { BrowserModule } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { LOCALE_ID, NgModule } from '@angular/core';

import { AppRoutingModule } from './app-routing.module';
import { SharedModule } from './theme/shared/shared.module';

import { ElectronService } from 'ngx-electron';
import { AppComponent } from './app.component';
import { AdminComponent } from './theme/layout/admin/admin.component';
import { AuthComponent } from './theme/layout/auth/auth.component';
import { NavBarComponent } from './theme/layout/admin/nav-bar/nav-bar.component';
import { NgbActiveModal, NgbDropdownModule, NgbTooltipModule } from '@ng-bootstrap/ng-bootstrap';
import { IntlModule, } from '@progress/kendo-angular-intl';
import { LanguageService } from './service/language';
import { MessageService } from '@progress/kendo-angular-l10n';
import LocaleTr from '@angular/common/locales/tr';
import { registerLocaleData } from '@angular/common';
import { NavRightComponent } from './theme/layout/admin/nav-bar/nav-right/nav-right.component';
import '@progress/kendo-angular-intl/locales/tr/all';
import '@progress/kendo-angular-intl/locales/tr/calendar';
import { UpdateModalComponent } from './ui/update-modal/update-modal.component';
import { OfflineRequestsComponent } from './ui/offline-requests/offline-requests.component';





registerLocaleData(LocaleTr);

@NgModule({
  declarations: [
    AppComponent,
    AdminComponent,
    AuthComponent,
    NavRightComponent,
    NavBarComponent,
    UpdateModalComponent,
    OfflineRequestsComponent

  ],
  imports: [
    BrowserModule,
    AppRoutingModule,
    BrowserAnimationsModule,
    SharedModule,
    NgbDropdownModule,
    NgbTooltipModule,
    IntlModule,
  ],
  providers: [
    NgbActiveModal, ElectronService,
    { provide: LOCALE_ID, useValue: "tr" },
    { provide: MessageService, useClass: LanguageService }
  ],
  bootstrap: [AppComponent]
})
export class AppModule { }
