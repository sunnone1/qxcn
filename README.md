# Quần xã công nghệ

Ứng dụng tính toán **Thủy lực công trình, Kỹ thuật Môi trường & Cơ học Kết cấu** chạy thuần trên trình duyệt (Static ES Modules + KaTeX + SVG), xuất bài giải tự luận từng bước ra **PNG / SVG / PDF**.

## Tính năng chính
- **💧 Thủy lực:** Dòng chảy không đều trong kênh hở & Nước nhảy ($h_k, S_c, h_0, h''$, đường mặt nước $M/S/C$ & chuỗi đường nước), Ống tự chảy Manning (TCVN 7957), Ống đẩy & Chọn bơm ($H–Q$).
- **🌊 Nước thải:** Bể Aerotank, Bể Điều Hòa, Bể Lắng Đợt II (đối chiếu QCVN 40).
- **🚰 Nước cấp:** Bể Lọc Nhanh (kiểm tra rửa lọc), Tạo Bông & Bể Lắng Ngang.
- **💨 Khí thải & CTR:** Cyclone lọc bụi, Tháp hấp thụ đệm, Bãi chôn lấp hợp vệ sinh.
- **🏛 Kết cấu:** Hệ Dầm & Hệ Khung Tĩnh Định (phương pháp mặt cắt, FBD, biểu đồ M/Q/N, quy đổi áp lực thủy tĩnh).

## Chạy cục bộ & Triển khai
- Chạy local: `node server.mjs` (`http://127.0.0.1:3456`)
- Chạy test: `node --test tests/*.test.mjs`
- Deploy Vercel: Không cần build step (`Framework Preset: Other`, Output Directory: `.`).
