# 👑 Locket Gold All-In-One (dth206) — v11.2 (Shadowrocket All-in-One)

Giải pháp **Shadowrocket All-in-One** toàn diện cho iOS — chỉ cần nạp **1 link duy nhất** vào Shadowrocket (`dth.sgmodule` khuyên dùng, hoặc `dth.module`, `dth.conf`), **không cần cài thêm `.mobileconfig`**, để sử dụng trọn bộ: **Locket Gold VIP**, **YouTube AdBlock**, **Spotify AdBlock**, **Ultra AdBlock 37 mạng quảng cáo** và **AdGuard DoH** tích hợp sẵn, kèm trình quản trị **Locket Custom Studio** mang thương hiệu riêng **dth206**.

---

## 🌟 Tính Năng Nổi Bật (v11.2 — Shadowrocket All-in-One)

1. **Locket Gold VIP (Tới `2099-12-31`) & Chống Vượt Rào `rc-backup.com`**:
   - Mở khóa trọn bộ gói Gold (`locket_2400_1y`, `locket_1600_1y`, `locket_299_1m`, `locket_199_1m`, `com.locket02.premium.yearly`, ...) với hiệu lực từ `2006-01-26` đến `2099-12-31` (`dth_locket_rc.js`).
   - Đáp ứng đầy đủ entitlements (`Gold`, `pro`, `vip`, `photobooth`, `video_60s`, `ai_features`, `custom_widget_frames`, ...).
   - **Chống vượt rào `rc-backup.com`**: Mở rộng MITM (`rc-backup.com`, `*.rc-backup.com`), `[Header Rewrite]` xóa ETag/cache, chặn QUIC/UDP 443 và xử lý response trực tiếp song song với `api.revenuecat.com`.
   - **353+ Captions & Overlay Tiếng Việt**: Caption VIP đầu bảng (`locketgold ib ig dth206._`) cùng kho chủ đề phong phú (Tình Yêu & Cơm Chó, Gen Z, Meme, Deadline, Daily, Holiday, Cung Hoàng Đạo, Chứng Nhận Locket...).
   - **Video 60.0 Giây (`H.264 720p`)**: Mở khóa quay camera và tải video từ thư viện lên đến 60 giây đầy đủ âm thanh (`720x720`, `700 kbps`, `24 fps`).
   - **PhotoBooth, Filters & Profile Sync**: Hỗ trợ khung Widget Gold VIP (`frame_gold_vip` / `widget_frame_gemini.png`), khung PhotoBooth, **35+ bộ lọc PhotoBooth & Color LUTs** (`dth_filter.js` qua `wsrv.nl`), đồng bộ Profile theo JWT (`dth_profile.js`), chế độ Self-Only (`send_to_self_only_mode`), `999,999` AI credits, khôi phục Streak, không giới hạn bạn bè (`999,999`) và tự động unblur feed.
2. **YouTube AdBlock Trực Tiếp Trên Shadowrocket (`dth_youtube.js`)**:
   - Engine **Protobuf + JSON stripper** xử lý trực tiếp phản hồi `/youtubei/v1/` (`player`, `next`, `browse`, `search`, `get_watch`, `reel/reel_watch_sequence`), loại bỏ các slot/renderer quảng cáo và bật hỗ trợ phát nền (`playableInBackground`) + miniplayer.
   - Kết hợp `[URL Rewrite]` chặn thẳng `/youtubei/v1/player/ad_break` (`reject-200`) và chặn host quảng cáo (`ads.youtube.com`, `ad.youtube.com`).
   - **Giữ nguyên `googlevideo.com` đi trực tiếp (Direct)** — không MITM luồng media video để phát mượt mà và tiết kiệm pin tối đa.
3. **Spotify AdBlock Trực Tiếp Trên Shadowrocket (`dth_spotify.js`)**:
   - Chặn trực tiếp các endpoint `/ads/`, `/ad-logic/`, `/gabo-receiver-service/` và lọc bỏ quảng cáo JSON trên `sponsored`, `homeview`, `dac-view` qua các regional `spclient` (`spclient.wg.spotify.com`, `gae2-spclient.spotify.com`, `gew4-spclient.spotify.com`, `guc3-spclient.spotify.com`, `gue1-spclient.spotify.com`).
   - Chặn 4 domain quảng cáo Spotify (`ads-fa.spotify.com`, `adeventtracker.spotify.com`, `ads-akp.spotify.com`, `pixel.spotify.com`).
   - **Giữ kết nối trực tiếp** cho Login, Spotify Connect và Audio CDN (`accounts.spotify.com`, `login5.spotify.com`, `dealer.spotify.com`, `scdn.co`, `akamaized.net`) để đăng nhập và stream nhạc ổn định.
4. **Ultra AdBlock 37 Mạng Quảng Cáo & AdGuard DoH Tích Hợp Sẵn**:
   - Chặn triệt để **37 mạng quảng cáo** phổ biến ngay trong `[Rule]` của Shadowrocket: Google/YouTube Ads (`googlesyndication.com`, `doubleclick.net`, `googleadservices.com`, `adservice.google.com`, `admob.com`, `imasdk.googleapis.com`, `ads.youtube.com`, ...), Meta Ads (`ads.facebook.com`, `pixel.facebook.com`), Unity Ads, AppLovin, IronSource, Vungle, Pangle, Tapjoy, Chartboost, InMobi, Smaato, Mintegral, AdColony, Amazon AdSystem...
   - Tắt quảng cáo nội bộ Locket (`history_ads_mode: off`), chặn `appattest.apple.com`, tắt Telemetry / Sentry / Firebase Logging (`sentry.io`, `ingest.sentry.io`, `firebaselogging*.googleapis.com`) và giữ an toàn tuyệt đối cho các domain cốt lõi của Locket, Spotify và YouTube media.
   - Tích hợp sẵn **AdGuard DoH (`https://dns.adguard-dns.com/dns-query`)** thẳng trong phần `[General]` (`doh-server`) và `[Rule]` của Shadowrocket — **không cần cài thêm `.mobileconfig`**, không cài Root CA bên thứ 3 lạ.
5. **Locket Custom Studio (`app.py` + `static/index.html`)**:
   - Web Studio cục bộ chạy thuần Python 3 Standard Library để tạo Custom Caption Gradient, thiết kế Camera Filter / Khung PhotoBooth, bật/tắt tùy chọn **Chặn 37 mạng quảng cáo**, **YouTube AdBlock**, **Spotify AdBlock**, cấu hình `doh_url`, sinh script JS sạch DOM và xuất `.sgmodule`, `.module`, `.conf`.

---

## 🔗 Liên Kết Cài Đặt Cho iOS (Chỉ Cần 1 Link Duy Nhất)

Chỉ cần chọn và nạp **1 liên kết duy nhất** vào Shadowrocket (hoặc Loon / Surge) — **không cần cài thêm hồ sơ `.mobileconfig`**:

### 1. Link Module Shadowrocket / Surge (`.sgmodule`) — Khuyên Dùng
```text
https://raw.githubusercontent.com/dth20006/shadow/main/dth.sgmodule
```

### 2. Link Module Loon / Shadowrocket (`.module`)
```text
https://raw.githubusercontent.com/dth20006/shadow/main/dth.module
```

### 3. Link Cấu Hình Trực Tiếp (`.conf`)
```text
https://raw.githubusercontent.com/dth20006/shadow/main/dth.conf
```

---

## 📱 Hướng Dẫn Cài Đặt Chi Tiết Trên iPhone

1. **Nạp 1 Link Duy Nhất vào Shadowrocket**:
   - Mở app **Shadowrocket** -> chọn tab **Cấu hình (Config)**.
   - Chọn mục **Mô-đun (Modules)** -> chọn **Thêm mô-đun (Add Module)**.
   - Dán liên kết `https://raw.githubusercontent.com/dth20006/shadow/main/dth.sgmodule` vào rồi nhấn **Tải về / Xong**.
   - *(Hoặc dùng link `dth.module` / `dth.conf` nếu bạn dùng Loon hoặc muốn nạp trực tiếp file `.conf` — chỉ cần 1 link, không cần cài thêm `.mobileconfig`).*
2. **Cài Đặt Chứng Chỉ HTTPS Decryption (CA nội bộ của Shadowrocket)**:
   - Vào **Cài đặt (Settings)** trong Shadowrocket -> **Chứng chỉ (Certificate)** -> Tạo chứng chỉ CA mới (nếu chưa có).
   - Chọn **Cài đặt chứng chỉ vào hệ thống**.
   - Mở **Cài đặt (iOS Settings)** -> **Đã tải về hồ sơ** -> bấm **Cài đặt**.
   - Vào **Cài đặt chung (General)** -> **Giới thiệu (About)** -> kéo xuống dưới cùng chọn **Cài đặt tin cậy chứng nhận (Certificate Trust Settings)** -> **BẬT tin cậy đầy đủ** cho chứng chỉ Shadowrocket.
3. **Bật VPN & Sử Dụng Trọn Bộ**:
   - Quay lại Shadowrocket và bật công tắc kết nối VPN.
   - **Locket**: Vuốt tắt hẳn (**Force Close**) app Locket rồi mở lại để nhận Locket Gold (tới `2099-12-31`), quay/tải video 60s (`H.264 720p`), `353+ Captions`, khung `frame_gold_vip` / PhotoBooth và `999,999` AI credits.
   - **YouTube & Spotify**: Chặn quảng cáo trực tiếp khi VPN Shadowrocket đang bật, giữ nguyên tốc độ phát video/nhạc gốc.

---

## 🛠️ Chạy Locket Custom Studio Trên Máy Tính

Yêu cầu Python 3.10+ (không cần cài thêm thư viện ngoài):

```bash
python app.py
```

Sau đó mở trình duyệt tại `http://127.0.0.1:8080` để tùy biến Caption, Filter/PhotoBooth, DoH Server URL, bật/tắt 3 mô-đun AdBlock (`Chặn 37 mạng quảng cáo`, `YouTube AdBlock`, `Spotify AdBlock`) và tải về `.js`, `.sgmodule`, `.module`, `.conf`.

---

## 📂 Danh Sách File Hệ Thống

| File | Chức năng |
| :--- | :--- |
| `dth.sgmodule` | File Module chính thức chuẩn Surge / Shadowrocket (**v11.2 All-in-One**: Locket Gold + `rc-backup.com` + YouTube & Spotify AdBlock + Ultra AdBlock 37 mạng + `doh-server` AdGuard DoH) |
| `dth.module` | File Module mở rộng định dạng `.module` cho Loon / Shadowrocket (v11.2) |
| `dth.conf` | File Profile cấu hình toàn diện độc lập (v11.2, tích hợp `doh-server` AdGuard DoH, YouTube/Spotify AdBlock & rule Ultra AdBlock) |
| `dth_del_header.js` | Script xóa ETag / cache headers trên request tới RevenueCat & Locket API để chống lỗi HTTP 304 |
| `dth_rc_request.js` | Script tối ưu request Firebase Remote Config (xóa `region_code`, gán `country_code: "us"`, xóa cache headers) |
| `dth_locket_rc.js` | Script mở khóa gói Gold (`2006-01-26` đến `2099-12-31`) cho cả `api.revenuecat.com` và `rc-backup.com` |
| `dth_unlocked.js` | Script rewrite Firebase Remote Config: video 60s (`H.264 720p`), `353+ Captions`, khung `frame_gold_vip`, `999,999` AI credits, tắt ads & telemetry |
| `dth_profile.js` | Script đồng bộ Profile, huy hiệu Gold, theme & `widget_frame` theo user JWT trên `api.locketcamera.com` |
| `dth_filter.js` | Script xử lý Camera Filter & PhotoBooth (`frame_*`, `cf_*`/`mt_*` qua `wsrv.nl`), map sticker AI & unblur response |
| `dth_youtube.js` | Script **YouTube AdBlock** (v11.2): Protobuf + JSON stripper trên `/youtubei/v1/`, bật phát nền/miniplayer, kết hợp chặn `player/ad_break` và giữ `googlevideo.com` direct |
| `dth_spotify.js` | Script **Spotify AdBlock** (v11.2): chặn `/ads/`, `/ad-logic/`, `/gabo-receiver-service/` và lọc JSON quảng cáo trên regional `spclient`, giữ kết nối trực tiếp cho Login / Connect / Audio CDN |
| `app.py` / `static/index.html` | **Locket Custom Studio** — Server/CLI Python stdlib & Web UI Dark Studio tạo Caption, Filter/Frame, bật/tắt AdBlock, sinh JS sạch DOM và xuất `.sgmodule`/`.module`/`.conf` |

---
**Phát triển bởi dth206** • Repository: [https://github.com/dth20006/shadow](https://github.com/dth20006/shadow)
