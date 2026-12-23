import { Injectable } from '@angular/core';
import { DataSource } from './datasource';
import { EskiKuyruk } from './eski-kuyruk';
import { arsivlenebilir } from './kuyruk-durumu';
import { Oturum } from './oturum';

/**
 * İG-K18 (2026-12-23 kullanıcı kararı): kalıcı olarak reddedildiği doğrulanmış kuyruk kaydının yetkili onayı ve gerekçeyle
 * arşivlenmesi. Arşiv ana süreçte, userData altındaki yalnız eklenen dosyadadır (electron-helpers/kuyruk-arsivi.js); kayıt önce
 * arşive yazılıp doğrulanır, ancak sonra kuyruktan çıkar (güncelleme kapısı sayısı kuyruk yazımıyla güncellenir).
 *
 * Onay: geçerli (süresi dolmamış) kantar oturumunun kullanıcısı, ARSIV_ONAY_ROLLERI'nden birine sahip olmalı ve en az
 * GEREKCE_EN_AZ karakterlik gerekçe yazmalıdır; onaylayanın kullanıcı adı, adı soyadı, kimliği ve rolleri kayda girer. Denetim
 * istemci tarafındadır (yerel arşiv; sunucu kaydı yoktur).
 */
export const GEREKCE_EN_AZ = 10;

/** Arşiv onayı verebilecek roller: kantar uçlarının dört grubu (sunucu KantarRolleri). Daraltma kullanıcı kararıdır. */
export const ARSIV_ONAY_ROLLERI = ['Administrator', 'Büyükşehir Belediyesi', 'Döküm Saha İşletmeci', 'Kantar Operatörü'];

export interface ArsivSonucu {
  ok: boolean;
  mesaj?: string;
}

@Injectable({ providedIn: 'root' })
export class KuyrukArsivi {
  constructor(private ds: DataSource) { }

  private static ipc(): any {
    return (window as any).ipcRenderer;
  }

  /** Arşivi onaylayabilecek oturum; yoksa operatöre gösterilecek neden. */
  onaylayan(): { oturum?: ReturnType<typeof Oturum.get>; neden?: string } {
    const o = Oturum.get();
    if (!o || Oturum.suresiDoldu(o)) return { neden: 'Arşivleme için geçerli bir oturum gerekir; yeniden giriş yapınız.' };
    const roller = Array.isArray(o.roller) ? o.roller : [];
    if (!roller.some((r) => ARSIV_ONAY_ROLLERI.includes(r))) return { neden: 'Bu kullanıcının kayıt arşivleme yetkisi yok.' };
    return { oturum: o };
  }

  /** Kuyruk kaydını güncel kuyrukta bulur (yeni sürüm: yerel kimlik; önceki sürüm: içerik). */
  private static sira(liste: any[], kayit: any): number {
    if (kayit?.v === 2 && kayit.kid) return liste.findIndex((x) => x && x.v === 2 && x.kid === kayit.kid);
    const anahtar = JSON.stringify(kayit);
    return liste.findIndex((x) => x && JSON.stringify(x) === anahtar);
  }

  async arsivle(kayit: any, gerekce: string): Promise<ArsivSonucu> {
    const ipc = KuyrukArsivi.ipc();
    if (!ipc?.invoke) return { ok: false, mesaj: 'Arşiv yalnız masaüstü uygulamasında kullanılabilir.' };
    const g = String(gerekce ?? '').trim();
    if (g.length < GEREKCE_EN_AZ) return { ok: false, mesaj: `Gerekçe en az ${GEREKCE_EN_AZ} karakter olmalıdır.` };
    const { oturum, neden } = this.onaylayan();
    if (!oturum) return { ok: false, mesaj: neden };

    // Uygunluk güncel kuyruktaki kayıt üzerinden yeniden denetlenir (bu arada yeniden gönderilmiş / değişmiş olabilir).
    const liste = this.ds.kuyruk();
    const i = KuyrukArsivi.sira(liste, kayit);
    if (i < 0) return { ok: false, mesaj: 'Kayıt kuyrukta bulunamadı (gönderilmiş ya da değişmiş olabilir).' };
    const guncel = liste[i];
    if (!arsivlenebilir(guncel)) return { ok: false, mesaj: 'Kayıt arşivlenemez: sunucunun kalıcı reddi doğrulanmamış.' };

    const yeni = guncel.v === 2;
    const kopya = JSON.parse(JSON.stringify(guncel));
    const arsivKaydi = {
      kayitTuru: yeni ? 'v2' : 'eski',
      kid: yeni ? guncel.kid ?? null : null,
      istek: yeni
        ? { yontem: guncel.yontem, yol: guncel.yol, govde: kopya.govde }
        : { yontem: guncel.type, adres: guncel.url, govde: kopya.data },
      islemTarihi: (yeni ? guncel.govde?.islemZamani : guncel.data?.IslemTarihi) ?? null,
      plaka: (yeni ? guncel.gorunum?.PlakaNo : guncel.data?.PlakaNo) ?? null,
      belgeNo: (yeni ? guncel.gorunum?.BelgeNo ?? guncel.govde?.barkod : guncel.data?.BelgeNo) ?? null,
      ret: { ...guncel.kaliciRet },
      sonGonderimSonucu: (yeni ? guncel.sonuc : guncel.data?.sonuc ?? guncel.sonuc) ?? null,
      mutabakat: guncel.mutabakat ?? null,
      belirsizdi: !!guncel.belirsiz,
      arsivTarihi: new Date().toISOString(),
      onaylayan: { kullaniciAdi: oturum.kullaniciAdi, adSoyad: oturum.adSoyad, kullaniciId: oturum.kullaniciId, roller: oturum.roller ?? [] },
      gerekce: g,
      kuyrukKaydi: kopya,
    };

    let yanit: any;
    try {
      yanit = await ipc.invoke('kuyruk-arsivi-ekle', arsivKaydi);
    } catch {
      yanit = null;
    }
    if (!yanit?.ok) return { ok: false, mesaj: `${yanit?.mesaj ?? 'Arşive yazılamadı.'} Kayıt kuyrukta bırakıldı.` };

    // Arşive yazıldı ve doğrulandı: kayıt güncel kuyruktan çıkarılır (gönderim sırasında eklenen kayıtlar korunur).
    const son = this.ds.kuyruk();
    const j = KuyrukArsivi.sira(son, guncel);
    if (j >= 0) {
      son.splice(j, 1);
      this.ds.kuyrukYaz(son);
    }
    return { ok: true };
  }

  async oku(): Promise<{ ok: boolean; kayitlar: any[]; bozukSatir?: number; mesaj?: string }> {
    const ipc = KuyrukArsivi.ipc();
    if (!ipc?.invoke) return { ok: false, kayitlar: [], mesaj: 'Arşiv yalnız masaüstü uygulamasında kullanılabilir.' };
    try {
      const r = await ipc.invoke('kuyruk-arsivi-oku');
      return r?.ok ? { ok: true, kayitlar: r.kayitlar ?? [], bozukSatir: r.bozukSatir } : { ok: false, kayitlar: [], mesaj: r?.mesaj ?? 'Arşiv okunamadı.' };
    } catch {
      return { ok: false, kayitlar: [], mesaj: 'Arşiv okunamadı.' };
    }
  }

  async disaAktar(): Promise<{ ok: boolean; iptal?: boolean; dosya?: string; kayitSayisi?: number; mesaj?: string }> {
    const ipc = KuyrukArsivi.ipc();
    if (!ipc?.invoke) return { ok: false, mesaj: 'Arşiv yalnız masaüstü uygulamasında kullanılabilir.' };
    try {
      return (await ipc.invoke('kuyruk-arsivi-disa-aktar')) ?? { ok: false, mesaj: 'Arşiv dışa aktarılamadı.' };
    } catch {
      return { ok: false, mesaj: 'Arşiv dışa aktarılamadı.' };
    }
  }

  /** Pencerede gösterilecek kuyruk satırları (yeni ve önceki sürüm; dara kaydı dahil). */
  kuyrukSatirlari(): any[] {
    return this.ds.kuyruk().filter((x) => x != null).map((x) => {
      const yeni = x.v === 2;
      const g = yeni ? x.gorunum : x.data;
      return {
        kayit: x,
        tur: yeni ? (x.yol === 'dokum' ? 'Döküm' : 'Dara') : 'Önceki sürüm',
        plaka: g?.PlakaNo ?? '',
        belgeNo: g?.BelgeNo ?? '',
        tarih: (yeni ? x.govde?.islemZamani : g?.IslemTarihi) ?? null,
        sonuc: (yeni ? x.sonuc : g?.sonuc ?? x.sonuc) ?? '',
        belirsiz: yeni && !!x.belirsiz,
        eski: EskiKuyruk.eskiMi(x),
        arsivlenebilir: arsivlenebilir(x),
      };
    });
  }
}
