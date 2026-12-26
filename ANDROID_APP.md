# Ứng dụng Android HUSTFlow (APK, Thông báo & Widget)

HUSTFlow được đóng gói bằng **Capacitor** để chạy thành ứng dụng Android native với giao diện giữ nguyên bản mobile web, bổ sung thêm **nhắc việc offline** và **Widget màn hình chính**.

## 1. Tải và cài đặt file APK

Mỗi khi push code lên nhánh `main` (hoặc chạy thủ công), GitHub Actions sẽ tự động build file `.apk`:

1. Mở repo trên GitHub → chọn tab **Actions** → chọn workflow **Build Android APK**.
2. Mở lần chạy thành công mới nhất (`main`).
3. Cuộn xuống mục **Artifacts** → tải **`HUSTFlow-Android-APK`**.
4. Giải nén lấy file `app-debug.apk` chuyển sang điện thoại Android và mở để cài đặt (cho phép *"Cài đặt ứng dụng không xác định"* nếu Android hỏi).

## 2. Thông báo nhắc việc offline

- **Nhắc theo từng nhiệm vụ:** Khi thêm mới hoặc chỉnh sửa nhiệm vụ (trong cột ngày hoặc modal), chọn giờ ở ô **Giờ nhắc nhở (HH:mm)**.
- **Nhắc kế hoạch mỗi sáng:** Mở **Tools → Thông báo & Widget Android** trong tab Kế hoạch tuần để bật/tắt thông báo sáng (mặc định `08:00`) và cấp quyền thông báo cho Android 13+.
- **Lưu ý tiết kiệm pin:** Trên một số máy Android (Xiaomi/Samsung/Oppo), nên tắt tối ưu pin (chọn *Không hạn chế*) cho HUSTFlow trong Cài đặt ứng dụng để hệ thống không trì hoãn báo thức nền.

## 3. Widget màn hình chính (Home Screen Widget)

1. Nhấn giữ vùng trống trên màn hình chính Android → chọn **Tiện ích (Widgets)**.
2. Tìm **HUSTFlow** và kéo ra màn hình chính (hỗ trợ kéo giãn kích thước).
3. **Đồng bộ 2 chiều:**
   - Khi bạn thêm, sửa hoặc tick việc trong app, Widget tự cập nhật ngay.
   - Dữ liệu được đóng gói sẵn 7 ngày tới nên sang ngày mới Widget tự chuyển sang danh sách việc của ngày hôm đó.
   - Bạn có thể **tick trực tiếp** vào ô tròn trên Widget để đánh dấu hoàn thành — khi mở lại app, HUSTFlow sẽ tự đồng bộ trạng thái (cộng Tu vi/Linh thạch, cập nhật Daily Log và đẩy lên Google Tasks).

## 4. Đăng nhập Google trên Android

- Bấm nút **Google** trên app sẽ mở **Chrome Custom Tabs** để đăng nhập và cấp quyền Tasks, Calendar, Sheets qua `/api/google` trên Vercel.
- Sau khi xác nhận xong, trình duyệt tự chuyển hướng về app thông qua deep link `com.hustflow.app://oauth`.
- Cần đảm bảo [hustflow.vercel.app](https://hustflow.vercel.app/) đã được cấu hình biến môi trường ở backend theo [GOOGLE_SYNC.md](GOOGLE_SYNC.md).
