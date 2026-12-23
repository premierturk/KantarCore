import * as moment from 'moment';

// HYBSCORE api/kantar-core/v1 sözleşmesi (kantar-core-v1) ile ekranın kullandığı mevcut alan adları arasındaki tek eşleme.
// Sunucu camelCase ve Guid kimlik döner; ekran, ızgara, Excel ve fiş şablonu mevcut (PascalCase) alan adlarıyla çalışmaya devam
// eder. Kimlikler büyük/küçük harf farkı olmadan karşılaştırılsın diye küçük harfe çevrilir.

export const KANTAR_API_YOLU = 'kantar-core/v1';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function guidMi(deger: any): boolean {
  return typeof deger === 'string' && GUID.test(deger.trim());
}

export function kimlik(deger: any): string | null {
  return deger == null || deger === '' ? null : String(deger).toLowerCase();
}

export function ayniKimlik(a: any, b: any): boolean {
  return a != null && b != null && String(a).toLowerCase() == String(b).toLowerCase();
}

/** GET liste/arac satırı → eski araç listesi alanları. */
export function aracGorunumu(a: any) {
  return {
    AracId: kimlik(a.aracId),
    PlakaNo: a.plakaNo,
    AracTakipId: a.aracTakipId,
    FirmaId: kimlik(a.firmaId),
    FirmaAdi: a.firmaAdi,
    Dara: a.dara,
    IsDaraDegisimi: a.daraDegisimiGerekli === true,
    TasimaIzinAktif: a.tasimaIzniAktif ? 'Aktif' : 'Pasif',
    AracTakipVarmi: a.aracTakipVar === true,
    AracCinsiId: kimlik(a.aracCinsiId),
    AracCinsi: a.aracCinsi,
    Kapasitesi: a.kapasitesi,
    OGSEtiket: a.ogsEtiket,
  };
}

/** GET tanim/firmalar satırı. FirmaNo: basılı nakit barkodundaki firma numarası (Firmalar.OwnerId; yoksa null). */
export function firmaGorunumu(f: any) {
  return { FirmaId: kimlik(f.firmaId), FirmaAdi: f.firmaAdi, GuncelBakiye: f.guncelBakiye, FirmaNo: f.firmaNo ?? null };
}

/**
 * Çevrimdışı nakit okuması: barkoddaki firma numarasıyla önbellekteki firma (FirmaNo). Numara pozitif tamsayı değilse, firma
 * yoksa ya da numara birden çok firmadaysa null (çevrimiçi kontrol/nakit ucuyla aynı ret).
 */
export function nakitFirmaBul<T extends { FirmaNo?: number | null }>(firmalar: T[], firmaNo: any): T | null {
  const metin = String(firmaNo ?? '').trim();
  if (!/^[0-9]+$/.test(metin)) return null;
  const no = Number(metin);
  if (!(no > 0)) return null;
  const bulunan = (firmalar ?? []).filter((f) => f.FirmaNo != null && Number(f.FirmaNo) === no);
  return bulunan.length === 1 ? bulunan[0] : null;
}

function aracOzeti(a: any) {
  return {
    AracId: kimlik(a.aracId),
    PlakaNo: a.plakaNo,
    FirmaAdi: a.firmaAdi,
    Dara: a.dara,
    AracCinsiId: kimlik(a.aracCinsiId),
    AracCinsi: a.aracCinsi,
    IsDaraDegisimi: a.daraDegisimiGerekli === true,
  };
}

/** GET liste/aktif-tkb satırı ve POST kontrol/belge yanıtı → eski taşıma kabul alanları. */
export function tkbGorunumu(b: any) {
  const araclar = (b.araclar ?? []).map(aracOzeti);
  return {
    BelgeId: kimlik(b.belgeId),
    BelgeNo: b.belgeNo,
    Aktif: b.aktif,
    PasifNedeni: b.pasifNedeni,
    FirmaAdi: b.firmaAdi,
    GuncelBakiye: b.guncelBakiye,
    DepolamaAlanId: kimlik(b.depolamaAlanId),
    DepolamaAlani: b.depolamaAlani,
    DokumMiktari: b.dokumMiktari,
    DokumMiktariKg: b.dokumMiktariKg,
    TasinacakAtikMiktari: b.tasinacakAtikMiktari,
    TasinacakAtikMiktariMax: b.tasinacakAtikMiktariMax,
    AtikMiktariMaxKg: b.atikMiktariMaxKg,
    Araclar: araclar,
    IlceBelediyeler_TasimaKabul_Araclar: araclar,
  };
}

/** GET liste/kamu-fisleri satırı. FisNo basılı fiş numarasıdır (KF-{FisNo}-KF); Araclar araç kimlikleridir. */
export function kamuFisSatiriGorunumu(f: any) {
  return {
    FisTeslimId: kimlik(f.fisTeslimId),
    FisNo: f.fisNo,
    FirmaId: kimlik(f.firmaId),
    FirmaAdi: f.firmaAdi,
    Tasinacak: f.tasinacak,
    Tasinan: f.tasinan,
    Araclar: (f.aracIdleri ?? []).map(kimlik),
  };
}

/** POST kontrol/kamu-fis ve kontrol/nakit yanıtı. */
export function kontrolGorunumu(k: any) {
  return {
    FisTeslimId: kimlik(k.fisTeslimId),
    FirmaId: kimlik(k.firmaId),
    FirmaAdi: k.firmaAdi,
    GuncelBakiye: k.guncelBakiye,
    Araclar: (k.araclar ?? []).map(aracOzeti),
  };
}

/** GET tanim/depolama-alani → eski "DepoalamaAlani / Saha / BirimFiyat / AracBirimFiyat" biçimi. */
export function depolamaAlaniGorunumu(a: any) {
  if (!a) return { DepoalamaAlani: null, Saha: [], BirimFiyat: [], AracBirimFiyat: [] };
  return {
    DepoalamaAlani: {
      DepolamaAlanId: kimlik(a.depolamaAlanId),
      DepolamaAlanAdi: a.depolamaAlanAdi,
      KantarVarMi: a.kantarVarMi,
      OgsAktif: a.ogsAktif,
    },
    Saha: (a.sahalar ?? []).map((s: any) => ({ DepolamaAlaniSahaId: kimlik(s.sahaId), SahaAdi: s.sahaAdi })),
    BirimFiyat: (a.birimFiyatlar ?? []).map((b: any) => ({ IlId: b.ilId, IlAdi: b.ilAdi, BirimFiyat: b.birimFiyat })),
    AracBirimFiyat: (a.aracFiyatlari ?? []).map((f: any) => ({ AracCinsiId: kimlik(f.aracCinsiId), AracCinsi: f.aracCinsi, Fiyat: f.fiyat })),
  };
}

/** GET tanim/atik-cinsleri satırı. */
export function atikCinsiGorunumu(a: any) {
  return { AtikCinsiId: kimlik(a.atikCinsiId), AtikCinsi: a.atikCinsi };
}

/**
 * GET rapor/dokum satırı → ızgara alanları. HafriyatDokumId kaydın Guid kimliğidir (seçim, ceza, dara, görsel); basılı fiş
 * numarası FisNo'dur. Tonaj net tonajdır (eski rapor gibi).
 */
export function raporSatiriGorunumu(r: any) {
  return {
    HafriyatDokumId: kimlik(r.id),
    FisNo: r.fisNo,
    KamuFis: r.kamuFis === true,
    Manuel: r.manuel === true,
    Tur: r.tur,
    BelgeId: kimlik(r.belgeId),
    IslemTarihi: r.islemTarihi,
    IslemYapan: r.islemYapan,
    DepolamaAlanId: kimlik(r.depolamaAlanId),
    DepolamaAlanAdi: r.depolamaAlanAdi,
    SahaAdi: r.sahaAdi,
    FirmaId: kimlik(r.firmaId),
    FirmaAdi: r.firmaAdi,
    PlakaNo: r.plakaNo,
    Dara: r.dara,
    BelgeNo: r.belgeNo,
    BirimFiyat: r.birimFiyat,
    Tonaj: r.tonaj,
    Tutar: r.tutar,
    Bakiye: r.bakiye,
    ToplamDokumMiktari: r.toplamDokumMiktari,
    BelgeMiktari: r.belgeMiktari,
    BarkodNo: r.barkodNo,
    Aciklama: r.aciklama,
    AtikCinsi: r.atikCinsi,
    VehicleFrom: r.geldigiYer,
    VehicleTo: r.gittigiYer,
  };
}

/**
 * POST dokum yanıtı (KantarCoreDokumFisi) → fiş şablonu alanları (fis/template.txt). {{HafriyatDokumId}} eskiden de basılı fiş
 * numarasıydı (eski "fisno"); yeni sözleşmede fisNo. Tonaj brüt, NetTonaj net tonajdır.
 */
export function fisYazdirmaVerisi(f: any, kantarAdi: string, serbestDokum: boolean) {
  return {
    KantarAdi: kantarAdi,
    HafriyatDokumId: f.fisNo,
    IslemTarihi: f.islemTarihi ? moment(f.islemTarihi).format('DD.MM.yyyy HH:mm') : '',
    FirmaAdi: f.firmaAdi,
    PlakaNo: f.plakaNo,
    Tonaj: f.tonaj,
    Dara: f.dara,
    NetTonaj: f.netTonaj,
    Tutar: f.tutar,
    Bakiye: f.bakiye,
    BelgeNo: f.belgeNo,
    BelgeMiktari: f.belgeMiktari,
    BelgeTopDok: f.belgeToplamDokum,
    BelgeKalMik: f.belgeKalanMiktar,
    AtikCinsi: serbestDokum ? f.atikCinsi : '',
    GeldigiYer: serbestDokum ? f.geldigiYer : '',
    GittigiYer: serbestDokum ? f.gittigiYer : '',
  };
}
