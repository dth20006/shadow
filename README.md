# 👑 Locket Gold All-In-One (dth206) — v11.1

Module Locket Gold VIP toàn diện cho iOS (Shadowrocket / Surge / Loon) kết hợp **Ultra AdBlock 37 mạng quảng cáo**, **chống vượt rào `rc-backup.com`**, **hồ sơ iOS Split-DNS Over HTTPS (`dth_dns.mobileconfig`)** và trình quản trị **Locket Custom Studio**, mang thương hiệu riêng **dth206**.

---

## 🌟 Tính Năng Nổi Bật (v11.1)

1. **Mở Khóa Locket Gold (Đến `2099-12-31`) & Chống Vượt Rào `rc-backup.com`**:
   - Mở khóa trọn bộ gói Gold (`locket_2400_1y`, `locket_1600_1y`, `locket_299_1m`, `locket_199_1m`, `com.locket02.premium.yearly`, ...) với hiệu lực từ `2006-01-26` đến `2099-12-31` (`dth_locket_rc.js` v11.1).
   - Đáp ứng đầy đủ các entitlement quyền lợi (`Gold`, `pro`, `vip`, `photobooth`, `video_60s`, `ai_features`, `custom_widget_frames`, ...).
   - **Chống vượt rào `rc-backup.com`**: Mở rộng MITM (`rc-backup.com`, `*.rc-backup.com`), `[Header Rewrite]` xóa ETag/cache, chặn QUIC/UDP 443 và xử lý response trực tiếp trên `dth_locket_rc.js` v11.1 song song với `api.revenuecat.com`.
2. **Video 60.0 Giây & Quay/Tải Từ Thư Viện**:
   - Mở khóa quay trực tiếp camera và tải video từ thư viện (Album) lên đến **60 giây** với đầy đủ âm thanh.
   - Cấu hình mã hóa tối ưu **H.264 720p** (`720x720`, `700 kbps`, `24 fps`) mượt mà, nhẹ băng thông và tương thích tốt.
3. **Kho Caption & Overlay Tiếng Việt Khủng (353+ Captions)**:
   - **👑 LOCKET GOLD VIP • DTH206 👑**: Caption VIP đầu bảng (`locketgold ib ig dth206._`).
   - Đa dạng chủ đề: **Tình Yêu & Cơm Chó 💕**, **Gen Z & Xéo Xắt 💅**, **Meme & Hài Hước 🤡**, **Bất Ổn & Hết Cứu 🫠**, **Deadline & Tiền Bạc 💸**, **Daily & Đời Sống ☕**, **Holiday / Ngày Lễ**, **Cung Hoàng Đạo**, **Chứng Nhận Locket**, ...
4. **Khung Ảnh Widget `frame_gold_vip` & PhotoBooth Filters**:
   - Hỗ trợ khung Widget Gold VIP mặc định (`frame_gold_vip` / `widget_frame_gemini.png`) và các khung PhotoBooth (`frame_photobooth_kr.png`, `frame_photobooth_retro.png`, `photobooth_frame.png`).
   - Tích hợp **35+ bộ lọc PhotoBooth & Color LUTs** (`dth_unlocked.js`) kết hợp engine `dth_filter.js` xử lý màu thực qua `wsrv.nl`.
5. **Gửi Cho Riêng Mình (Self-Only Mode)**:
   - Kích hoạt `send_to_self_only_mode` cho phép đăng ảnh/video vào kho lưu trữ cá nhân mà không cần gửi cho bạn bè.
6. **AI Camera, Stickers & `999,999` AI Credits**:
   - Mở khóa AI Appearance, AI Outfits, AI Hair, AI Lens, cấp **`999,999` AI credits**, map sticker `stk_dio_*` và tự động unblur feed / xử lý fallback HTTP 4xx/5xx trong `dth_filter.js`.
7. **Ultra AdBlock 37 Mạng Quảng Cáo & Bảo Vệ Quyền Riêng Tư**:
   - Chặn triệt để **37 mạng quảng cáo** phổ biến: Google/YouTube Ads (`googlesyndication.com`, `doubleclick.net`, `googleadservices.com`, `adservice.google.com`, `admob.com`, `imasdk.googleapis.com`, `ads.youtube.com`, ...), Meta Ads (`ads.facebook.com`, `pixel.facebook.com`), Unity Ads, AppLovin, IronSource, Vungle, Pangle, Tapjoy, Chartboost, InMobi, Smaato, Mintegral, AdColony, Amazon AdSystem...
   - **Giữ an toàn tuyệt đối cho Locket, Spotify và YouTube media** (không chặn các domain cốt lõi như `api.locketcamera.com`, `spotify.com`, `youtubei.googleapis.com`, `googlevideo.com`, `revenuecat.com`, `rc-backup.com`).
   - Tắt quảng cáo nội bộ Locket (`history_ads_mode: off`), chặn `appattest.apple.com`, tắt toàn bộ Telemetry / Sentry / Firebase Logging (`sentry.io`, `ingest.sentry.io`, `firebaselogging*.googleapis.com`).
   - Giới hạn bạn bè mở rộng (`999,999`), khôi phục chuỗi Streak, chặn QUIC UDP/443 trên các host MITM, xóa ETag/cache headers để tránh lỗi 304 và chuẩn hóa vùng `country_code: "us"` trong request Firebase Remote Config.
8. **Hồ Sơ iOS Split-DNS Over HTTPS (`dth_dns.mobileconfig`)**:
   - Hồ sơ cấu hình iOS Split-DNS Over HTTPS (`com.apple.dnsSettings.managed`) dùng **AdGuard DoH sạch (`https://dns.adguard-dns.com/dns-query`)**.
   - Chặn quảng cáo & telemetry (41 domain gồm 37 mạng quảng cáo + 4 domain telemetry) ngay ở tầng DNS trên iOS mà **không cài chứng chỉ Root CA lạ và không dùng DNS server bên thứ 3**.
9. **Locket Custom Studio (`app.py` + `static/index.html`)**:
   - Web Studio cục bộ chạy thuần Python 3 Standard Library để tự tạo Custom Caption Gradient, thiết kế Camera Filter / Khung PhotoBooth, cấu hình `doh_url`, sinh script JS sạch DOM và xuất file `.sgmodule`, `.module`, `.conf`, `.mobileconfig`.

---

## 🔗 Liên Kết Cài Đặt Cho iOS

Dán liên kết tương ứng vào ứng dụng proxy hoặc mở trực tiếp trên Safari iPhone:

### 1. Link Module Shadowrocket / Surge (`.sgmodule`) — Khuyên Dùng
```text
https://raw.githubusercontent.com/dth20006/shadow/main/dth.sgmodule
```

### 2. Link Module (`.module`)
```text
https://raw.githubusercontent.com/dth20006/shadow/main/dth.module
```

### 3. Link Cấu Hình Trực Tiếp (`.conf`)
```text
https://raw.githubusercontent.com/dth20006/shadow/main/dth.conf
```

### 4. Link Hồ Sơ iOS Split-DNS Over HTTPS (`.mobileconfig`)
```text
https://raw.githubusercontent.com/dth20006/shadow/main/dth_dns.mobileconfig
```

---

## 📱 Hướng Dẫn Cài Đặt Chi Tiết Trên iPhone

### Cách 1: Cài Module Locket Gold + Ultra AdBlock qua Shadowrocket
1. **Thêm Module vào Shadowrocket**:
   - Mở app **Shadowrocket** -> chọn tab **Cấu hình (Config)**.
   - Chọn mục **Mô-đun (Modules)** -> chọn **Thêm mô-đun (Add Module)**.
   - Dán liên kết `https://raw.githubusercontent.com/dth20006/shadow/main/dth.sgmodule` vào rồi nhấn **Tải về / Xong**.
2. **Cài Đặt Chứng Chỉ HTTPS Decryption (CA của Shadowrocket)**:
   - Vào **Cài đặt (Settings)** trong Shadowrocket -> **Chứng chỉ (Certificate)** -> Tạo chứng chỉ CA mới (nếu chưa có).
   - Chọn **Cài đặt chứng chỉ vào hệ thống**.
   - Mở **Cài đặt (iOS Settings)** -> **Đã tải về hồ sơ** -> bấm **Cài đặt**.
   - Vào **Cài đặt chung (General)** -> **Giới thiệu (About)** -> kéo xuống dưới cùng chọn **Cài đặt tin cậy chứng nhận (Certificate Trust Settings)** -> **BẬT tin cậy đầy đủ** cho chứng chỉ Shadowrocket.
3. **Bật VPN & Kích Hoạt Locket**:
   - Quay lại Shadowrocket, bật công tắc kết nối VPN.
   - Vuốt mở App Switcher, **vuốt tắt hẳn (Force Close) app Locket** rồi mở lại để nhận Locket Gold (tới `2099-12-31`), quay/tải video 60s (`H.264 720p`), `353+ Captions`, khung `frame_gold_vip` / PhotoBooth và `999,999` AI credits.

### Cách 2: Cài Hồ Sơ iOS Split-DNS AdBlock (`dth_dns.mobileconfig`)
> Dùng độc lập ở tầng DNS hệ thống (không cần bật VPN và **không cài chứng chỉ Root CA lạ**):

1. Mở **Safari** trên iPhone và truy cập link raw GitHub:
   `https://raw.githubusercontent.com/dth20006/shadow/main/dth_dns.mobileconfig`
   rồi bấm **Cho phép (Allow)** để tải hồ sơ về máy.
2. Mở **Cài đặt (Settings)** -> chọn **Đã tải về hồ sơ (Profile Downloaded)** -> chọn **Cài đặt (Install)** ở góc trên bên phải (nhập mật mã iPhone nếu được hỏi) -> xác nhận **Cài đặt** để kích hoạt AdGuard DoH Split-DNS.
3. Có thể bật/tắt hoặc gỡ hồ sơ bất cứ lúc nào tại **Cài đặt -> Cài đặt chung -> Quản lý VPN & Thiết bị -> DNS**.

---

## 🛠️ Chạy Locket Custom Studio Trên Máy Tính

Yêu cầu Python 3.10+ (không cần cài thêm thư viện ngoài):

```bash
python app.py
```

Sau đó mở trình duyệt tại `http://127.0.0.1:8080` để tùy biến Caption, Filter/PhotoBooth, DoH Server URL và tải về `.js`, `.sgmodule`, `.module`, `.conf`, `.mobileconfig`.

---

## 📂 Danh Sách File Hệ Thống

| File | Chức năng |
| :--- | :--- |
| `dth.sgmodule` | File Module chính thức chuẩn Surge / Shadowrocket (v11.1: Gold + chống vượt rào `rc-backup.com` + Ultra AdBlock 37 mạng quảng cáo) |
| `dth.module` | File Module mở rộng định dạng `.module` cho Shadowrocket (v11.1) |
| `dth.conf` | File Profile cấu hình toàn diện độc lập (v11.1, tích hợp `doh-server` AdGuard DoH & rule Ultra AdBlock) |
| `dth_dns.mobileconfig` | Hồ sơ iOS Split-DNS Over HTTPS dùng AdGuard DoH (`https://dns.adguard-dns.com/dns-query`), chặn 41 domain quảng cáo & telemetry, không cài Root CA lạ |
| `dth_del_header.js` | Script xóa ETag / cache headers trên request tới RevenueCat & Locket API để chống lỗi HTTP 304 |
| `dth_rc_request.js` | Script tối ưu request Firebase Remote Config (xóa `region_code`, gán `country_code: "us"`, xóa cache headers) |
| `dth_locket_rc.js` | Script v11.1 mở khóa gói Gold (2006-01-26 đến 2099-12-31) cho cả `api.revenuecat.com` và `rc-backup.com` |
| `dth_unlocked.js` | Script rewrite Firebase Remote Config: video 60s (`H.264 720p`), `353+ Captions`, khung `frame_gold_vip`, `999,999` AI credits, tắt ads & telemetry |
| `dth_profile.js` | Script đồng bộ Profile, huy hiệu Gold, theme & `widget_frame` theo user JWT trên `api.locketcamera.com` |
| `dth_filter.js` | Script xử lý Camera Filter & PhotoBooth (`frame_*`, `cf_*`/`mt_*` qua `wsrv.nl`), map sticker AI & unblur response |
| `app.py` / `static/index.html` | **Locket Custom Studio** — Server/CLI Python stdlib & Web UI Dark Studio tạo Caption, Filter/Frame, sinh JS sạch DOM và xuất cấu hình `.sgmodule`/`.module`/`.conf`/`.mobileconfig` |

---
**Phát triển bởi dth206** • Repository: [https://github.com/dth20006/shadow](https://github.com/dth20006/shadow)
