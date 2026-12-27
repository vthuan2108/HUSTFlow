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

## 3. Bộ 3 Widget màn hình chính (Home Screen Widgets)

Nhấn giữ vùng trống trên màn hình chính Android → chọn **Tiện ích (Widgets)** → tìm nhóm **HUSTFlow**, bạn sẽ thấy **3 tiện ích riêng biệt** (đều hỗ trợ kéo giãn kích thước):

1. **`HUSTFlow • Nhiệm vụ` (Tasks Widget):**
   - Xem và **tick hoàn thành trực tiếp** các nhiệm vụ hôm nay ngay ngoài màn hình chính (tự đồng bộ lại XP, Daily Log, Firestore và Google Tasks khi mở app).
   - Tự chuyển ngày qua nửa đêm nhờ dữ liệu 7 ngày tới được lưu sẵn.
2. **`HUSTFlow • Lịch biểu` (Calendar Widget):**
   - Hiển thị lịch học (`Uni calendar`), sự kiện Google Calendar và lịch thi học phần hôm nay theo khung giờ kèm thanh màu nhóm lịch và ô lịch ngày kiểu xé tờ.
   - Chạm vào mở thẳng tab **Lịch biểu** trong app.
3. **`HUSTFlow • Đồng hồ Cute` (Cute Digital Clock):**
   - Đồng hồ kỹ thuật số pastel với mặt mèo Bongo Cat tối giản, tự chạy giờ chuẩn từng phút bằng `TextClock` của Android (tốn 0% pin nền), kèm nhãn nhỏ hiển thị tiến độ việc hôm nay (`✨ 2/5 việc` / `🎉 Xong hết!`).

## 4. Đăng nhập Google trên Android

- Bấm nút **Google** trên app sẽ mở **Chrome Custom Tabs** để đăng nhập và cấp quyền Tasks, Calendar, Sheets qua `/api/google` trên Vercel.
- Sau khi xác nhận xong, trình duyệt tự chuyển hướng về app thông qua deep link `com.hustflow.app://oauth`.
- Cần đảm bảo [hustflow.vercel.app](https://hustflow.vercel.app/) đã được cấu hình biến môi trường ở backend theo [GOOGLE_SYNC.md](GOOGLE_SYNC.md).
