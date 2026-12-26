# Bật đồng bộ Google cho HUSTFlow

Ứng dụng đồng bộ khi mở web. Khi mở lại, HUSTFlow dùng phiên Firebase để lấy access token mới nếu quyền Google còn hiệu lực. Sau khi chuyển đổi, người đã đăng nhập theo cách cũ cần cấp quyền một lần.

## 1. Cấu hình Google Cloud và Firebase

1. Chọn cùng dự án với Firebase của HUSTFlow trong [Google Cloud Console](https://console.cloud.google.com/apis/credentials). Bật Tasks API, Calendar API và Sheets API. Kiểm tra phương thức đăng nhập Google trong Firebase Authentication.
2. Chọn OAuth client loại Web application, ưu tiên client dùng cho Google Sign-In của Firebase. Giữ các redirect URI đang dùng, thêm hai URI bên dưới với dấu gạch chéo cuối. Trang gốc nhận mã rồi xóa tham số URL. Thêm origin tương ứng vào JavaScript origins và tên miền vào Firebase Authorized domains.
   - `http://localhost:5178/`
   - `https://hustflow.vercel.app/`
3. Cấp các scope `openid`, `profile`, `email`, `https://www.googleapis.com/auth/tasks`, `https://www.googleapis.com/auth/calendar`, `https://www.googleapis.com/auth/spreadsheets`. Với External ở trạng thái Testing, thêm tài khoản thử nghiệm. Với các scope này, [refresh token trong Testing hết hạn sau 7 ngày](https://developers.google.com/identity/protocols/oauth2#expiration). Để sử dụng lâu dài, cấu hình Production và hoàn tất xác minh nếu Google yêu cầu.
4. Dùng tài khoản dịch vụ riêng cho backend với quyền đọc người dùng Firebase Auth và đọc ghi Firestore cần thiết. Xem [hướng dẫn Firebase Admin](https://firebase.google.com/docs/admin/setup).
5. Chặn mọi truy cập client vào `googleGrants`. Ghép đoạn sau bên trong `match /databases/{database}/documents` của bộ quy tắc hiện có. Kiểm tra không có quy tắc rộng hơn cấp quyền trên cùng đường dẫn vì Firestore cho phép nếu bất kỳ quy tắc khớp nào cho phép. Kiểm tra cả đọc và ghi bằng Rules Playground với người dùng đã đăng nhập. Backend sử dụng Admin SDK.

```text
match /googleGrants/{subject} {
  allow read, write: if false;
}
```

## 2. Biến môi trường

Dùng `.env.example` làm mẫu cho `.env.local`. Trên Vercel, đặt riêng trong phần Environment Variables. Không thêm tiền tố `VITE_` vào các biến sau. Giữ bí mật ngoài Git và ngoài nội dung chat.

| Tên | Giá trị |
|---|---|
| `GOOGLE_APP_ORIGIN` | `http://localhost:5178` hoặc `https://hustflow.vercel.app`, không có dấu gạch chéo cuối |
| `GOOGLE_CLIENT_ID` | ID của OAuth Web client ở bước 1 |
| `GOOGLE_CLIENT_SECRET` | Secret cùng client |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | JSON tài khoản dịch vụ trên một dòng, bọc trong dấu nháy đơn nếu lưu ở .env.local. Trên Vercel dùng JSON nguyên bản. |
| `GOOGLE_TOKEN_KEY` | Khóa ngẫu nhiên 32 byte dạng base64. Dùng cùng khóa và OAuth client khi các môi trường dùng chung kho grant. Đổi khóa cần cấp quyền lại. |

Có thể tạo khóa trên máy bằng lệnh sau rồi đưa trực tiếp vào kho bí mật.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Ưu tiên dự án thử nghiệm riêng khi kiểm tra ghi dữ liệu. Khởi động lại Vite sau khi đổi biến. Vercel cần một lần triển khai mới để nhận cấu hình mới.

## 3. Kiểm tra

- Chạy `npm run dev -- --port 5178 --strictPort` ở thư mục dự án.
- Mở [API cấu hình trên máy](http://localhost:5178/api/google). `enabled: true` xác nhận đủ tên biến. Đăng nhập thử mới xác minh được giá trị. Nếu thiếu biến, web hỗ trợ phiên Google ngắn hạn trên tab đang mở.
- Chọn Google hoặc Kết nối lại Google, cấp đủ ba quyền. Thêm một việc, một lớp và một học phần vào bảng điểm thử. Lớp phải nằm ở Uni calendar. Task gốc trong Dự án không có ngày vẫn độc lập.
- Thử sửa khi mất mạng, kết nối lại, chờ qua mốc 60 phút rồi mở lại tab. Kiểm tra các thay đổi từ Google sau khi quay lại hoặc trong vòng 2 phút khi tab đang hiển thị. Tránh chia sẻ phản hồi HTTP chứa token.
- Đăng xuất qua thanh bên để kết thúc phiên Firebase. Nút ngắt kết nối trong Kế hoạch hoặc Lịch biểu thu hồi quyền Google và đăng xuất. Quyền bị thu hồi sẽ cần kết nối lại.
- Chạy `node --import tsx --test tests/googleSync.test.ts tests/projectLibrary.test.ts` để chạy bộ kiểm thử giả lập.
