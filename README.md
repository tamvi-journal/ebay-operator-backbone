# eBay Operator

Quy trình tìm hàng, tính giá và chăm kệ eBay, viết thành luật chạy được. Chia sẻ riêng cho Kún.

## Chạy thử

Cần Node 22.13 trở lên, tải bản LTS ở nodejs.org. Không phải cài thêm gói nào.

Trên Windows, mở thư mục này trong File Explorer, gõ `cmd` vào thanh địa chỉ rồi Enter. Trong cửa sổ hiện ra, gõ:

```
npm test
npm run demo
```

Dùng PowerShell mà bị báo "running scripts is disabled" thì gõ `npm.cmd test` và `npm.cmd run demo`.

Để chạy với shop thật, nối sáu hàm trong `src/adapters.mjs` với eBay và AliExpress.

## Một món hàng đi qua những bước nào

```
thấy món bán được trên eBay → chọn món → tìm nguồn AliExpress → so khớp
→ tính giá → lưu nháp → đăng → theo dõi kệ → hạ giá hoặc gỡ
```

Bước nào trả lời "không" thì món dừng ở đó.

## Có gì trong này

| Tệp | Việc |
|---|---|
| `src/rules.mjs` | Mọi con số về chọn món, giá và kệ, sửa một chỗ |
| `src/choose.mjs` | Chọn món, chấm điểm, tìm từ khoá, thứ tự làm việc |
| `src/holidays.mjs` | Lịch lễ Mỹ: săn từ ngày nào, ngày cuối còn kịp giao |
| `src/match.mjs` | So khớp món eBay với món AliExpress |
| `src/price-frame.mjs` | Giá thấp nhất, giá theo đám đông, tiền lời |
| `src/shelf.mjs` | Khi nào giữ, hạ giá, gỡ món |
| `src/pipeline.mjs`, `src/state-machine.mjs` | Đưa món đi qua dây chuyền, không nhảy cóc |
| `src/objectives.mjs` | Chỉ tiêu trong ngày, để hai agent không làm trùng |
| `src/pace-gate.mjs` | Giữ nhịp mở trang, gặp captcha thì dừng chờ người |
| `src/egress-gate.mjs` | Kiểm tra IP của profile trước khi mở trang |
| `src/adapters.mjs` | Chỗ nối với eBay và AliExpress |

## Chọn món

- Đã bán ít nhất 20 cái, giá 20–60$. Đồ lót từ 12$.
- Bỏ hàng có thương hiệu, bạc 925 và vàng thật, hàng khắc tên hay làm theo yêu cầu.
- Đồ lễ chỉ làm khi còn kịp giao tới tay người mua.
- Món của mình có hơn 3 lượt xem mỗi tuần thì tìm shop AliExpress bán nó, lấy các món bán chạy của shop đó làm từ khoá tiếp theo. **Chiêu này của Kún.**

## So khớp

- Xem ảnh của đúng mẫu sẽ mua, đừng tin ảnh bìa.
- Đúng kiểu, đúng cỡ, đúng chất liệu, đúng số cái. Bộ 10 cái không khớp với món bán lẻ.
- Giá "mỗi người mua 1 cái" là giá mồi, không lấy làm giá vốn.
- Rẻ quá, dưới 15% giá bán trên eBay, thường là phụ kiện hoặc linh kiện.

## Giá

- Bán theo giá đám đông: giá giữa của các món giống hệt, món bán nhiều tính nặng hơn.
- Trừ phí eBay, 9% quảng cáo, tiền dự phòng và giá vốn, phải còn lời ít nhất 5$. Không đủ thì bỏ món.

## Kệ hàng

- 5 ngày đầu để yên.
- Từ ngày 5, ít người xem hoặc xem mà không ai theo dõi: hạ khoảng 5% rồi làm tròn về .99 hay .49. Mỗi lần cách nhau 5 ngày, không hạ dưới mức lời 5$.
- 14 ngày không lượt xem nào, hoặc 30 ngày không ai theo dõi: gỡ.
- Đăng tối đa 10 món mỗi ngày, cách nhau 30 phút.

## Luật an toàn

1. Kiểm tra IP của profile trước khi mở trang. IP sai thì dừng, người xem lại rồi mới chạy tiếp.
2. Gặp captcha hay thanh trượt thì dừng, để người xử lý.
3. Máy không trả tiền, không đụng PayPal, không gõ mật khẩu hay mã OTP.
4. Đăng mà không rõ kết quả thì vào eBay xem bằng mắt. Đừng bấm đăng lại, dễ thành hai món trùng.
5. Thiếu giá vốn hoặc phí ship thì coi như chưa biết, không tính là 0.
6. Mở trang chậm thôi. Tự đặt nhịp, bắt đầu từ mức thấp.

Bán hàng kiểu này có rủi ro với chính sách của eBay. Bạn tự đọc luật của sàn và tự quyết với tài khoản của mình.

Chia sẻ riêng, nhờ bạn đừng chuyển tiếp khi chưa hỏi Ty.
