const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");
const axios = require("axios");

/** Sertifika doğrulama hatası kodları (yalnız anlaşılır kayıt metni için; doğrulama atlanmaz). */
const TLS_HATALARI = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

/**
 * Görseli HYBSCORE kantar ucuna yükler: POST {servis}/kantar-core/v1/dokum/{id}/gorsel (multipart, tek dosya, isteğe bağlı
 * "ad" alanı). Uç kantar oturumu ister: Angular tarafının gönderdiği belirteç "Authorization: Bearer" başlığıyla eklenir.
 */
async function uploadImage(uploadUrl, token, filename, filePath, printToAngular) {
  try {
    printToAngular("========== UPLOAD IMAGE BAŞLADI ==========");
    printToAngular(`UPLOAD URL: ${uploadUrl}`);
    printToAngular(`FILE: ${filePath}`);
    const boundary =
      "----WebKitFormBoundary" + Math.random().toString(36).substring(2);
    const fileBuffer = fs.readFileSync(filePath);

    const bodyBuffer = Buffer.concat([
      Buffer.from(`--${boundary}\r\n`),
      Buffer.from(`Content-Disposition: form-data; name="ad"\r\n\r\n`),
      Buffer.from(`${filename}\r\n`),

      Buffer.from(`--${boundary}\r\n`),
      Buffer.from(
        `Content-Disposition: form-data; name="dosya"; filename="${filename}"\r\n`,
      ),
      Buffer.from(`Content-Type: image/jpeg\r\n\r\n`),
      fileBuffer,
      Buffer.from(`\r\n`),

      Buffer.from(`--${boundary}--\r\n`),
    ]);

    console.log(`Uploading to ${uploadUrl}...`);
    // TLS sertifika doğrulaması açıktır (Node varsayılanı; 2026-12-23 kullanıcı kararı). Doğrulamayı atlayan seçenek / ajan
    // yoktur: sunucu sertifikası geçersizse yükleme yapılmaz, hata aşağıda kayda yazılır.

    const headers = {
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    printToAngular("========== AXIOS POST GÖNDERİLİYOR ==========");
    const response = await axios.post(uploadUrl, bodyBuffer, { headers });
    printToAngular("========== AXIOS RESPONSE GELDİ ==========");
    printToAngular(`STATUS: ${response.status}`);
    printToAngular(`DATA: ${JSON.stringify(response.data)}`);
    console.log("Upload response:", response.status, response.data);
    return response.data;
  } catch (err) {
    printToAngular("========== AXIOS HATA ==========");
    printToAngular(`ERROR: ${err.message}`);
    if (TLS_HATALARI.has(err.code))
      printToAngular(`Sunucu TLS sertifikası doğrulanamadı (${err.code}); görsel yüklenmedi. Sunucu sertifikası geçerli ve güvenilir olmalıdır.`);
    console.error("Upload failed:", err.message);
    if (err.response) {
      printToAngular(`STATUS: ${err.response.status}`);
      printToAngular(`DATA: ${JSON.stringify(err.response.data)}`);
      console.error("Response data:", err.response.data);
    }
    throw err;
  }
}

class CameraCapture {
  static captureCameras(event, payload) {
    const mainJs = require("../main");
    const printToAngular = mainJs.printToAngular;

    try {
      const { plaka, cameras, uploadUrl, token } = payload || {};
      console.log("Kamera yakalama baslatildi...", { plaka, uploadUrl, kamera: cameras ? cameras.length : 0 }); // belirteç loglanmaz

      const targetDir = os.tmpdir();
      printToAngular(`Gecici hedef dizin: ${targetDir}`);

      let ffmpegPath = path.join(__dirname, "..", "ffmpeg", "ffmpeg.exe");
      if (!fs.existsSync(ffmpegPath)) {
        const prodPath = path.join(
          process.resourcesPath,
          "..",
          "ffmpeg",
          "ffmpeg.exe",
        );
        if (fs.existsSync(prodPath)) {
          ffmpegPath = prodPath;
        } else {
          const exeDir = path.dirname(process.argv[0]);
          const exePath = path.join(exeDir, "ffmpeg", "ffmpeg.exe");
          if (fs.existsSync(exePath)) {
            ffmpegPath = exePath;
          }
        }
      }
      printToAngular(`ffmpeg.exe yolu: ${ffmpegPath}`);
      if (!fs.existsSync(ffmpegPath)) {
        printToAngular(`HATA: ffmpeg.exe bulunamadı! Yol: ${ffmpegPath}`);
        console.error(`ffmpeg.exe bulunamadi! Yol: ${ffmpegPath}`);
        return;
      }

      if (!cameras || cameras.length === 0) {
        printToAngular("Kameralar listesi bos.");
        return;
      }

      // Bağıntılı URL'leri Node.js tarafında mutlak hale getir
      let finalUploadUrl = uploadUrl;
      if (uploadUrl && uploadUrl.startsWith("/")) {
        const AppConfig = require("./app-config");
        finalUploadUrl = `${AppConfig.url}/HYS.WebApi${uploadUrl}`;
      }

      cameras.forEach((cam) => {
        const name = cam.name ? cam.name.trim() : "";
        const url = cam.url ? cam.url.trim() : "";
        if (!name || !url) {
          printToAngular("Eksik kamera adi veya URL bilgisi atlandi.");
          return;
        }

        // Dosya adı formatı: [Plaka]-[KameraAdı]
        const rawFileName = `${plaka || "BilinmeyenPlaka"}-${name}`;
        // Dosya adı için geçersiz karakterleri temizle
        const sanitizedName = rawFileName.replace(/[\/\\:*?"<>|]/g, "_");
        const filename = `${sanitizedName}.jpg`;
        const outputPath = path.join(targetDir, filename);

        printToAngular(`Kamera capture basliyor: ${name} -> ${outputPath}`);
        console.log(`Kamera capture basliyor: ${name} -> ${outputPath}`);

        // Güvenli, son derece hızlı ve optimize edilmiş FFmpeg komut argümanları
        const args = [
          "-skip_frame",
          "nokey",
          "-rtsp_transport",
          "tcp",
          "-fflags",
          "nobuffer",
          "-flags",
          "low_delay",
          "-strict",
          "experimental",
          "-analyzeduration",
          "100000",
          "-probesize",
          "100000",
          "-i",
          url,
          "-q:v",
          "10",
          "-vf",
          "scale=854x480",
          "-vframes",
          "1",
          "-y",
          outputPath,
        ];

        printToAngular(
          `FFmpeg komutu calistiriliyor: ffmpeg ${args.join(" ")}`,
        );

        const child = spawn(ffmpegPath, args);

        child.on("error", (err) => {
          printToAngular(
            `HATA [${name}]: FFmpeg baslatilamadi: ${err.message}`,
          );
          console.error(err);
        });

        const timeoutId = setTimeout(() => {
          printToAngular(`Kamera capture zaman asimi (15s): ${name}`);
          console.log(`Killing ffmpeg for camera ${name} due to timeout.`);
          child.kill("SIGKILL");
        }, 15000); // 15 seconds timeout

        child.on("close", async (code) => {
          clearTimeout(timeoutId);
          printToAngular(`Kamera capture tamamlandi: ${name} (Kod: ${code})`);
          console.log(
            `FFmpeg capture for camera ${name} completed with code ${code}`,
          );

          if (code === 0) {
            try {
              if (finalUploadUrl) {
                await uploadImage(
                  finalUploadUrl,
                  token,
                  filename,
                  outputPath,
                  printToAngular,
                );
              } else {
                printToAngular(
                  `Bilgi: uploadUrl tanimlanmadigi icin yukleme yapilmadi.`,
                );
              }
            } catch (uploadErr) {
              console.error(`Upload error for ${name}:`, uploadErr.message);
            } finally {
              // Yüklemeden sonra geçici dosyayı temizle
              try {
                if (fs.existsSync(outputPath)) {
                  fs.unlinkSync(outputPath);
                  printToAngular(`Gecici dosya silindi: ${outputPath}`);
                }
              } catch (unlinkErr) {
                console.error(`Gecici dosya silinemedi:`, unlinkErr.message);
              }
            }
          }
        });

        child.stderr.on("data", (data) => {
          const msg = data.toString();
          console.log(`ffmpeg [${name}]: ${msg}`);
          printToAngular(`ffmpeg [${name}]: ${msg}`);
        });
      });
    } catch (error) {
      printToAngular(`Kamera yakalama ana fonksiyon hatasi: ${error.message}`);
      console.error("Kamera yakalama hatasi:", error);
    }
  }
}

module.exports = CameraCapture;
