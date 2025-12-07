// Attendance Public System - Không cần login
const API_BASE_URL = window.location.origin;

let videoStream = null;
let recognitionInterval = null;
let renderInterval = null;
let attendedStudents = new Map(); // {student_code: {student, timestamp}}
let lastRecognitionResult = null; // Lưu kết quả nhận diện gần nhất
const RECOGNITION_INTERVAL = 2000; // Nhận diện mỗi 2 giây
const ATTENDANCE_COOLDOWN = 120; // Khoảng cách giữa 2 lần điểm danh (giây)
const RENDER_FPS = 30; // Vẽ canvas 30 fps

// Biến cho camera IP/RTSP
let currentCamera = null;
let isUsingIPCamera = false;

// Khởi động hệ thống
document.addEventListener('DOMContentLoaded', async function() {
    console.log('🎬 Khởi động hệ thống điểm danh công khai...');

    // Cập nhật thời gian hiện tại
    updateDateTime();
    setInterval(updateDateTime, 1000);

    // Tải danh sách điểm danh ban đầu
    updateAttendanceTable();

    // Cập nhật danh sách mỗi 10 giây
    setInterval(updateAttendanceTable, 10000);

    // Tải danh sách camera từ browser
    await loadCameraList();

    // Nếu có camera được chỉ định từ URL, chọn camera đó
    const urlParams = new URLSearchParams(window.location.search);
    const selectedCamera = urlParams.get('camera');
    if (selectedCamera) {
        const cameraSelect = document.getElementById('cameraSelect');
        const option = Array.from(cameraSelect.options).find(opt => opt.textContent.includes(selectedCamera));
        if (option) {
            cameraSelect.value = option.value;
            console.log('📷 Chọn camera từ URL:', selectedCamera);
        }
    }

    // Khởi động camera
    await startCamera();

    // Bắt đầu vẽ canvas liên tục
    startRendering();

    // Bắt đầu nhận diện
    startRecognition();
});

// Cập nhật ngày giờ hiện tại
function updateDateTime() {
    const now = new Date();
    const options = { 
        weekday: 'long', 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    };
    document.getElementById('currentDateTime').textContent = 
        now.toLocaleDateString('vi-VN', options);
}

// Lấy thông tin camera mặc định
async function loadDefaultCamera() {
    try {
        console.log('🔍 Đang tải thông tin camera mặc định...');

        const response = await fetch(`${API_BASE_URL}/api/cameras/default`);
        const result = await response.json();

        if (result.success) {
            currentCamera = result.camera;
            isUsingIPCamera = result.camera.use_ip_camera;

            console.log('📷 Camera mặc định:', currentCamera);
            updateCameraStatus(`${currentCamera.type} - ${currentCamera.description}`, 'info');
        } else {
            console.error('❌ Không thể tải thông tin camera:', result.error);
            // Fallback về webcam
            currentCamera = {
                name: 'webcam',
                source: 0,
                type: 'USB',
                description: 'Camera webcam mặc định',
                use_ip_camera: false
            };
            isUsingIPCamera = false;
        }
    } catch (error) {
        console.error('❌ Lỗi tải camera:', error);
        // Fallback về webcam
        currentCamera = {
            name: 'webcam',
            source: 0,
            type: 'USB',
            description: 'Camera webcam mặc định',
            use_ip_camera: false
        };
        isUsingIPCamera = false;
    }
}

// Biến lưu trạng thái xin quyền camera
let cameraPermissionRequested = false;

// Tải danh sách camera từ browser
async function loadCameraList() {
    try {
        console.log('📋 Đang tải danh sách camera...');

        // Chỉ xin quyền camera 1 lần duy nhất
        if (!cameraPermissionRequested) {
            try {
                console.log('🔐 Xin quyền truy cập camera...');
                const tempStream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: 'user' },
                    audio: false
                });
                // Dừng stream tạm thời nhưng giữ quyền
                tempStream.getTracks().forEach(track => track.stop());
                cameraPermissionRequested = true;
                console.log('✅ Đã xin quyền camera thành công');
            } catch (permError) {
                console.error('❌ Người dùng từ chối quyền camera:', permError.message);
                alert('⚠️ Vui lòng cho phép truy cập camera để sử dụng tính năng này');
                throw permError;
            }
        }

        // Lấy danh sách tất cả devices
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(device => device.kind === 'videoinput');

        const cameraSelect = document.getElementById('cameraSelect');
        cameraSelect.innerHTML = '';

        if (videoDevices.length > 0) {
            videoDevices.forEach((device, index) => {
                const option = document.createElement('option');
                option.value = device.deviceId;
                option.textContent = device.label || `Camera ${index + 1}`;
                option.dataset.deviceId = device.deviceId;
                cameraSelect.appendChild(option);
            });

            // Chọn camera đầu tiên
            cameraSelect.selectedIndex = 0;

            console.log('✅ Đã tải danh sách camera:', videoDevices.length);
        } else {
            const option = document.createElement('option');
            option.value = '';
            option.textContent = 'Không tìm thấy camera nào';
            cameraSelect.appendChild(option);
            console.warn('⚠️ Không tìm thấy camera nào');
        }

        // Thêm event listener cho camera select
        cameraSelect.addEventListener('change', handleCameraChange);
    } catch (error) {
        console.error('❌ Lỗi tải danh sách camera:', error);
        const cameraSelect = document.getElementById('cameraSelect');
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'Lỗi: ' + error.message;
        cameraSelect.appendChild(option);
    }
}

// Xử lý thay đổi camera
async function handleCameraChange(event) {
    const deviceId = event.target.value;
    console.log('🔄 Thay đổi camera:', deviceId);

    if (!deviceId) {
        console.warn('⚠️ Chưa chọn camera');
        return;
    }

    // Dừng camera hiện tại
    if (videoStream) {
        console.log('Dừng stream cũ...');
        videoStream.getTracks().forEach(track => track.stop());
        videoStream = null;
    }

    // Khởi động camera mới
    await startCamera();
}

// Cập nhật trạng thái camera
function updateCameraStatus(text, type = 'success') {
    const statusElement = document.getElementById('cameraStatusText');
    const statusContainer = document.getElementById('cameraStatus');

    statusElement.textContent = text;

    // Cập nhật màu sắc
    statusContainer.className = 'camera-status';
    if (type === 'error') {
        statusContainer.style.background = '#e74c3c';
    } else if (type === 'warning') {
        statusContainer.style.background = '#f39c12';
    } else if (type === 'info') {
        statusContainer.style.background = '#3498db';
    } else {
        statusContainer.style.background = '#27ae60';
    }
}

// Khởi động camera
async function startCamera() {
    try {
        console.log('📷 Đang khởi động camera...');
        updateCameraStatus('Đang khởi động camera...', 'info');

        // Luôn sử dụng webcam (từ browser enumerateDevices)
        await startWebcam();

        console.log('✅ Camera đã sẵn sàng');
        updateCameraStatus('Webcam đang hoạt động', 'success');
    } catch (error) {
        console.error('❌ Lỗi khởi động camera:', error);
        updateCameraStatus('Lỗi khởi động camera', 'error');
        alert('❌ Lỗi khởi động camera: ' + error.message);
    }
}

// Khởi động camera IP/RTSP
async function startIPCamera() {
    console.log('🌐 Khởi động camera IP/RTSP:', currentCamera.name);

    const ipCameraStream = document.getElementById('ipCameraStream');
    const video = document.getElementById('video');
    const canvas = document.getElementById('canvas');

    // Ẩn tất cả elements, chỉ hiển thị canvas
    video.style.display = 'none';
    ipCameraStream.style.display = 'none';
    canvas.style.display = 'block';

    // Kết nối đến stream (ẩn để chỉ dùng cho canvas)
    ipCameraStream.src = `${API_BASE_URL}/api/cameras/stream/${currentCamera.name}`;

    // Xử lý lỗi load
    ipCameraStream.onerror = () => {
        console.error('❌ Không thể tải stream từ camera IP');
        updateCameraStatus('Lỗi kết nối camera IP', 'error');
    };

    ipCameraStream.onload = () => {
        console.log('✅ Đã kết nối camera IP thành công');
    };
}

// Khởi động webcam
async function startWebcam() {
    console.log('📹 Khởi động webcam...');

    // Lấy deviceId từ dropdown
    const cameraSelect = document.getElementById('cameraSelect');
    const deviceId = cameraSelect.value;

    if (!deviceId) {
        throw new Error('Chưa chọn camera');
    }

    // Thử với exact deviceId trước (cho desktop) - độ phân giải cao nhất
    let constraints = {
        video: {
            deviceId: { exact: deviceId },
            width: { min: 640, ideal: 1920, max: 1920 },
            height: { min: 480, ideal: 1080, max: 1080 }
        },
        audio: false
    };

    console.log('📷 Khởi động camera với deviceId:', deviceId);

    try {
        videoStream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
        console.warn('⚠️ Không thể sử dụng exact deviceId, thử với ideal...');
        // Nếu exact không hoạt động (iPhone), thử với ideal
        constraints = {
            video: {
                width: { min: 640, ideal: 1920, max: 1920 },
                height: { min: 480, ideal: 1080, max: 1080 },
                facingMode: 'user'
            },
            audio: false
        };
        videoStream = await navigator.mediaDevices.getUserMedia(constraints);
    }

    const video = document.getElementById('video');
    const ipCameraStream = document.getElementById('ipCameraStream');

    // Ẩn tất cả elements, chỉ hiển thị canvas
    const canvas = document.getElementById('canvas');
    video.style.display = 'none';
    ipCameraStream.style.display = 'none';
    canvas.style.display = 'block';

    video.srcObject = videoStream;

    // Lấy thông tin video stream
    const videoTrack = videoStream.getVideoTracks()[0];
    const settings = videoTrack.getSettings();
    console.log(`📹 Video resolution: ${settings.width}x${settings.height}`);

    // Đợi video load xong
    await new Promise((resolve) => {
        video.onloadedmetadata = () => {
            video.play();
            resolve();
        };
    });
}

// Bắt đầu vẽ canvas liên tục
function startRendering() {
    console.log('🎨 Bắt đầu vẽ canvas...');

    const video = document.getElementById('video');
    const ipCameraStream = document.getElementById('ipCameraStream');
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');

    function render() {
        let sourceElement = null;
        let sourceWidth = 0;
        let sourceHeight = 0;

        if (isUsingIPCamera) {
            // Sử dụng img element cho camera IP
            sourceElement = ipCameraStream;
            sourceWidth = ipCameraStream.naturalWidth || ipCameraStream.width;
            sourceHeight = ipCameraStream.naturalHeight || ipCameraStream.height;
        } else {
            // Sử dụng video element cho webcam
            sourceElement = video;
            sourceWidth = video.videoWidth;
            sourceHeight = video.videoHeight;
        }

        if (sourceElement && sourceWidth && sourceHeight) {
            // Lấy kích thước container
            const container = canvas.parentElement;
            const containerWidth = container.clientWidth;
            const containerHeight = container.clientHeight;

            // Set canvas size để fill toàn bộ container
            canvas.width = containerWidth;
            canvas.height = containerHeight;
            canvas.style.width = '100%';
            canvas.style.height = '100%';

            // Vẽ source lên canvas (fill toàn bộ)
            ctx.drawImage(sourceElement, 0, 0, containerWidth, containerHeight);

            // Định nghĩa khung hình cố định (detection zone)
            const detectionZone = {
                x: containerWidth * 0.25,
                y: containerHeight * 0.15,
                width: containerWidth * 0.5,
                height: containerHeight * 0.7
            };

            // Vẽ khung hình cố định
            ctx.strokeStyle = '#FF6B6B';
            ctx.lineWidth = 3;
            ctx.setLineDash([10, 5]);
            ctx.strokeRect(detectionZone.x, detectionZone.y, detectionZone.width, detectionZone.height);
            ctx.setLineDash([]);

            // Vẽ text hướng dẫn
            ctx.fillStyle = '#FF6B6B';
            ctx.font = 'bold 16px Arial';
            ctx.fillText('Vui lòng cho khuôn mặt vào khung hình', detectionZone.x + 10, detectionZone.y - 10);
        }

        // Tiếp tục vẽ frame tiếp theo
        requestAnimationFrame(render);
    }

    // Bắt đầu vẽ
    render();
}

// Bắt đầu nhận diện
function startRecognition() {
    console.log('🔍 Bắt đầu nhận diện...');

    recognitionInterval = setInterval(async () => {
        await processFrame();
    }, RECOGNITION_INTERVAL);
}

// Xử lý frame từ camera
async function processFrame() {
    try {
        const video = document.getElementById('video');
        const ipCameraStream = document.getElementById('ipCameraStream');

        let sourceElement = null;
        let sourceWidth = 0;
        let sourceHeight = 0;

        if (isUsingIPCamera) {
            sourceElement = ipCameraStream;
            sourceWidth = ipCameraStream.naturalWidth || ipCameraStream.width || 640;
            sourceHeight = ipCameraStream.naturalHeight || ipCameraStream.height || 480;
        } else {
            sourceElement = video;
            sourceWidth = video.videoWidth;
            sourceHeight = video.videoHeight;
        }

        if (!sourceElement || !sourceWidth || !sourceHeight) {
            return;
        }

        // Tạo canvas tạm để chụp ảnh
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = sourceWidth;
        tempCanvas.height = sourceHeight;
        const tempCtx = tempCanvas.getContext('2d');
        tempCtx.drawImage(sourceElement, 0, 0);

        // Chuyển canvas thành blob
        const blob = await new Promise(resolve => tempCanvas.toBlob(resolve, 'image/jpeg', 0.8));

        // Gửi lên server để nhận diện
        const formData = new FormData();
        formData.append('image', blob, 'frame.jpg');

        const response = await fetch(`${API_BASE_URL}/api/recognize`, {
            method: 'POST',
            body: formData
        });

        if (!response.ok) {
            console.warn('⚠️ Không thể nhận diện');
            lastRecognitionResult = null; // Xóa kết quả cũ
            return;
        }

        const result = await response.json();

        // Lưu kết quả để hàm render() vẽ
        lastRecognitionResult = result;

        // Hàm kiểm tra khuôn mặt có nằm trong khung hay không
        function isFaceInZone(bbox, sourceWidth, sourceHeight) {
            const detectionZone = {
                x: sourceWidth * 0.25,
                y: sourceHeight * 0.15,
                width: sourceWidth * 0.5,
                height: sourceHeight * 0.7
            };

            const faceLeft = bbox[0];
            const faceTop = bbox[1];
            const faceRight = bbox[2];
            const faceBottom = bbox[3];

            const zoneLeft = detectionZone.x;
            const zoneTop = detectionZone.y;
            const zoneRight = detectionZone.x + detectionZone.width;
            const zoneBottom = detectionZone.y + detectionZone.height;

            // Kiểm tra xem khuôn mặt có nằm hoàn toàn trong khung hay không
            return faceLeft >= zoneLeft && faceTop >= zoneTop && faceRight <= zoneRight && faceBottom <= zoneBottom;
        }

        if (result.success && result.results && result.results.length > 0) {
            // Xử lý TẤT CẢ sinh viên nhận diện được
            const now = Date.now();
            const studentsToDisplay = [];

            for (const recognized of result.results) {
                // Kiểm tra khuôn mặt có nằm trong khung hay không
                if (!isFaceInZone(recognized.bbox, sourceWidth, sourceHeight)) {
                    console.log('⚠️ Khuôn mặt nằm ngoài khung:', recognized);
                    continue; // Bỏ qua nếu nằm ngoài khung
                }

                console.log('✅ Nhận diện:', recognized);

                // Kiểm tra cooldown TRƯỚC KHI gọi API
                const lastAttendance = attendedStudents.get(recognized.student_code);
                const timeSinceLastAttendance = lastAttendance ? (now - lastAttendance.timestamp) / 1000 : 999999;

                if (timeSinceLastAttendance >= ATTENDANCE_COOLDOWN) {
                    // ✅ Đủ thời gian → Ghi nhận điểm danh
                    console.log(`✅ Cho phép điểm danh: ${recognized.student_code} (đã ${Math.floor(timeSinceLastAttendance)}s)`);

                    // Lưu timestamp NGAY để tránh gọi API nhiều lần
                    attendedStudents.set(recognized.student_code, {
                        student: recognized,
                        timestamp: now
                    });

                    // Gọi API ghi nhận
                    await recordAttendance(recognized, blob);
                    studentsToDisplay.push({ student: recognized, isCooldown: false, secondsLeft: 0 });
                } else {
                    // ⏰ Còn trong cooldown → Chỉ hiển thị, KHÔNG gọi API
                    const secondsLeft = Math.ceil(ATTENDANCE_COOLDOWN - timeSinceLastAttendance);
                    console.log(`⏰ Cooldown: ${recognized.student_code} (còn ${secondsLeft}s)`);
                    studentsToDisplay.push({ student: recognized, isCooldown: true, secondsLeft: secondsLeft });
                }
            }

            // Hiển thị danh sách tất cả sinh viên
            displayStudentList(studentsToDisplay);
        } else {
            // Không nhận diện được, xóa kết quả cũ
            lastRecognitionResult = null;
            clearStudentList();
        }
    } catch (error) {
        console.error('❌ Lỗi xử lý frame:', error);
        lastRecognitionResult = null;
    }
}

// Ghi nhận điểm danh
async function recordAttendance(student, imageBlob) {
    try {
        console.log('📝 Đang ghi nhận điểm danh:', student.student_code);

        // Chuyển Blob thành Base64
        let imageBase64 = null;
        if (imageBlob) {
            imageBase64 = await blobToBase64(imageBlob);
            console.log('✅ Đã chuyển ảnh sang Base64:', imageBase64.substring(0, 50) + '...');
        }

        // Gửi JSON (không dùng FormData để tránh lỗi extension)
        const response = await fetch(`${API_BASE_URL}/api/attendance`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                student_code: student.student_code,
                status: 1,
                attendance_image_base64: imageBase64 // Gửi Base64
            })
        });

        const result = await response.json();

        if (!response.ok) {
            console.error('❌ API trả về lỗi:', result);
            // Không làm gì thêm, timestamp đã được lưu ở processFrame()
            return;
        }

        console.log('✅ Đã ghi nhận thành công:', result);

        // Cập nhật bảng điểm danh
        updateAttendanceTable();

    } catch (error) {
        console.error('❌ Lỗi ghi nhận điểm danh:', error);
    }
}

// Chuyển Blob sang Base64
function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

// Hiển thị danh sách nhiều sinh viên
function displayStudentList(studentsData) {
    const infoDiv = document.getElementById('studentInfo');

    if (!studentsData || studentsData.length === 0) {
        infoDiv.className = 'student-info-empty';
        infoDiv.innerHTML = '<p style="text-align: center; color: #999;">Chưa nhận diện được sinh viên</p>';
        return;
    }

    infoDiv.className = 'student-info';

    // Tạo HTML cho từng sinh viên
    const studentsHtml = studentsData.map(data => {
        const student = data.student;
        const isCooldown = data.isCooldown;
        const secondsLeft = data.secondsLeft;

        const now = new Date();
        const timeStr = now.toLocaleTimeString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        const dateStr = now.toLocaleDateString('vi-VN', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        });

        let statusIcon = '';
        let statusText = '';
        let statusColor = '';

        if (isCooldown) {
            statusIcon = 'fa-clock';
            statusText = `Đã điểm danh (chờ ${secondsLeft}s)`;
            statusColor = '#f39c12';
        } else {
            statusIcon = 'fa-check-circle';
            statusText = 'Vừa điểm danh';
            statusColor = '#2ecc71';
        }

        return `
            <div style="font-size: 16px; line-height: 1.8; margin-bottom: 15px; padding: 15px; background: #f8f9fa; border-radius: 8px; border-left: 4px solid #3498db; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
                <div style="margin-bottom: 8px;">
                    <span style="color: #3498db; font-weight: bold; font-size: 18px;">
                        <i class="fas fa-id-card"></i> ${student.student_code} - <i class="fas fa-user-circle"></i> ${student.name || student.full_name || 'N/A'}
                    </span>
                </div>
                <div style="font-size: 15px; margin-bottom: 5px;">
                    <span style="color: #2c3e50; margin-left: 15px;">
                        <i class="fas fa-graduation-cap"></i> ${student.class_name || 'N/A'}
                    </span>

                    <span style="color: ${statusColor}; margin-left: 15px;">
                        <i class="fas ${statusIcon}"></i> ${statusText}
                    </span>

                    <span style="color: #95a5a6; margin-left: 15px;">
                        <i class="fas fa-clock"></i> ${timeStr} ${dateStr}
                    </span>
                </div>
            </div>
        `;
    }).join('');

    infoDiv.innerHTML = studentsHtml;
}

// Xóa danh sách sinh viên
function clearStudentList() {
    const infoDiv = document.getElementById('studentInfo');
    infoDiv.className = 'student-info-empty';
    infoDiv.innerHTML = '<p style="text-align: center; color: #999;">Chưa nhận diện được sinh viên</p>';
}

// Hiển thị thông tin sinh viên (giữ lại để tương thích)
function displayStudentInfo(student, isCooldown, secondsLeft) {
    const infoDiv = document.getElementById('studentInfo');

    const now = new Date();
    const timeStr = now.toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
    const dateStr = now.toLocaleDateString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });

    let statusIcon = '';
    let statusText = '';
    let statusColor = '';

    if (isCooldown) {
        statusIcon = 'fa-clock';
        statusText = `Đã điểm danh (chờ ${secondsLeft}s)`;
        statusColor = '#f39c12';
    } else {
        statusIcon = 'fa-check-circle';
        statusText = 'Vừa điểm danh';
        statusColor = '#2ecc71';
    }

    infoDiv.className = 'student-info';
    infoDiv.innerHTML = `
        <div style="font-size: 16px; line-height: 1.8; margin-bottom: 15px; padding: 15px; background: #f8f9fa; border-radius: 8px; border-left: 4px solid #3498db; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
            <div style="margin-bottom: 8px;">
                <span style="color: #3498db; font-weight: bold; font-size: 18px;">
                    <i class="fas fa-id-card"></i> ${student.student_code} - <i class="fas fa-user-circle"></i> ${student.name || student.full_name || 'N/A'}
                </span>
            </div>
            <div style="font-size: 15px; margin-bottom: 5px;">
                <span style="color: #2c3e50; margin-left: 15px;">
                    <i class="fas fa-graduation-cap"></i> ${student.class_name || 'N/A'}
                </span>

                <span style="color: ${statusColor}; margin-left: 15px;">
                    <i class="fas ${statusIcon}"></i> ${statusText}
                </span>

                <span style="color: #95a5a6; margin-left: 15px;">
                    <i class="fas fa-clock"></i> ${timeStr} ${dateStr}
                </span>
            </div>
        </div>
    `;
}

// Hiển thị overlay tên sinh viên trên camera
function showStudentOverlay(name) {
    const overlay = document.getElementById('studentOverlay');
    const nameSpan = document.getElementById('overlayName');
    
    nameSpan.textContent = name;
    overlay.classList.add('show');
    
    // Ẩn sau 3 giây
    setTimeout(() => {
        overlay.classList.remove('show');
    }, 3000);
}

// Cập nhật bảng điểm danh
async function updateAttendanceTable() {
    const tbody = document.getElementById('attendanceTableBody');
    const cardContainer = document.getElementById('attendanceCardContainer');
    const countBadge = document.getElementById('attendanceCount');

    try {
        // Lấy 50 bản ghi gần nhất từ API
        const response = await fetch(`${API_BASE_URL}/api/attendance/today?limit=50`);

        if (!response.ok) {
            console.error('❌ Không thể tải danh sách điểm danh');
            return;
        }

        const result = await response.json();

        if (!result.success || !result.data) {
            console.error('❌ Dữ liệu không hợp lệ');
            return;
        }

        const attendanceList = result.data;

        // Cập nhật số lượng
        countBadge.textContent = attendanceList.length;

        if (attendanceList.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="6" style="text-align: center; color: #999;">
                        <i class="fas fa-user-check"></i> Chưa có sinh viên điểm danh
                    </td>
                </tr>
            `;
            cardContainer.innerHTML = `
                <div style="text-align: center; color: #999; padding: 20px;">
                    <i class="fas fa-user-check"></i> Chưa có sinh viên điểm danh
                </div>
            `;
            return;
        }

        // Tạo các dòng trong bảng
        tbody.innerHTML = attendanceList.map((item, index) => {
            const time = new Date(item.addtime * 1000);
            const timeStr = time.toLocaleTimeString('vi-VN', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            });
            const dateStr = time.toLocaleDateString('vi-VN');

            let imageHtml = '<span style="color: #999;">Không có ảnh</span>';
            if (item.attendance_image_url) {
                imageHtml = `<img src="${item.attendance_image_url}" alt="Ảnh điểm danh" style="width: 60px; height: 60px; object-fit: cover; border-radius: 8px; cursor: pointer; box-shadow: 0 2px 4px rgba(0,0,0,0.2);" onclick="showImageModal('${item.attendance_image_url}')">`;
            }

            return `
                <tr>
                    <td>${index + 1}</td>
                    <td><strong>${item.student_code}</strong></td>
                    <td>${item.full_name}</td>
                    <td>${item.class_name}</td>
                    <td>
                        <span class="time-badge">
                            <i class="fas fa-clock"></i>
                            ${timeStr} - ${dateStr}
                        </span>
                    </td>
                    <td style="text-align: center;">${imageHtml}</td>
                </tr>
            `;
        }).join('');

        // Tạo card layout cho mobile
        cardContainer.innerHTML = attendanceList.map((item, index) => {
            const time = new Date(item.addtime * 1000);
            const timeStr = time.toLocaleTimeString('vi-VN', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            });
            const dateStr = time.toLocaleDateString('vi-VN');

            let imageHtml = '';
            if (item.attendance_image_url) {
                imageHtml = `<img src="${item.attendance_image_url}" alt="Ảnh điểm danh" class="card-image-small" onclick="showImageModal('${item.attendance_image_url}')">`;
            }

            return `
                <div class="attendance-card-item">
                    <div class="card-header">
                        <div class="card-stt">${index + 1}</div>
                        ${imageHtml}
                    </div>
                    <div class="card-row">
                        <span class="card-label"><i class="fas fa-id-card"></i> Mã SV:</span>
                        <span class="card-value"><strong>${item.student_code}</strong></span>
                    </div>
                    <div class="card-row">
                        <span class="card-label"><i class="fas fa-user"></i> Họ tên:</span>
                        <span class="card-value">${item.full_name}</span>
                    </div>
                    <div class="card-row">
                        <span class="card-label"><i class="fas fa-graduation-cap"></i> Lớp:</span>
                        <span class="card-value">${item.class_name}</span>
                    </div>
                    <div class="card-row">
                        <span class="card-label"><i class="fas fa-clock"></i> Thời gian:</span>
                        <span class="card-value">${timeStr} - ${dateStr}</span>
                    </div>
                </div>
            `;
        }).join('');

    } catch (error) {
        console.error('❌ Lỗi tải danh sách điểm danh:', error);
    }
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

// Dừng hệ thống khi đóng trang
window.addEventListener('beforeunload', () => {
    if (recognitionInterval) {
        clearInterval(recognitionInterval);
    }

    if (videoStream) {
        videoStream.getTracks().forEach(track => track.stop());
    }
});

