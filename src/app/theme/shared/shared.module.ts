import { NgModule, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CardModule } from './components';
import { SpinnerComponent } from './components/spinner/spinner.component';
import { HttpClientModule } from '@angular/common/http';
import { DialogModule } from '@progress/kendo-angular-dialog';
import { ExcelModule, GridModule, PDFModule } from '@progress/kendo-angular-grid';
import { LabelModule } from '@progress/kendo-angular-label';
import { InputsModule } from '@progress/kendo-angular-inputs';
import { DropDownsModule } from '@progress/kendo-angular-dropdowns';
import { DateInputsModule } from '@progress/kendo-angular-dateinputs';
import { ButtonComponent } from './components/button/button.component';
import { NgbDropdownModule, NgbTooltipModule } from '@ng-bootstrap/ng-bootstrap';
import { PopupModule } from '@progress/kendo-angular-popup';
import { UploadModule } from '@progress/kendo-angular-upload';
import { DialogsModule } from '@progress/kendo-angular-dialog';
import { ProgressBarModule } from '@progress/kendo-angular-progressbar';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    CardModule,
    DateInputsModule,
    HttpClientModule,
    GridModule,
    ExcelModule,
    PDFModule,
    DialogModule,
    LabelModule,
    InputsModule,
    DropDownsModule,
    NgbDropdownModule,
    NgbTooltipModule,
    PopupModule,
    ProgressBarModule,
    UploadModule,
    DialogsModule,
  ],
  exports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    DateInputsModule,
    CardModule,
    SpinnerComponent,
    HttpClientModule,
    GridModule,
    ExcelModule,
    PDFModule,
    LabelModule,
    ProgressBarModule,
    InputsModule,
    ButtonComponent,
    DialogModule,
    DropDownsModule,
    NgbDropdownModule,
    NgbTooltipModule,
    PopupModule,
    UploadModule,
    DialogsModule,
  ],
  declarations: [SpinnerComponent, ButtonComponent],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class SharedModule { }
