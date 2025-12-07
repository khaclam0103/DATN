// Auto Attendance System
let autoRecognitionStream = null;
let autoRecognitionInterval = null;
let isAutoRecognizing = false;
let attendedStudents = new Map(); // Lưu sinh viên đã điểm danh {student_code: timestamp}
let allStudents = []; // Danh sách tất cả sinh viên
let autoRecognitionAnimationFrame = null; // Animation frame cho realtime recognition
let autoLastRecognitionTime = 0; // Thời gian nhận diện lần cuối
const AUTO_RECOGNITION_THROTTLE = 2000; // Giới hạn nhận diện mỗi 2000ms (2 giây)
let autoUpdateAttendanceTimeout = null; // Timeout cho debounce update

// Khởi động camera tự động khi vào trang
async function initAutoAttendance() {
    console.log('🎬 Khởi động hệ thống điểm danh tự động...');
    await loadAllStudents();
    await startAutoCamera();
}

// Dừng hệ thống điểm danh khi rời trang
function stopAutoAttendance() {
    console.log('🛑 Dừng hệ thống điểm danh tự động...');
    stopAutoCamera();
}

// Load danh sách tất cả sinh viên
async function loadAllStudents() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/students?limit=1000`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                allStudents = result.data.students || [];
                updateAttendanceLists();
            }
        }
    } catch (error) {
        console.error('Error loading students:', error);
    }
}

// Bắt đầu camera tự động
async function startAutoCamera() {
    try {
        const video = document.getElementById('recognitionVideo');
        const canvas = document.getElementById('recognitionCanvas');

        if (!video || !canvas) {
            console.error('Không tìm thấy video hoặc canvas element');
            return;
        }

        // Dừng camera cũ nếu đang chạy
        if (autoRecognitionStream) {
            autoRecognitionStream.getTracks().forEach(track => track.stop());
            autoRecognitionStream = null;
        }

        console.log('🎬 Đang yêu cầu quyền truy cập camera...');

        // Request camera access với cấu hình tối ưu
        autoRecognitionStream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 1280, max: 1920 },
                height: { ideal: 720, max: 1080 },
                facingMode: 'user',
                frameRate: { ideal: 30, max: 60 }
            }
        });

        console.log('✅ Đã có quyền truy cập camera');

        // Reset video element
        video.srcObject = null;
        video.load();

        // Gán stream
        video.srcObject = autoRecognitionStream;
        video.style.display = 'block';

        // Đợi metadata load
        await new Promise((resolve, reject) => {
            video.onloadedmetadata = () => {
                console.log('📹 Video metadata loaded');
                resolve();
            };
            video.onerror = (err) => {
                console.error('❌ Video error:', err);
                reject(err);
            };
            // Timeout sau 5 giây
            setTimeout(() => reject(new Error('Timeout waiting for video metadata')), 5000);
        });

        // Play video
        await video.play();
        console.log('▶️ Video đang phát');

        // Set canvas size
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        console.log(`📹 Camera: ${video.videoWidth}x${video.videoHeight}`);

        // Bật flag nhận diện
        isAutoRecognizing = true;

        // Đợi 1 giây để video ổn định
        await new Promise(resolve => setTimeout(resolve, 1000));

        // Bắt đầu nhận diện realtime với requestAnimationFrame
        startRealtimeRecognition();

        showStatus('Camera điểm danh đã được bật', 'success');
        console.log('✅ Hệ thống nhận diện đã sẵn sàng');

    } catch (error) {
        console.error('❌ Camera error:', error);
        showStatus('Không thể truy cập camera. Vui lòng kiểm tra quyền truy cập.', 'error');
        isAutoRecognizing = false;

        // Dừng stream nếu có lỗi
        if (autoRecognitionStream) {
            autoRecognitionStream.getTracks().forEach(track => track.stop());
            autoRecognitionStream = null;
        }
    }
}

// Nhận diện realtime với requestAnimationFrame (mượt hơn setInterval)
function startRealtimeRecognition() {
    const recognitionLoop = async () => {
        if (!isAutoRecognizing) {
            console.log('⏸️ Dừng vòng lặp nhận diện');
            return;
        }

        const currentTime = Date.now();

        // Throttle: Chỉ nhận diện mỗi 500ms để tránh quá tải
        if (currentTime - autoLastRecognitionTime >= AUTO_RECOGNITION_THROTTLE) {
            await processAutoRecognition();
            autoLastRecognitionTime = currentTime;
        }

        // Tiếp tục vòng lặp
        autoRecognitionAnimationFrame = requestAnimationFrame(recognitionLoop);
    };

    recognitionLoop();
    console.log('▶️ Bắt đầu vòng lặp nhận diện realtime');
}

// Xử lý nhận diện tự động
async function processAutoRecognition() {
    if (!isAutoRecognizing) return;

    try {
        const video = document.getElementById('recognitionVideo');
        const canvas = document.getElementById('recognitionCanvas');

        if (!video || !canvas || video.readyState !== video.HAVE_ENOUGH_DATA) {
            return;
        }

        const ctx = canvas.getContext('2d');

        // Draw current frame to canvas
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        // Convert to base64 với chất lượng tối ưu
        const frameData = canvas.toDataURL('image/jpeg', 0.7);

        console.log('📸 Đang gửi frame để nhận diện...');

        // Send to recognition API
        const response = await fetch(`${API_BASE_URL}/api/recognize`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                frame: frameData
            })
        });

        console.log('📡 Response status:', response.status);

        if (!response.ok) {
            console.error('❌ Recognition API error:', response.status, response.statusText);
            return;
        }

        const result = await response.json();
        console.log('📥 Response data:', result);

        if (result.success && result.results && result.results.length > 0) {
            // Xử lý TẤT CẢ kết quả nhận diện (nhiều người)
            const recognizedStudents = [];
            const interval = parseInt(document.getElementById('attendanceInterval').value) || 120;
            const now = Date.now();

            for (const recognized of result.results) {
                // Kiểm tra xem sinh viên có trong hệ thống không
                const student = allStudents.find(s => s.student_code === recognized.student_code);

                if (student) {
                    // Thêm recognition_rate vào student object
                    student.recognition_rate = recognized.confidence || 0;

                    // Thêm vào danh sách để hiển thị tên
                    recognizedStudents.push(student);

                    // Kiểm tra khoảng cách thời gian
                    const lastTime = attendedStudents.get(student.student_code);

                    if (!lastTime || (now - lastTime) / 1000 >= interval) {
                        // Lưu timestamp NGAY để tránh gọi API nhiều lần
                        attendedStudents.set(student.student_code, now);

                        // Ghi nhận điểm danh (kèm ảnh)
                        recordAttendance(student, frameData).then((success) => {
                            if (success) {
                                console.log(`✅ Đã ghi nhận: ${student.student_code}`);

                                // Hiển thị thông tin sinh viên
                                displayRecognizedStudent(student);

                                // Cập nhật bảng (debounce để tránh cập nhật quá nhiều)
                                debounceUpdateAttendance();
                            } else {
                                console.log(`⚠️ Không thể ghi nhận: ${student.student_code}`);
                            }
                        }).catch(err => {
                            console.error(`❌ Lỗi ghi nhận: ${student.student_code}`, err);
                        });
                    } else {
                        // Vẫn hiển thị thông tin nhưng không ghi nhận
                        const remainingTime = interval - Math.floor((now - lastTime) / 1000);
                        console.log(`⏳ ${student.student_code} - Còn ${remainingTime}s`);
                    }
                } else {
                    console.log(`⚠️ Sinh viên ${recognized.student_code} không có trong hệ thống`);
                }
            }

            // Hiển thị tên TẤT CẢ sinh viên trên overlay
            showMultipleStudentNames(recognizedStudents);

        } else if (result.faces_detected === 0) {
            console.log('👤 Không phát hiện khuôn mặt');
            clearStudentNamesOverlay();
        } else if (result.recognized_faces === 0) {
            console.log('❓ Phát hiện khuôn mặt nhưng không nhận diện được');
            clearStudentNamesOverlay();
        }

    } catch (error) {
        // Không log lỗi nếu là lỗi do extension can thiệp
        if (error.message && error.message.includes('Failed to fetch')) {
            console.warn('⚠️ Lỗi fetch (có thể do extension):', error.message);
        } else {
            console.error('❌ Recognition error:', error);
        }
    }
}

// Ghi nhận điểm danh
async function recordAttendance(student, imageBase64) {
    try {
        console.log('📝 Đang ghi nhận điểm danh cho:', student.student_code);

        // Lấy khoảng cách từ input
        const interval = parseInt(document.getElementById('attendanceInterval').value) || 120;

        const response = await fetch(`${API_BASE_URL}/api/attendance`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                student_code: student.student_code,
                status: 1, // 1: Có mặt
                verification_method: 'Nhận diện khuôn mặt',
                device_id: 'AUTO_ATTENDANCE',
                device_name: 'Hệ thống điểm danh tự động',
                recognition_rate: student.recognition_rate || 0,
                note: 'Điểm danh tự động',
                min_interval: interval, // Gửi khoảng cách lên backend
                attendance_image_base64: imageBase64 // Gửi ảnh Base64
            })
        });

        console.log('Response status:', response.status);

        const result = await response.json();
        console.log('Response data:', result);

        if (result.success) {
            showStatus(`Điểm danh thành công: ${student.full_name}`, 'success');
            return true;
        } else {
            // Nếu cần chờ thêm thời gian
            if (result.remaining_seconds) {
                console.log(`⏳ ${student.full_name} - Còn ${result.remaining_seconds}s nữa mới được điểm danh lại`);
            } else {
                console.error('Lỗi điểm danh:', result.message);
                showStatus(`Lỗi: ${result.message}`, 'warning');
            }
            return false;
        }

    } catch (error) {
        console.error('Error recording attendance:', error);
        showStatus('Lỗi kết nối server', 'error');
        return false;
    }
}

// Debounce update để tránh cập nhật quá nhiều lần
function debounceUpdateAttendance() {
    if (autoUpdateAttendanceTimeout) {
        clearTimeout(autoUpdateAttendanceTimeout);
    }
    autoUpdateAttendanceTimeout = setTimeout(() => {
        updateAttendanceLists();
    }, 1000); // Chỉ cập nhật sau 1 giây không có thay đổi
}

// Cập nhật danh sách điểm danh
async function updateAttendanceLists() {
    const tableBody = document.getElementById('attendanceTableBody');
    const attendedCount = document.getElementById('attendedCount');

    try {
        // Lấy danh sách điểm danh hôm nay từ API
        const today = new Date().toISOString().split('T')[0];
        const response = await fetch(`${API_BASE_URL}/api/attendance?date=${today}&limit=100`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                const attendanceList = result.data.attendance || [];

                // Cập nhật số lượng
                attendedCount.textContent = attendanceList.length;

                // Hiển thị bảng điểm danh
                if (attendanceList.length === 0) {
                    tableBody.innerHTML = `
                        <tr>
                            <td colspan="6" class="loading-message">
                                <i class="fas fa-user-check"></i> Chưa có sinh viên điểm danh
                            </td>
                        </tr>
                    `;
                } else {
                    tableBody.innerHTML = attendanceList.map((record, index) => {
                        // Hiển thị ảnh điểm danh
                        let imageHtml = '<span style="color: #999; font-size: 12px;">Không có ảnh</span>';
                        if (record.attendance_image_url) {
                            imageHtml = `<img src="${record.attendance_image_url}" alt="Ảnh điểm danh" style="width: 60px; height: 60px; object-fit: cover; border-radius: 8px; cursor: pointer; box-shadow: 0 2px 4px rgba(0,0,0,0.2);" onclick="showImageModal('${record.attendance_image_url}')">`;
                        }

                        return `
                            <tr class="new-row">
                                <td>${index + 1}</td>
                                <td><strong>${record.student_code}</strong></td>
                                <td>${record.full_name}</td>
                                <td>${record.class_name || '<span style="color: #95a5a6;">Chưa có lớp</span>'}</td>
                                <td><i class="fas fa-clock"></i> ${record.addtime_formatted || ''}</td>
                                <td style="text-align: center;">${imageHtml}</td>
                            </tr>
                        `;
                    }).join('');
                }
            }
        }
    } catch (error) {
        console.error('Error loading attendance list:', error);
        tableBody.innerHTML = `
            <tr>
                <td colspan="5" class="loading-message">
                    <i class="fas fa-exclamation-triangle"></i> Lỗi tải dữ liệu
                </td>
            </tr>
        `;
    }
}

// Lưu danh sách sinh viên đang được nhận diện (để hiển thị realtime)
let currentRecognizedStudents = [];

// Hiển thị thông tin sinh viên vừa nhận diện (1 người)
function displayRecognizedStudent(student) {
    // Thêm vào danh sách nếu chưa có
    const existingIndex = currentRecognizedStudents.findIndex(s => s.student_code === student.student_code);
    if (existingIndex === -1) {
        currentRecognizedStudents.push({
            ...student,
            timestamp: Date.now()
        });
    } else {
        // Cập nhật timestamp
        currentRecognizedStudents[existingIndex].timestamp = Date.now();
    }

    // Hiển thị tất cả sinh viên
    displayAllRecognizedStudents();
}

// Hiển thị TẤT CẢ sinh viên đang được nhận diện
function displayAllRecognizedStudents() {
    const container = document.getElementById('student-info-display');

    if (currentRecognizedStudents.length === 0) {
        container.innerHTML = `
            <div class="empty-message">
                <i class="fas fa-user-slash"></i>
                <p>Chưa có sinh viên được nhận diện</p>
                <small>Hệ thống đang chờ nhận diện khuôn mặt</small>
            </div>
        `;
        return;
    }

    // Tạo HTML cho tất cả sinh viên
    let html = ``;

    // Cập nhật số lượng sinh viên (dùng vanilla JavaScript thay vì jQuery)
    const numberSvElement = document.getElementById('number_sv');
    if (numberSvElement) {
        numberSvElement.textContent = `(${currentRecognizedStudents.length})`;
    }

    currentRecognizedStudents.forEach((student, index) => {
        const timeDiff = Math.floor((Date.now() - student.timestamp) / 1000);
        const timeText = timeDiff < 5 ? 'Vừa điểm danh' : `${timeDiff}s trước`;

        // Format thời gian điểm danh
        const attendanceTime = new Date(student.timestamp).toLocaleString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        });

        html += `
            <div style="font-size: 16px; line-height: 1.8; margin-bottom: 15px; padding: 15px; background: ${index % 2 === 0 ? '#f8f9fa' : '#ffffff'}; border-radius: 8px; border-left: 4px solid #3498db; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
                <div style="margin-bottom: 8px;">
                    <span style="color: #3498db; font-weight: bold; font-size: 18px;">
                        <i class="fas fa-id-card"></i> ${student.student_code} - <i class="fas fa-user-circle"></i> ${student.full_name}
                    </span>
                </div>
                <div style="font-size: 15px; margin-bottom: 5px;">
                    <span style="color: #2c3e50; margin-left: 15px;">
                        <i class="fas fa-graduation-cap"></i> ${student.class_name || 'N/A'}
                    </span>

                    <span style="color: #2ecc71; margin-left: 15px;">
                        <i class="fas fa-check-circle"></i> ${timeText}
                    </span>

                    <span style="color: #95a5a6; margin-left: 15px;">
                        <i class="fas fa-clock"></i> ${attendanceTime}
                    </span>
                </div>
            </div>
        `;
    });

    html += `</div>`;
    container.innerHTML = html;
}

// Xóa sinh viên khỏi danh sách hiển thị sau 30 giây không nhận diện
setInterval(() => {
    const now = Date.now();
    currentRecognizedStudents = currentRecognizedStudents.filter(s => {
        return (now - s.timestamp) < 30000; // Giữ trong 30 giây
    });

    if (currentRecognizedStudents.length > 0) {
        displayAllRecognizedStudents();
    }
}, 5000); // Kiểm tra mỗi 5 giây

// Hiển thị tên NHIỀU sinh viên trên overlay camera
function showMultipleStudentNames(students) {
    const overlay = document.getElementById('studentNamesOverlay');

    if (!overlay) return;

    // Xóa nội dung cũ
    overlay.innerHTML = '';

    // Thêm tên từng sinh viên
    students.forEach((student, index) => {
        const nameBox = document.createElement('div');
        nameBox.className = 'student-name-box';
        nameBox.style.animationDelay = `${index * 0.1}s`; // Hiệu ứng lần lượt
        nameBox.innerHTML = `
            <i class="fas fa-user-check"></i>
            <span>${student.full_name}</span>
        `;
        overlay.appendChild(nameBox);
    });
}

// Xóa overlay tên sinh viên
function clearStudentNamesOverlay() {
    const overlay = document.getElementById('studentNamesOverlay');
    if (overlay) {
        overlay.innerHTML = '';
    }
}

// Dừng camera
function stopAutoCamera() {
    console.log('🛑 Đang dừng camera...');

    // Dừng flag nhận diện
    isAutoRecognizing = false;

    // Hủy animation frame
    if (autoRecognitionAnimationFrame) {
        cancelAnimationFrame(autoRecognitionAnimationFrame);
        autoRecognitionAnimationFrame = null;
        console.log('✅ Đã hủy animation frame');
    }

    // Dừng interval (nếu có)
    if (autoRecognitionInterval) {
        clearInterval(autoRecognitionInterval);
        autoRecognitionInterval = null;
        console.log('✅ Đã clear interval');
    }

    // Dừng tất cả tracks của camera
    if (autoRecognitionStream) {
        autoRecognitionStream.getTracks().forEach(track => {
            track.stop();
            console.log(`✅ Đã dừng track: ${track.kind}`);
        });
        autoRecognitionStream = null;
    }

    // Ẩn video
    const video = document.getElementById('recognitionVideo');
    if (video) {
        video.srcObject = null;
        video.style.display = 'none';
    }

    console.log('✅ Camera đã được dừng hoàn toàn');
}

// Reset điểm danh
function resetAttendance() {
    if (confirm('Bạn có chắc chắn muốn reset danh sách điểm danh?')) {
        attendedStudents.clear();
        updateAttendanceLists();
        showStatus('Đã reset danh sách điểm danh', 'success');
    }
}

// Export danh sách điểm danh
function exportAttendance() {
    const attended = allStudents.filter(s => attendedStudents.has(s.student_code));
    
    let csv = 'STT,Mã sinh viên,Họ tên,Lớp,Thời gian điểm danh\n';
    
    attended.forEach((student, index) => {
        const timestamp = attendedStudents.get(student.student_code);
        const time = new Date(timestamp).toLocaleString('vi-VN');
        csv += `${index + 1},${student.student_code},${student.full_name},${student.class_name || ''},${time}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `diem-danh-${new Date().toISOString().split('T')[0]}.csv`;
    link.click();

    showStatus('Đã export danh sách điểm danh', 'success');
}

// Hiển thị ảnh phóng to
function showImageModal(imageUrl) {
    // Tạo modal nếu chưa có
    let modal = document.getElementById('imageModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'imageModal';
        modal.style.cssText = `
            display: none;
            position: fixed;
            z-index: 9999;
            left: 0;
            top: 0;
            width: 100%;
            height: 100%;
            background-color: rgba(0,0,0,0.9);
            cursor: pointer;
        `;
        modal.innerHTML = `
            <div style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); max-width: 90%; max-height: 90%;">
                <img id="modalImage" style="width: 100%; height: auto; border-radius: 8px;">
            </div>
            <span style="position: absolute; top: 20px; right: 40px; color: white; font-size: 40px; font-weight: bold;">&times;</span>
        `;
        document.body.appendChild(modal);

        // Đóng modal khi click
        modal.onclick = () => {
            modal.style.display = 'none';
        };
    }

    // Hiển thị ảnh
    document.getElementById('modalImage').src = imageUrl;
    modal.style.display = 'block';
}

// Khởi tạo khi trang load
document.addEventListener('DOMContentLoaded', function() {
    console.log('🚀 Auto Attendance Module Loaded');

    // Khôi phục giá trị khoảng cách từ localStorage
    const intervalInput = document.getElementById('attendanceInterval');
    if (intervalInput) {
        const savedInterval = localStorage.getItem('attendanceInterval');
        if (savedInterval) {
            intervalInput.value = savedInterval;
            console.log(`✅ Đã khôi phục khoảng cách: ${savedInterval}s`);
        }

        // Lưu giá trị khi thay đổi
        intervalInput.addEventListener('change', function() {
            const interval = this.value;
            localStorage.setItem('attendanceInterval', interval);
            console.log(`💾 Đã lưu khoảng cách: ${interval}s`);
        });
    }
});
