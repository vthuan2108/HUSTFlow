# Kiến trúc HUSTFlow

HUSTFlow là ứng dụng quản lý học tập chạy trong trình duyệt. Sinh viên có thể lập kế hoạch tuần, theo dõi thói quen, quản lý lịch học, điểm số, IELTS và lộ trình học. Người dùng có thể bắt đầu ở chế độ khách. Đăng nhập Google mở thêm các luồng đồng bộ.

Tài liệu mô tả mã nguồn nhánh `main` trong thư mục làm việc, gồm các thay đổi cục bộ từ commit `13bfe01`. [Website trên Vercel](https://hustflow.vercel.app/) là địa chỉ sử dụng ứng dụng. Phiên bản đang phục vụ trên Vercel có thể khác bản cục bộ.

## 1. Tổng quan

Vercel phục vụ bản build tĩnh của ứng dụng React 19, TypeScript và Vite 6. Trình duyệt gọi trực tiếp Firebase, các API Google và nhà cung cấp AI. Vercel Function `api/google.ts` xử lý OAuth. Vite cung cấp cùng API khi chạy cục bộ. Xem [hướng dẫn kết nối Google](GOOGLE_SYNC.md).

```mermaid
flowchart TD
    Web["index.html → src/main.tsx"] --> App["App.tsx"]
    App <-->|Props và callback| UI["Bảy tab và các hộp thoại"]
    App <-->|Đọc và ghi| Local["localStorage"]
    UI <-->|Tùy chọn| Local
    App --> Projects["useProjectLibrary"]
    Projects <--> Local
    Projects <--> DB
    App --> Auth["Firebase Auth"]
    App <-->|Theo UID| DB["Firestore · users/{uid}"]
    App --> Sync["useGoogleSync"]
    Sync --> Lib
    App --> OAuth["/api/google · OAuth"]
    OAuth --> Grants["Firestore · googleGrants"]
    App --> Lib["src/lib/google*.ts"]
    UI --> Lib
    Lib <--> Google["Tasks · Calendar · Sheets"]
    UI <-->|AIPanel| AI["Nhà cung cấp AI"]
    App <-->|Thông điệp cửa sổ| Bridge["Content script của extension"]
    Bridge --> Worker["Service worker của extension"]
    Worker --> Rules["Quy tắc chặn trang của Chrome"]
```

**Điểm bắt đầu khi sửa web** là `src/App.tsx`. File này giữ phần lớn trạng thái dùng chung, khôi phục dữ liệu, xử lý đăng nhập và truyền callback xuống từng màn hình. `src/main.tsx` bọc ứng dụng trong `StrictMode` và `ErrorBoundary`.

Thanh bên và thanh điều hướng di động cùng thay đổi `activeTab`. Cả bảy tab được dựng ngay khi mở ứng dụng. CSS ẩn các tab chưa chọn, nên biểu mẫu giữ được trạng thái khi chuyển tab và các `useEffect` vẫn có thể chạy ở tab ẩn.

## 2. Bản đồ chức năng

Các component trong bảng nằm dưới `src/components/`. Kiểu dữ liệu dùng chung nằm trong `src/types.ts`.

| Khu vực | File chính | Trách nhiệm và liên kết |
|---|---|---|
| Điều hướng | `ModernSidebar.tsx`, `src/App.tsx` | Sidebar desktop, menu di động, số việc hôm nay, tài khoản và các công cụ. |
| Kế hoạch tuần | `TodoSection.tsx` | Lưới ngày, việc chưa xếp ngày, dự án, việc mẫu, kéo thả, nhập bảng tính và sao chép tuần. Các thao tác cập nhật `todoItems` đi qua callback của App. |
| Thống kê | `PerformanceStats.tsx` | Tính hiệu suất 12 tuần theo hạn hoặc ngày tạo. Lưới 52 tuần ưu tiên ngày hoàn thành và bổ sung từ `dailyLogs`. |
| Lịch biểu | `ScheduleSection.tsx` | Quản lý nhóm lịch, sự kiện, kéo thả theo bước 15 phút và lấy mốc thi từ lộ trình. |
| Thói quen | `HabitSection.tsx` | Hiển thị lịch điểm danh theo tuần. App cập nhật `Habit.history` theo ngày và tính chuỗi liên tiếp. |
| Điểm số HUST | `GradeSection.tsx` | Chỉnh từng học phần, hiển thị tín chỉ, GPA, CPA và biểu đồ. App điều phối đọc và ghi Google Sheets. |
| IELTS | `IeltsMockTestLog.tsx` | Mục tiêu theo kỹ năng, ma trận Cambridge, lịch sử thi, bài viết, ảnh đề, bản nháp và bộ đếm giờ. |
| Lộ trình học | `CultivationManualsSection.tsx` | Quản lý các chặng, mốc giữa kỳ, tiến độ và tạo việc ôn tập. Tên kiểu dữ liệu cũ là `CultivationManual`. |
| Trợ lý AI | `AIPanel.tsx` | Chuẩn bị ngữ cảnh, gọi mô hình, hiển thị và áp dụng các đề xuất đã chọn. |
| Focus và Studocu | `WebBlockerModal.tsx`, `StudocuModal.tsx` | Cấu hình danh sách chặn, phát hiện extension và hiển thị hướng dẫn. Chrome thực thi quy tắc chặn. |
| Bongo Cat | `BongoCatWidget.tsx`, `BongoCatStudioModal.tsx` | Phản hồi bàn phím, điều khiển âm thanh qua `src/services/bongoAudio.ts`. Tài nguyên nằm trong `public/bongo-cat/`. |

## 3. Trạng thái và nơi lưu dữ liệu

Trong phiên đang mở, giao diện đọc trạng thái React. Khi tải lại, ứng dụng khởi tạo từ `localStorage`. Người đã đăng nhập còn có một bản lưu tổng hợp trong Firestore và các bản ghi riêng tại từng dịch vụ Google.

| Dữ liệu | Nơi quản lý trong trình duyệt | Nơi đồng bộ |
|---|---|---|
| Việc đã xếp lịch và chưa xếp ngày | `App.todoItems` và `tlk_todos` | Firestore và Google Tasks |
| Dự án và việc mẫu | `useProjectLibrary` lưu tại `tlk_project_library:guest` hoặc `tlk_project_library:user:<uid>` | Trường `projectLibrary` trong `users/{uid}` trên Firestore |
| Thói quen, nhật ký, mục tiêu, lộ trình, IELTS | `tlk_habits`, `tlk_daily_logs`, `tlk_challenges`, `tlk_manuals`, `tlk_ielts_*`, `tlk_cam_books_list` | Firestore |
| Nhóm lịch và sự kiện | `tlk_calendar_groups`, `tlk_calendar_events` | Firestore và Google Calendar |
| Bảng điểm | `tlk_grade_subjects`, `tlk_semester_gpa_list`, `tlk_cpa_overall`, `tlk_grade_is_dirty` | Google Sheets theo `tlk_spreadsheet_id`. Bản lưu Firestore hiện không chứa bảng điểm chi tiết. |
| Cấu hình AI | Nhà cung cấp, mô hình và khóa API lưu trong `localStorage`. Lịch sử trò chuyện nằm trong bộ nhớ React. | Nội dung yêu cầu và ngữ cảnh được gửi tới nhà cung cấp khi người dùng gửi tin. |
| Extension | `chrome.storage.local` với khóa `tlk_state` | Trao đổi với web qua content script, tùy phiên bản extension |

Ngoại trừ thư viện dự án theo UID, các khóa `tlk_*` dùng chung trong cùng nguồn web và hồ sơ trình duyệt. Chúng không có tiền tố UID. Khi kiểm tra đăng xuất hoặc đổi tài khoản, cần xét cả dữ liệu còn trên thiết bị và tài liệu Firestore của tài khoản mới.

### Khởi động và đồng bộ Firestore

1. `App` đọc dữ liệu cục bộ. Khi có dữ liệu cũ trong `tlk_tasks`, App chuyển hoặc gộp chúng vào danh sách `TodoItem`. Danh sách `tasks` sau đó được suy ra từ `todoItems`.
2. `initAuth()` trong `src/lib/firebase.ts` theo dõi phiên Firebase. Khi có người dùng, `handleAuthSuccess()` tải `users/{uid}` qua `src/lib/firestoreSync.ts`.
3. Nếu `cloudData.lastUpdated >= tlk_last_updated`, App chọn bản trên Firestore. Nếu bản cục bộ mới hơn hoặc tài khoản chưa có tài liệu, App ghi bản cục bộ lên Firestore.
4. Khi tải xong hồ sơ, App khởi chạy đồng bộ Google. Các thay đổi hồ sơ được lưu lên Firestore sau 3 giây không có chỉnh sửa.

App đọc hồ sơ bằng `getDoc` và ghi các trường do App quản lý bằng `setDoc` với `mergeFields`. Các trường này vẫn dùng chung mốc `lastUpdated`, nên thay đổi từ hai thiết bị có thể ghi đè nhau. Thư viện dự án có luồng đồng bộ riêng.

### Task trong Dự án

- `src/lib/projectLibrary.ts` quản lý dự án và task theo ID. Task gốc không cần ngày. Khi người dùng xếp lịch, ứng dụng tạo một `TodoItem` riêng. Xóa lần đã xếp lịch vẫn giữ task gốc trong dự án.
- `src/lib/useProjectLibrary.ts` đọc dữ liệu cũ từ `tlk_beaver_projects` và `tlk_beaver_master_tasks` một lần, giữ nguyên hai khóa cũ và lưu bản liền trước tại khóa có hậu tố `:previous`. Khi đăng nhập, dữ liệu khách được gộp vào thư viện tài khoản.
- Mỗi thay đổi được lưu cục bộ ngay. Các tab cùng nguồn nhận sự kiện `storage`. Khi đã đăng nhập, hook theo dõi hồ sơ qua `onSnapshot` và dùng `runTransaction` để gộp từng bản ghi theo ID trước khi ghi. Bản ghi có thời điểm chỉnh sửa mới hơn được ưu tiên. Nếu trùng thời điểm, dấu xóa được ưu tiên. Thiếu task trong bản cũ không được hiểu là thao tác xóa.
- Chạy `node --import tsx --test tests/projectLibrary.test.ts` để kiểm tra chuyển đổi dữ liệu cũ, chỉnh sửa đồng thời, đổi tên và xóa.

## 4. Các luồng tích hợp

### Cấp quyền và lịch đồng bộ

`src/lib/firebase.ts` dùng OAuth Authorization Code với PKCE, đối chiếu state một lần và đăng nhập Firebase bằng Google ID token. `api/google.ts` xác thực Google ID token rồi lưu refresh token mã hóa AES-256-GCM theo Google subject vào `googleGrants`. Khi xin access token hoặc thu hồi quyền, server xác thực Firebase ID token, kiểm tra nhà cung cấp Google và lấy subject từ danh tính đã xác thực. Access token chỉ ở RAM của tab. Các yêu cầu đồng thời dùng chung lần gia hạn. Lỗi 401 kích hoạt một lần thử lại.

`src/lib/useGoogleSync.ts` đồng bộ sau khi tải hồ sơ, khi có mạng, khi trở lại tab và mỗi hai phút khi trang hiển thị. Khi đóng hết tab, đồng bộ tạm dừng. `syncQueue.ts` giữ thay đổi theo UID, bản ghi và phiên bản trong localStorage. Chỉ thao tác người dùng mới tạo yêu cầu xóa từ xa. Web Locks điều phối các tab hỗ trợ API này.

### Công việc và Google Tasks

`src/lib/googleTasks.ts` đọc đủ các trang trước khi ghi. Task đã liên kết dùng ID và danh sách gốc. Khi mất phản hồi tạo việc, ứng dụng tìm bản khớp duy nhất theo tên, ngày, ghi chú và danh sách mặc định. Các thay đổi được gửi bằng PATCH cho những trường đã sửa. Dấu xóa do Google trả về được xử lý riêng với trường hợp thiếu bản ghi.

### Sự kiện và Google Calendar

`ClassImport.tsx` tra mã lớp từ `public/timetable.json` hoặc bảng tính người dùng chọn. `src/lib/timetable.ts` chuyển lịch học thành sự kiện thuộc nhóm `Uni calendar`. Khi đồng bộ, các lớp cùng dùng nhóm này trên Google Calendar. Thao tác nhập lớp không tạo `TodoItem`.

`src/lib/googleCalendar.ts` đối chiếu các nhóm lịch, gửi sự kiện cục bộ có ID bắt đầu bằng `local_` và tải sự kiện của các nhóm đang chọn. Lần đồng bộ thủ công lấy khoảng sáu tháng trước và sau ngày đang xem. Lần chạy nền khi mở trang dùng ngày hiện tại và đồng bộ cả khi danh sách nhóm ban đầu trống.

Lịch thi được suy ra từ `manuals`. Sự kiện cả ngày dùng `start.date`, còn lưới theo giờ chỉ hiển thị `start.dateTime`. Khi chọn một nhiệm vụ để tạo sự kiện, biểu mẫu sao chép tiêu đề. Mô hình `CalendarEvent` hiện không lưu liên kết ngược tới ID nhiệm vụ.

### Bảng điểm và Google Sheets

`src/lib/googleSheets.ts` đọc `A2:M100`, lấy GPA học kỳ từ cột L, ưu tiên CPA ở M4 rồi mới dùng L4 và đọc tín chỉ tổng hợp từ J27/K27 trước khi tìm ở các hàng lân cận.

Sau ba giây không sửa điểm, `syncGrades` so sánh vùng dữ liệu với bản đã đọc trước đó. Nếu hai phía cùng thay đổi, người dùng chọn bản cần giữ qua nút đồng bộ. Mỗi lần ghi dùng một lệnh `values:batchUpdate` cho A2:F100 rồi đọc lại. Kiểm tra trước khi ghi không ngăn được chỉnh sửa ở Google xảy ra đúng giữa hai yêu cầu.

### Trợ lý AI

`compileContext()` tập hợp CPA, công việc, dự án, việc mẫu, sự kiện và nhóm lịch. `executeAIPlanning()` gửi ngữ cảnh cùng một phần lịch sử chat đến Groq, Gemini, OpenRouter hoặc endpoint tùy chỉnh. Việc một trường được truyền vào component không đồng nghĩa với việc trường đó được gửi đi.

Các đề xuất được chọn sẵn và chỉ chạy khi người dùng bấm áp dụng. `handleApplyProposals()` gọi callback của App. Sự kiện do AI tạo sử dụng tiền tố `local_event_` để đi qua cùng hàng đợi Calendar.

## 5. Web, PWA và Chrome Extension

| Thành phần | Điểm vào | Phạm vi |
|---|---|---|
| Web chính | `index.html` → `src/main.tsx` → `src/App.tsx` | Vite build ứng dụng và chép tài nguyên từ `public/` vào `dist/`. |
| PWA | `public/manifest.webmanifest` | Khai báo tên, icon, chế độ standalone và hướng màn hình. Web chính hiện không đăng ký service worker để lưu cache ngoại tuyến. |
| Extension 1.1.0 | `public/manifest.json` | Khai báo thay thế tab mới bằng `newtab.html`, có content script và background worker riêng. |
| Extension 2.0.0 | `HUSTFlow-Extension/manifest.json` | Gói riêng cho Focus và tích hợp Studocu. Manifest này không khai báo thay thế tab mới. |

Web gửi trạng thái và yêu cầu chặn trang bằng các thông điệp `TLK_*`. Content script chuyển tiếp tới bộ nhớ hoặc service worker của extension. `START_BLOCKING` và `STOP_BLOCKING` thay đổi quy tắc `declarativeNetRequest`. Trạng thái bật trên giao diện web được lưu cục bộ và không xác nhận Chrome đã áp dụng quy tắc.

Điểm vào New Tab là `newtab.html` → `src/newtab.tsx` → `NewTabApp.tsx`. Cấu hình Vite hiện không khai báo đầu vào thứ hai và bản `dist/` đã kiểm tra thiếu `newtab.html`. Khi đóng gói extension, cần xác định đúng manifest và kiểm tra đủ các file mà manifest tham chiếu.

## 6. Khi bảo trì

**Giao diện.** Tailwind CSS 4 xử lý các lớp trong JSX. `src/index.css` định nghĩa phông chữ, biến màu và quy tắc theme. Theme mặc định `cozy` có bộ chọn `[class*="text-white"]` dùng `!important`, làm chữ trên một số nút xanh chuyển sang nâu. Kiểm tra màu thực tế sau khi áp dụng CSS toàn cục.

**Tương thích dữ liệu.** Web chính tập trung vào quản lý học tập. Một số trường cũ như `cultState`, `tuViReward` và `linhThachReward` vẫn được đọc, cập nhật và lưu. Nhãn EXP còn xuất hiện khi tạo hoặc sửa lộ trình và trong thông báo hết giờ IELTS. `TaskSection.tsx` thuộc New Tab. Hai điểm vào hiện đều không import `DailySchedule.tsx`, `StreakGrid.tsx` và `StudocuDecoderService.ts`.

### Ba trường hợp cần kiểm tra trước khi thay đổi đồng bộ

Các kết quả sau đến từ thử nghiệm hàm riêng lẻ bằng dữ liệu giả tại commit nêu trên. Chưa kiểm thử với tài khoản thật.

| Tình huống | Hành vi quan sát được | Vị trí cần xem |
|---|---|---|
| Tải lại với một thói quen đã lưu | App gọi `calculateHabitStreak` trước khi khởi tạo hàm này. Khối `catch` bỏ qua lỗi, sau đó `useEffect` có thể ghi mảng rỗng đè lên dữ liệu cũ. | `src/App.tsx` dòng 337–345, 585 và 1261 |
| Một trang Google Tasks tải thất bại | Hủy lần đồng bộ và giữ dữ liệu trên máy. | `tests/googleSync.test.ts` |
| Thêm việc ở cột Chưa xếp ngày | Giao diện truyền ngày trống nhưng App tự gán hôm nay. Kéo một việc có sẵn vào cột này đi qua luồng khác. | `TodoSection.tsx` dòng 640 và 939, `src/App.tsx` dòng 1342 |

### Chạy và kiểm tra

| Lệnh tại thư mục gốc | Tác dụng |
|---|---|
| `npm ci` | Cài phụ thuộc theo `package-lock.json`. |
| `npm run dev` | Mở máy chủ Vite ở cổng 3000. |
| `npm run lint` | Chạy `tsc --noEmit`. Ở commit này vẫn còn lỗi TypeScript. |
| `npm run build` | Tạo bản web trong `dist/`. Lệnh này chạy riêng với kiểm tra kiểu. |
| `npm run preview` | Xem thử bản build trên máy. |

`src/lib/firebase.ts` đọc các biến `VITE_FIREBASE_*` và có giá trị dự phòng trong mã. Trước khi thử đồng bộ, kiểm tra dự án Firebase đang được chọn. `vercel.json` chạy `npm run build`, phục vụ `dist/` và chuyển các đường dẫn không khớp file về `index.html`.
