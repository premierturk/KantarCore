import { Component, OnInit } from '@angular/core';
import { NgbDropdownConfig } from '@ng-bootstrap/ng-bootstrap';
import { Router } from '@angular/router';
import { DataSource } from '../../../../../service/datasource';
import { Oturum } from '../../../../../service/oturum';

@Component({
  selector: 'app-nav-right',
  templateUrl: './nav-right.component.html',
  styleUrls: ['./nav-right.component.scss'],
  providers: [NgbDropdownConfig]
})
export class NavRightComponent implements OnInit {
  public nameLastName: string;
  constructor(
    private router: Router,
    private ds: DataSource,
  ) { }

  ngOnInit() {
    this.nameLastName = Oturum.get()?.adSoyad ?? '';
  }

  /** Yalnız bu kantar oturumu kapanır (oturum/cikis); çevrimdışı kuyruk korunur. */
  async cikis() {
    await this.ds.cikis();
    this.router.navigate(["/giris"]);
  }
}
