import { Injectable } from '@angular/core';
import { DataSource } from './datasource';
import { EskiKuyruk } from './eski-kuyruk';
import { alanYetkili, ARSIV_NEDENI_METNI, arsivlenebilir, arsivNedeni, tumAlanRolu } from './kuyruk-durumu';
import { Oturum } from './oturum';

/**
 * İG-K18 (2026-12-23) ve İG-K26 / İG-K29 (2026-12-24 kullanıcı kararları): gönderilemeyen kuyruk kaydının yetkili onayı ve
 * gerekçeyle arşivlenmesi. Neden: sunucunun kalıcı reddi, gönderim yetkisinin doğrulanamaması ya da başarısız gönderim denemesi
 * (arsivNedeni). Sonucu belirsiz kayıt kesin mutabakat olmadan arşivlenmez. Kayıt geçmişi (kuyruk kaydının tamamı, deneme
 * geçmişi, son sonuç, mutabakat) arşive girer. Arşiv ana süreçte, userData altındaki yalnız eklenen dosyadadır (electron-helpers/kuyruk-arsivi.js); kayıt önce
 * arşive yazılıp doğrulanır, ancak sonra kuyruktan çıkar (güncelleme kapısı sayısı kuyruk yazımıyla güncellenir).
 *
 * Onay (İG-K29: mevcut yönetici yetkileri ve veri kapsamı): geçerli (süresi dolmamış) kantar oturumunun kullanıcısı
 * ARSIV_ONAY_ROLLERI'nden birine sahip olmalı, döküm kaydının depolama alanı onaylayanın veri kapsamında olmalı (tüm-alan rolü,
 * oturumdaki sabit alan ya da onay anında sunucudan alınan yetkili alanlar, GET oturum/yetkili-alanlar) ve en az GEREKCE_EN_AZ
 * karakterlik gerekçe yazılmalıdır; onaylayanın kullanıcı adı, adı soyadı, kimliği ve rolleri kayda girer. Denetim istemci
 * tarafındadır (yerel arşiv; sunucu kaydı yoktur).
 */
export const GEREKCE_EN_AZ = 10;

/**
 * Arşiv onayı verebilecek yönetici rolleri (İG-K29): Sistem Yönetici, Büyükşehir ve saha yöneticisi Döküm Saha İşletmeci. Kantar
 * Operatörü kaydı arşivleyemez (kendi kaydını onaylayamaz; yöneticiye başvurur).
 */
export const ARSIV_ONAY_ROLLERI = ['Administrator', 'Büyükşehir Belediyesi', 'Döküm Saha İşletmeci'];

const yeniMi = (x: any) => x?.v === 2;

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
    if (!roller.some((r) => ARSIV_ONAY_ROLLERI.includes(r)))
      return { neden: 'Bu kullanıcının kayıt arşivleme yetkisi yok (yalnız Sistem Yönetici, Büyükşehir ve Döküm Saha İşletmeci onaylar).' };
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
    const { oturum, neden: yetkiNedeni } = this.onaylayan();
    if (!oturum) return { ok: false, mesaj: yetkiNedeni };

    // Uygunluk güncel kuyruktaki kayıt üzerinden yeniden denetlenir (bu arada yeniden gönderilmiş / değişmiş olabilir).
    const liste = this.ds.kuyruk();
    const i = KuyrukArsivi.sira(liste, kayit);
    if (i < 0) return { ok: false, mesaj: 'Kayıt kuyrukta bulunamadı (gönderilmiş ya da değişmiş olabilir).' };
    const guncel = liste[i];
    const neden = arsivNedeni(guncel);
    if (!neden) return { ok: false, mesaj: 'Kayıt arşivlenemez: sonucu belirsiz ya da henüz gönderim denenmemiş / hız sınırı beklemesinde.' };

    // İG-K29: döküm kaydının alanı onaylayanın veri kapsamında olmalı (yetkili alanlar onay anında sunucudan yenilenir).
    const alan = guncel.v === 2 ? guncel.govde?.depolamaAlanId ?? guncel.kaynak?.depolamaAlanId : null;
    if (alan) {
      await this.ds.yetkiliAlanlariYukle().catch(() => null);
      if (!alanYetkili(alan, Oturum.get()))
        return { ok: false, mesaj: 'Kaydın depolama alanı onaylayanın yetkili alanları arasında doğrulanamadı; arşivlenmedi.' };
    } else if (!yeniMi(guncel)) {
      // Önceki sürüm kaydının alanı yeni kimlikle bilinmez: yalnız tüm-alan rolü (Sistem Yönetici, Büyükşehir) onaylar.
      if (!tumAlanRolu(oturum.roller))
        return { ok: false, mesaj: 'Önceki sürüm kaydının alanı doğrulanamadığı için yalnız Sistem Yönetici ya da Büyükşehir arşivleyebilir.' };
    }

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
      arsivNedeni: neden,
      arsivNedeniMetni: ARSIV_NEDENI_METNI[neden],
      ret: guncel.kaliciRet ? { ...guncel.kaliciRet } : null,
      gecmis: Array.isArray(guncel.gecmis) ? JSON.parse(JSON.stringify(guncel.gecmis)) : [],
      kaynak: guncel.kaynak ?? null,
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
        arsivNedeni: arsivNedeni(x),
      };
    });
  }
}
