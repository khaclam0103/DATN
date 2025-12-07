# 🎓 HỆ THỐNG ĐIỂM DANH SINH VIÊN BẰNG NHẬN DIỆN KHUÔN MẶT

[![Python]](https://www.python.org/)
[![Flask]](https://flask.palletsprojects.com/)

Hệ thống điểm danh tự động sử dụng công nghệ nhận diện khuôn mặt (Face Recognition) dựa trên Deep Learning, giúp quản lý sinh viên và điểm danh nhanh chóng, chính xác.

## 🌟 Điểm nổi bật

- Nhận diện khuôn mặt thời gian thực với độ chính xác cao
- Giao diện quản trị trực quan, dễ sử dụng
- Tích hợp cơ sở dữ liệu MySQL mạnh mẽ
- Bảo mật cao với xác thực JWT

### Cài đặt nhanh

```bash
# 1. Tạo và kích hoạt môi trường ảo
python -m venv venv
venv\Scripts\activate  # Windows

# 2. Cài đặt thư viện
pip install -r requirements.txt

# 3. Cấu hình database
# Sửa file db_config.py với thông tin phù hợp

# 4. Khởi động ứng dụng
python api.py

# Đăng nhập với
   - Username: `admin`
   - Password: `123456`

# Điểm danh công khai:
- Truy cập: `http://localhost:5001/attendance-public.html`
```

#### ✨ Tính năng

# 🎯 Quản lý sinh viên
- ✅ Thêm, sửa, xóa thông tin sinh viên
- ✅ Chụp ảnh khuôn mặt từ camera
- ✅ **Chọn ảnh từ máy tính** (hỗ trợ nhiều ảnh cùng lúc)
- ✅ Quản lý ảnh sinh viên (xem, thêm, xóa)
- ✅ Phân loại trạng thái ảnh (đã training/chưa training)
- ✅ Gán sinh viên vào lớp học

# 📚 Quản lý lớp học
- ✅ Tạo, sửa, xóa lớp học
- ✅ Xem danh sách sinh viên theo lớp
- ✅ Thống kê số lượng sinh viên

# 🧠 Training & Nhận diện
- ✅ Training model tự động với tiến trình real-time
- ✅ Nhận diện khuôn mặt qua camera
- ✅ Điểm danh tự động
- ✅ Chống điểm danh trùng (cooldown 2 phút)

# 📊 Thống kê & Báo cáo
- ✅ Dashboard tổng quan
- ✅ Lịch sử điểm danh
- ✅ Thống kê theo ngày/tháng
- ✅ Xuất báo cáo

# 🔐 Bảo mật
- ✅ Đăng nhập admin
- ✅ Quản lý session
- ✅ Đổi mật khẩu
- ✅ Bảo vệ API endpoints