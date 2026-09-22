# HYBS Kantar Core - Saha Destek ve Operasyon El Kitabı

Bu doküman, **Kantar Core (HYBS Kantar)** uygulamasının saha kurulumu, donanım entegrasyonları (Kantar İndikatörü, PTS, RFID HGS Antenleri, Fiş Yazıcı, Kameralar), ayar menüleri, sistem şifreleri ve kullanıcı destek sürecinde karşılaşılabilecek tüm teknik/operasyonel sorunların çözümü için **1. Seviye Saha Destek Personeli** hedef alınarak hazırlanmıştır.

---

## 1. Hızlı Referans ve Sistem Şifreleri

Destek personeli müdahalelerinde en sık ihtiyaç duyulacak erişim ve giriş bilgileri aşağıda özetlenmiştir:

| Sistem / Ekran | Kullanıcı Adı / Türü | Şifre | Açıklama / Port |
| :--- | :--- | :--- | :--- |
| **Kantar Core Ayarlar Menüsü** | Sol üst Ayarlar | `premier123**` | Uygulama içi tüm donanım ve servis ayarları |
| **PTS Arayüzü (Plaka Tespit)** | Standard Kullanıcı (`pt`) | `premier123**` | Web Arayüzü (`http://127.0.0.1:8081` veya `8080`) |
| **PTS Admin Girişi** | Yönetici (`sefaAkman`) | `Pt!SA21**` | ROI seçimi, kamera ve performans ayarları |
| **Takipsan Wi-Fi (SmartGate)** | Wi-Fi SSID Şifresi | `3536` + Seri No Son 4 Hanesi | Örn: Seri No `12345678` ise Şifre: `35365678` (Önüne 0 eklenebilir) |
| **SmartGate Wi-Fi Arayüz IP** | Tarayıcı IP | `192.168.4.1` | Wi-Fi'ye bağlandıktan sonra anten arayüzü |
| **Geliştirici Konsolu (DevTools)** | Ana Ekran Kısayolu | `Ctrl + F12` | Hata loglarını ve IPC iletişimini izleme |
| **Ayarlar Konsolu (DevTools)** | Ayarlar Ekranı Kısayolu | `Ctrl + F11` | Ayarlar penceresi hata ayıklama |

---

## 2. Sistem Mimarisi ve Dosya Yapısı

Uygulama **Electron + Angular** mimarisinde çalışır ve arka planda yardımcı `.exe` servislerini çalıştırır.

- **Ana Yapılandırma Dosyası:** `%APPDATA%\HYBS_Kantar\kantarConfig.json` (veya kullanıcı klasöründeki AppData alanı).
- **Fiş Şablonları:** `fis/template.txt` ve `fis/output.txt`.
- **PTS Servisi:** `PlakaTespit/PlakaTespit.exe` (Ayar dosyası: `PlakaTespit/config.yaml`).
- **RFID Anten Servisi:** `readerApp/ReaderApp.exe` veya `readerApp/ReaderAppSerialPort.exe`.
- **Yardımcı Araçlar (Tools):**
  - **Hercules Port Test:** `hercules/hercules_3-2-8.exe`
  - **Takipsan Anten Konfigürasyon:** `antenConfigTools/TakipsanAntenAyarProgrami.exe`

> [!IMPORTANT]
> Uygulama kapatılırken varsayılan `X` butonu bazen arka plan servislerini tam sonlandıramayabilir. Tam kapatma veya takılma durumlarında **Görev Yöneticisi (TaskManager)** üzerinden `HYBS_Kantar.exe`, `ReaderApp.exe`, `ReaderAppSerialPort.exe` ve `PlakaTespit.exe` süreçlerinin sonlandırılması gerekir.

---

## 3. Genel Ayarlar ve İlk Kurulum Yapılandırması

Uygulama ilk açıldığında yapılandırma yoksa otomatik olarak **Ayarlar** ekranı açılır. Daha sonra değişiklik yapmak için sol üst menüden **Ayarlar** tıklanıp şifre olarak **`premier123**`** girilmelidir.

### 3.1. Genel Ayarlar
- **Kantar Adı:** Sadece sistem loglama amacıyla kullanılır (Örn: `Balçık Kantar 1`).
- **Depolama Alan ID:** HYBS web sistemindeki saha/depolama alanına ait ID numarası birebir girilmelidir.
- **Service URL:** HYBS web servis adresi. Varsayılan: `https://hybs.kocaeli.bel.tr` (Sonundaki slash eklenebilir/çıkarılabilir).

### 3.2. Barkod Okuyucu ve Belgesiz Giriş
- **Klavye Girişi (Barkod Okuyucu):**
  - Seçenek pasif ise: Sadece barkod okuyucu cihazlar tetiklenir.
  - Seçenek aktif ise: Hem fiziksel klavyeden manuel giriş hem de barkod okuyucu aktif olur.
- **Belgesiz Giriş (Serbest Döküm):** Aktif edildiğinde sahaya giren araçların resmi taşıma belgesi olmadan, sadece atık cinsi seçilerek tartım/döküm yapılmasına izin verir.

---

## 4. Donanım Entegrasyonları ve Yapılandırması

### 4.1. Fiş Yazıcı (Termal Yazıcı) Entegrasyonu
- **Fiş Yazdır:** Aktif işaretlenmelidir.
- **Yazıcı Adı:** Windows Aygıtlar ve Yazıcılar altındaki yazıcı ismi **birebir harf ve karakter eşleşmesi** ile yazılmalıdır.
- **Şablon / Template Düzenleme:**
  - Her saha kurulumunda `fis/template.txt` dosyası incelenmeli ve saha ihtiyaçlarına göre başlık/dipnot alanları düzenlenmelidir.
  - **Termal Yazıcı Font Kuralı:** Fiş çıktılarının düzgün hizalanması ve okunması için font boyutu **`8pt`** ve stil **`bold`** (kalın) olarak ayarlanmalıdır.

---

### 4.2. Kantar İndikatörü ve Seri Port (RS232) Entegrasyonu
Tonnage (kütle) verisi kantar indikatöründen seri port aracılığıyla alınır.

1. **Kantar Var mı?:** Aktif edilmelidir.
2. **Kantar Marka:** Sahadaki indikatör markasına uygun seçenek girilmelidir/seçilmelidir:
   - `tartanTarim`, `netKantar`, `ideKantar`, `tamTarti`, `tunayKantar`, `tunaylarKantar`, `uzayKantar`, `weiloKantar`, `kirazpinarKantar`, `testKantar`.
3. **COM Port Number:** İndikatörün bağlı olduğu COM portu (Örn: `COM1`, `COM3`).
4. **BaudRate / DataBits / Parity / AutoOpen:** İndikatör kılavuzuna göre girilmelidir (Genellikle `9600` Baud, `8` DataBits, `none` Parity).

#### İndikatör Port/BaudRate Tespit Etme (Hercules Kullanımı):
Eğer sahadaki indikatörün COM portu veya BaudRate ayarları bilinmiyorsa:
1. Uygulamayı Görev Yöneticisinden kapatın.
2. `hercules/hercules_3-2-8.exe` programını çalıştırın.
3. **Serial** sekmesine gelin.
4. Sırayla COM portları ve Baud rate değerlerini (9600, 4800, 19200 vb.) seçip **Open** butonuna basın.
5. Alt panelde sürekli değişen kütle/sayısal veri akışı görünüyorsa doğru COM ve Baud rate bulunmuş demektir.
6. Bulunan değerleri Kantar Core Ayarlar menüsüne işleyin.

---

### 4.3. RFID Anten / HGS Entegrasyonu

> [!WARNING]
> Eski **ReaderAPP** bağımsız uygulaması komple iptal edilmiştir. Tüm anten işlemleri Kantar Core içerisindeki tümleşik servisler ile yönetilir.

Sistemde 3 farklı Anten seçeneği bulunur:

#### A. Takipsan Wifisiz (Standart TCP Anten)
- **Anten Tipi:** `Takipsan` seçilir.
- **ReaderAPP / ReaderSerialPort:** `ReaderAPP` işaretlenir.
- Anten TCP üzerinden Kantar Core'un `5555` portuna bağlanır.

#### B. Takipsan Wi-Fi (SmartGate Anten)
1. **Wi-Fi Bağlantısı:** Bilgisayardan antenin yaydığı Wi-Fi ağına bağlanın.
   - **SSID:** SmartGate / Takipsan
   - **Wi-Fi Şifresi:** `3536` + Anten Seri Numarasının Son 4 Hanesi (Örn: Seri No `...4567` ise Şifre: `35364567`).
2. **Arayüz Erişimi:** Tarayıcıdan `http://192.168.4.1` adresine girin.
3. **Ayarlar:** Power ayarı, Bilgisayar IP adresi ve Target Port: **`5555`** olarak yapılandırılır.
4. **Ayar Programı Kullanımı:** Gerekirse `antenConfigTools/TakipsanAntenAyarProgrami.exe` veya `TCPIP config` programı açılarak "Ara / Find" denilerek anten tespit edilir ve konfigürasyon dosyası yüklenir.

#### C. Hopland Anten (Mert Entegrasyonu)
- **Anten Tipi:** `Hopland` seçilir.
- **ReaderSerialPort:** Aktif edilir (`antenseriport: true`).
- **Anten Com:** Seri port üzerinden bağlıysa `COM6` şeklinde yazılır (Örn: `COM6`).
- **TCP IP/Port Yapılandırması:** Eğer IP üzerinden bağlanıyorsa:
  - **Anten IP:** Antenin IP adresi
  - **PC IP:** Bilgisayarın IP adresi
  - **Anten Port:** Anten iletişim portu
- **Anten Restart:** Anten kilitlendiğinde veya okuma yapmadığında Ayarlar ekranındaki **Restart** butonuna basılarak antene `AA010F000094CF` restart komutu gönderilebilir.

---

### 4.4. Plaka Tanıma Sistemi (PTS Entegrasyonu)
PTS, kameradan alınan canlı görüntü üzerinden araç plakasını okuyarak Kantar Core'a iletir (`127.0.0.1:8081` TCP socket).

1. **PTS Var mı?:** Ayarlar ekranında aktif edilmelidir.
2. **Arayüze Erişim ve Şifreler:**
   - Web tarayıcıdan `http://127.0.0.1:8081` (veya bazı sahalarda `8080`) adresine girilir.
   - **Kullanıcı Girişi:** `pt` / **Şifre:** `premier123**`
   - **Yönetici Girişi:** `sefaAkman` / **Şifre:** `Pt!SA21**`
3. **Kamera Tarama ve Seçimi:**
   - Arayüzde "Kamera Tara" denilerek ağdaki kameralar taranır.
   - Listelenen kameralardan yanında **OK** yazan ve görüntü veren kamera seçilir.
   - Gerekirse kamera RTSP URL adresi manuel girilir (Örn: `rtsp://kullanici:sifre@192.168.1.X:554/stream1`).
4. **Performans Modu (Performance Mode):**
   - **Eko (Eco)** ve **Normal** seçenekleri bulunur.
   - Bilgisayarı yormaması ve stabil çalışması için sahalarda genellikle **Eko** mod tercih edilir (Sistem kaynağı yeterli ise Normal seçilebilir).
5. **ROI Seçimi (Region of Interest / Algılama Alanı):**
   - PTS ekranında "ROI Seç" butonuna basılarak ekranda araç plakasının geçeceği açı/kutu belirlenir. Bu işlem plaka okuma başarısını doğrudan artırır.

---

### 4.5. Kamera Entegrasyonu
- Ayarlar ekranında **Kameralar** bölümünden "Yeni Kamera Ekle" denilerek kamera adı ve RTSP URL adresi girilir.
- Kamera isimleri HYBS panelinde tanımlı olan isimlerle birebir eşleşmelidir.

---

## 5. En Sık Karşılaşılan Sorunlar ve Çözüm Adımları

Sahada karşılaşılabilecek durumların **%95'i yazılımsal hata değil, donanım/bağlantı kilitlenmeleridir**.

### 🔴 Sorun 1: Tonaj Ekranına Veri Gelmiyor / Tonaj Sıfırda Takıldı
- **Olası Neden:** İndikatör kablosu gevşemiş, seri port kilitlenmiş veya kantar üzerinde stabil kütle oluşmamış olabilir.
- **Çözüm Adımları:**
  1. Aracı kantar üzerinden bir miktar geriye alıp tekrar kantar üzerine sürün (**Aşağı atıp geri alma**).
  2. COM port kablosunu (RS232/USB çevirici) söküp tekrar takın.
  3. `hercules_3-2-8.exe` programını açarak indikatörden ham veri gelip gelmediğini kontrol edin.
  4. Ayarlar menüsünden Kantar Markası ve BaudRate değerlerinin doğru olduğunu doğrulayın.

---

### 🔴 Sorun 2: PTS ve/veya RFID Anten Etiket / Plaka Okumuyor
- **Olası Neden:** Arka plan servisleri (`PlakaTespit.exe`, `ReaderApp.exe`) kapanmış veya anten konfigürasyonu bozulmuş olabilir.
- **Çözüm Adımları:**
  1. **PTS Kontrolü:**
     - Görev Yöneticisini açıp `PlakaTespit.exe` çalışıyor mu bakın.
     - `http://127.0.0.1:8081` adresine girin. Kamera durumunun yanında **OK** yazıyor mu ve "Gönderildi" ibaresi çıkıyor mu kontrol edin.
     - "Gönderildi" yazmıyorsa veya kamera yoksa RTSP kamera bağlantısını ve IP ping durumunu kontrol edin.
  2. **Anten Kontrolü:**
     - Hopland anten ise Ayarlar ekranındaki **Anten Restart** butonuna basın.
     - Takipsan Wi-Fi ise `192.168.4.1` arayüzünden veya `antenConfigTools/TakipsanAntenAyarProgrami.exe` ile anten IP, Port (5555) ve Power ayarlarını kontrol edin.
     - Hercules ile anten portundan (5555 vb.) veri akışı dinlemesi yapın.

---

### 🔴 Sorun 3: Belge Okutuldu Ama Plaka Ekranına Gelmedi
- **Olası Neden:** Okutulan taşıma belgesi sistemde o plakaya tanımlı/kayıtlı değildir.
- **Çözüm Adımları:**
  - Bu bir yazılım hatası değildir. HYBS Web Arayüzünden araç ve belge kayıtlarını kontrol edin. Belgede araç plakası tanımlı değilse plaka otomatik gelmez.

---

### 🔴 Sorun 4: Uygulamada Donma, Kasma veya Yanıt Vermeme Oluyor
- **Olası Neden:** Uzun süreli açık kalmaya bağlı Electron/Node bellek birikmesi.
- **Çözüm Adımları:**
  1. `Ctrl + Shift + Esc` ile **Görev Yöneticisi**'ni açın.
  2. `HYBS_Kantar.exe`, `ReaderApp.exe`, `ReaderAppSerialPort.exe` ve `PlakaTespit.exe` işlemlerini **Görevi Sonlandır** ile kapatın.
  3. Masaüstündeki kısayoldan uygulamayı tekrar açın.

---

### 🔴 Sorun 5: HYBS / API İşlemlerinde Geç Dönüş (Yavaşlık)
- **Olası Neden:** Sahadaki internet bağlantı yavaşlığı veya HYBS merkez sunucu yoğunluğu.
- **Çözüm Adımları:**
  - Yerel istemci tarafında yapılacak bir işlem yoktur. İnternet bağlantısını (Ping / Hız testi) kontrol edin. Merkez sunucu servislerinin durumunu doğrulayın.

---

### 🔴 Sorun 6: Fiş Yazıcı Çıktı Vermiyor veya Çıktı Düzeni Bozuk
- **Çözüm Adımları:**
  1. Yazıcının USB kablosunu ve açık olduğunu kontrol edin.
  2. Windows "Aygıtlar ve Yazıcılar" altındaki yazıcı adının, Kantar Core **Ayarlar -> Yazıcı Adı** alanıyla **birebir aynı** olduğunu doğrulayın.
  3. Fiş yazdır seçeneğinin açık olduğunu doğrulayın.
  4. `fis/template.txt` dosyasındaki font boyutunun `8pt` ve `bold` olduğunu kontrol edin.

---

## 6. Saha Destek Personeli Özet Kontrol Listesi (Checklist)

Saha desteğe gitmeden veya uzaktan bağlanıldığında takip edilecek sıra:

- [ ] **Görev Yöneticisi:** `HYBS_Kantar.exe`, `PlakaTespit.exe`, `ReaderApp.exe` aktif mi?
- [ ] **Ayarlar Şifresi:** `premier123**` ile Ayarlara girildi mi?
- [ ] **Depolama ID ve URL:** HYBS Depolama ID doğru mu? URL `https://hybs.kocaeli.bel.tr` mi?
- [ ] **Kantar/Seri Port:** Hercules ile COM port veri akışı var mı? Marka doğru seçildi mi?
- [ ] **PTS Web Arayüz:** `http://127.0.0.1:8081` açılıyor mu? Kamera OK mi? ROI seçili mi? Şifre `Pt!SA21**` / `premier123**`.
- [ ] **HGS / Anten:** Anten Tipi doğru mu? Hopland ise Restart yapıldı mı? Takipsan ise 5555 port ve Wi-Fi IP `192.168.4.1` kontrol edildi mi?
- [ ] **Yazıcı:** Fiş Yazdır aktif mi? Yazıcı adı Windows'taki ile aynı mı? `template.txt` font 8pt bold mu?
- [ ] **DevTools:** Sorun anında `Ctrl + F12` basarak konsol hata mesajları incelendi mi?
