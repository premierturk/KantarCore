# KantarCore — Kurum içi sertifikanın tanıtılması (kurulum kılavuzu)

Bu kılavuz, HYBSCORE sunucusu **kurum içi bir sertifika yetkilisi (iç kök CA)** tarafından imzalanmış sertifikayla
yayınlandığında kantar bilgisayarının bu sertifikaya nasıl güvendirileceğini anlatır. Sertifika doğrulaması KantarCore'da
**her zaman açıktır** (İG-K19, 2026-12-23); doğrulamayı kapatan ya da atlayan bir ayar yoktur ve eklenmeyecektir.

## 1. Neden iki ayrı güven deposu var?

KantarCore iki farklı ağ yığını kullanır:

| İşlem | Çalıştığı yer | Güvendiği kök sertifikalar |
|---|---|---|
| Giriş, döküm kaydı, listeler, raporlar, sağlık yoklaması | Uygulama penceresi (Chromium) | **Windows sertifika deposu** (Güvenilen Kök Sertifika Yetkilileri) |
| Kamera görseli yükleme (`dokum/{id}/gorsel`) | Ana süreç (Node.js / axios) | **Electron'a gömülü kök listesi** (Mozilla); Windows deposunu okumaz |

Bu yüzden iç CA'yı yalnız Windows deposuna eklemek giriş ve döküm sorununu çözer. Kamera görselleri ise yüklenmemeye
devam eder.

### Belirti

- Kök CA Windows deposunda **yoksa** giriş ekranında sunucuya ulaşılamaz. Sertifika hatası bağlantı hatası gibi görünür.
- Kök CA Windows deposunda **varsa** giriş ve döküm çalışır. Ancak her dökümden sonra şu uyarı çıkar:
  "Döküm kaydedildi; kamera görseli yüklenemedi (…). … Sunucu güvenlik sertifikası doğrulanamadı (geçersiz ya da
  güvenilmeyen sertifika); sistem yöneticinize bildiriniz."
  - Uygulama günlüğünde `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `SELF_SIGNED_CERT_IN_CHAIN` ya da
    `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` görünür.
  - Döküm kaydı etkilenmez; yalnız görsel yüklenmez.

## 2. Önerilen yöntem (bugünkü sürüm, Electron 13.6.9)

### 2.1 Sunucu sertifikası: genel güvenilir sertifika (önerilen)

Kamera yüklemesinin kod değişikliği olmadan çalışmasının tek yolu şudur: kantarın kullandığı sunucu adresi (kantar
ayarlarındaki servis adresi), **genel güvenilir bir CA'nın** imzaladığı sertifikayla yayınlanmalıdır. Bu adres için kurumun
mevcut ticari ya da genel sertifikası kullanılabilir.

- IIS bağlamasında ara sertifikalar da sunulmalıdır (tam zincir). Eksik ara sertifika da aynı hatayı verir.
- Bu durumda kantar bilgisayarında ek kurulum gerekmez.

### 2.2 İç CA zorunluysa: Windows deposuna ekleme (giriş ve döküm için)

Sunucu iç CA sertifikasıyla kalacaksa kök CA Windows deposuna **makine düzeyinde** eklenir. Etki alanındaki
bilgisayarlarda tercih edilen yol Grup İlkesi'dir: *Bilgisayar Yapılandırması → İlkeler → Windows Ayarları → Güvenlik
Ayarları → Ortak Anahtar İlkeleri → Güvenilen Kök Sertifika Yetkilileri*.

Tek bilgisayarda, yönetici komut isteminde:

```bat
certutil -addstore -f Root C:\Kurulum\kurum-kok-ca.cer
```

Grafik arayüzle de yapılabilir: `certlm.msc` → *Güvenilen Kök Sertifika Yetkilileri* → *Sertifikalar* → sağ tık →
*Tüm Görevler* → *Al*.

Bu adım giriş, döküm ve listeleri çözer. **Kamera görseli yüklemesini çözmez** (bkz. 2.3).

### 2.3 Kamera görseli ve `NODE_EXTRA_CA_CERTS`

Node.js'te ek kök sertifika için kullanılan `NODE_EXTRA_CA_CERTS` ortam değişkeni KantarCore'un kullandığı
**Electron 13.6.9'da etkisizdir**. Test edildi (bkz. §6): değişken tanımlıyken de ana süreçteki yükleme
`UNABLE_TO_VERIFY_LEAF_SIGNATURE` ile reddedildi. Aynı değişken bağımsız Node.js 16'da işe yaradı.

Bu yüzden bugünkü sürümde iç CA'lı sunucuya kamera görseli yüklemek için kantar bilgisayarında yapılabilecek, doğrulamayı
koruyan bir kurulum adımı **yoktur**. Seçenekler:

1. Sunucu adresini genel güvenilir sertifikayla yayınlamak (2.1). Önerilen; kod değişikliği gerektirmez.
2. Uygulamada yapılacak, doğrulamayı **açık tutan** bir değişiklik. Ürün kararı gerektirir; uygulanmadı:
   - **A:** Kamera yüklemesi Electron'un Chromium ağ yığınıyla (`net`) yapılır. Böylece giriş ve dökümle aynı Windows
     deposu kullanılır ve tek kurulum adımı (2.2) yeterli olur.
   - **B:** Kurulumda verilen bir PEM dosyasındaki kurum kök CA'sı, Node'un kök listesine **eklenerek** (yerine değil)
     yükleme isteğine güven çapası olarak verilir. Prova testinde bu yöntemin doğru CA ile yüklemeyi açtığı, yanlış CA ile
     reddi sürdürdüğü görüldü.

## 3. Kök CA'nın dışa aktarılması (PEM / Base-64)

Kök CA sertifikası kurumun PKI yöneticisinden alınmalıdır. Bir bilgisayarda zaten güvenilir olarak yüklüyse oradan dışa
aktarılabilir:

1. Parmak izini bulun: `certutil -store Root` (ya da `certlm.msc` → Güvenilen Kök Sertifika Yetkilileri).
   - Kök CA'nın *Verilen* ve *Veren* alanları aynıdır.
   - Sunucunun kendi (yaprak) sertifikası kök değildir; dışa aktarmayın.
2. Grafik arayüzle: sertifikaya sağ tık → *Tüm Görevler* → *Dışa Aktar* → **"Base-64 kodlu X.509 (.CER)"**.
   Özel anahtar **dışa aktarılmaz** (seçenek gelirse "Hayır").
3. Komut satırıyla (PowerShell):

   ```powershell
   $c = Get-ChildItem Cert:\LocalMachine\Root\<PARMAK_IZI>
   Export-Certificate -Cert $c -FilePath C:\Kurulum\kurum-kok-ca.der.cer
   certutil -encode C:\Kurulum\kurum-kok-ca.der.cer C:\Kurulum\kurum-kok-ca.pem
   ```

   `.pem` dosyası `-----BEGIN CERTIFICATE-----` ile başlar. Birden çok kök gerekiyorsa aynı dosyaya art arda eklenebilir.

## 4. Doğrulama (düzeldiğinde operatör ne görür?)

- Giriş ekranında sunucu bağlantı hatası yoktur; giriş yapılır.
- Kameralı sahada döküm kaydedildikten sonra "kamera görseli yüklenemedi" uyarısı **çıkmaz**.
- Görsel, web arayüzünde ilgili dökümün görsellerinde görünür.
- Uygulama günlüğünde `UPLOAD IMAGE` adımından sonra `STATUS: 200` yazar.
- Sorun sürerse günlükteki hata kodunu sistem yöneticisine iletin:
  - `CERT_HAS_EXPIRED`: sunucu sertifikasının süresi dolmuş.
  - `ERR_TLS_CERT_ALTNAME_INVALID`: sertifika, kantarın kullandığı adres için verilmemiş.
  - `UNABLE_TO_VERIFY_LEAF_SIGNATURE` / `SELF_SIGNED_CERT_IN_CHAIN`: kök ya da ara sertifikaya güvenilmiyor.

## 5. Yapılmaması gerekenler

- `NODE_TLS_REJECT_UNAUTHORIZED=0` tanımlamayın. Bu, bütün sertifika doğrulamasını kapatır; trafiği araya giren herkes
  okuyabilir ve değiştirebilir.
- Uygulamaya ya da yapılandırmasına "sertifika hatasını yok say", `rejectUnauthorized: false` ya da benzeri bir seçenek
  eklemeyin, eklenmesini istemeyin.
- Sunucunun yaprak sertifikasını ya da kendinden imzalı tek bir sunucu sertifikasını "Güvenilen Kök" deposuna koymayın.
  Yalnız kurumun kök CA'sı eklenir.
- Kök CA'nın **özel anahtarını** kantar bilgisayarına kopyalamayın.
- `NODE_EXTRA_CA_CERTS`'i bu sürümde çözüm sanmayın. Zararsızdır ama etkisizdir (2.3).
- Kurulum sırasında sertifika uyarılarını "devam et" diyerek geçmeyin. Uyarı, yukarıdaki adımlardan biri eksik demektir.

## 6. Test kanıtı (prova, 2026-12-23)

Ortam yerel ve yalıtılmıştı; dış istek yapılmadı:

- Geçici bir test kök CA'sı üretildi. `localhost` / `127.0.0.1` için bu CA'nın imzaladığı sunucu sertifikasıyla yerel bir
  HTTPS sunucusu açıldı.
- Electron 13.6.9 ana sürecinde, depodaki axios ile kamera yüklemesiyle aynı çok parçalı POST gönderildi.

| Durum | Sonuç |
|---|---|
| Değişken yok | `UNABLE_TO_VERIFY_LEAF_SIGNATURE` (reddedildi) |
| `NODE_EXTRA_CA_CERTS=<ca.pem>` (süreç başlarken tanımlı) | `UNABLE_TO_VERIFY_LEAF_SIGNATURE` (**etkisiz**) |
| Aynı değişken, bağımsız Node.js 16 | 200 (etkili) |
| Aynı değişken, `ELECTRON_RUN_AS_NODE=1` | `UNABLE_TO_VERIFY_LEAF_SIGNATURE` (etkisiz) |
| Electron `net` (Chromium), değişken tanımlı, CA Windows deposunda değil | `net::ERR_CERT_AUTHORITY_INVALID` (Chromium Windows deposunu kullanır) |
| Alternatif B: istek ajanına kök listesi + doğru CA | 200 |
| Alternatif B: istek ajanına kök listesi + başka bir CA | `UNABLE_TO_VERIFY_LEAF_SIGNATURE` (doğrulama sürüyor) |

Testin sınırları:

- Test CA'sı Windows deposuna eklenmedi (sistem değişikliği yapılmadı).
- Paketlenmiş kurulum ve gerçek kamera çekimi denenmedi.
- Yalnız paketlenmemiş Electron 13.6.9 ile çalışıldı.
