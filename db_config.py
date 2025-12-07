# ============================================================================
# Cấu hình kết nối database cho hệ thống nhận diện khuôn mặt
# ============================================================================

# ========================================================================
# Database Configuration
# ========================================================================
DB_CONFIG = {
    'host': 'localhost',
    'user': 'root',
    'password': '',  # Thay đổi password theo cấu hình MySQL của bạn
    'database': 'diemdanh2025',  # Database
    'charset': 'utf8mb4',
    'autocommit': True
}

# ========================================================================
# JWT Configuration
# ========================================================================
JWT_CONFIG = {
    'secret_key': 'dormitory_face_recognition_secret_2025'
}

# ========================================================================
# Face Recognition Configuration
# ========================================================================
FACE_RECOGNITION_CONFIG = {
    'min_score_threshold': 0.25,      # Ngưỡng điểm tối thiểu để nhận diện
    'auto_log_threshold': 0.4,        # Ngưỡng để tự động ghi nhận ra vào
    'max_faces_per_frame': 10,        # Số khuôn mặt tối đa mỗi frame
    'min_face_size': 20,              # Kích thước khuôn mặt tối thiểu
    'attendance_cooldown': 120        # Thời gian chờ giữa 2 lần điểm danh (giây)
}

# ========================================================================
# API Configuration
# ========================================================================
API_CONFIG = {
    'host': '0.0.0.0',
    'port': 5001,
    'debug': True
}

# ========================================================================
# Paths Configuration
# ========================================================================
PATHS_CONFIG = {
    'datasets_dir': './datasets',
    'data_dir': './datasets/data',
    'backup_dir': './datasets/backup',
    'new_persons_dir': './datasets/new_persons',
    'features_dir': './datasets/face_features',
    'features_file': './datasets/face_features/feature'
}

# ========================================================================
# Camera Configuration
# ========================================================================
CAMERA_CONFIG = {
    'default_camera': 0,  # Camera mặc định (0, 1, 2...)
    'external_cameras': {
        'usb_camera_1': 1,  # Camera USB thứ 2
        'usb_camera_2': 2,  # Camera USB thứ 3
        'ip_camera_1': 'rtsp://192.168.1.100:554/stream1',  # IP Camera RTSP
        'ip_camera_2': 'http://192.168.1.101:8080/video',   # IP Camera HTTP
        'ip_camera_with_auth': 'rtsp://admin:password@192.168.1.102:554/stream1',  # IP Camera có xác thực
        'lambnck99_camera': 'rtsp://lambnck99:123456@192.168.0.108:554/stream1'  # Camera của bạn
    },

    # ===== CAMERA NGƯỜI DÙNG TỰ THÊM =====
    # Bạn có thể thêm camera IP/RTSP của mình vào đây
    'user_cameras': {
        # Ví dụ camera RTSP với xác thực
        'my_rtsp_camera': {
            'source': 'rtsp://username:password@192.168.1.200:554/stream1',
            'description': 'Camera RTSP phòng điểm danh',
            'enabled': False
        },

        # Ví dụ camera HTTP/MJPEG
        'my_http_camera': {
            'source': 'http://192.168.1.201:8080/video',
            'description': 'Camera HTTP cổng chính',
            'enabled': False
        },

        # Ví dụ camera USB
        'my_usb_camera': {
            'source': 3,  # USB camera index
            'description': 'Camera USB phụ',
            'enabled': False  # Tắt mặc định
        },

        # Template để thêm camera mới - chỉ cần copy và sửa
        'template_camera': {
            'source': 'rtsp://your_username:your_password@your_ip:554/stream1',
            'description': 'Mô tả camera của bạn',
            'enabled': False  # Đặt True để kích hoạt
        }
    },

    'camera_settings': {
        'width': 640,
        'height': 480,
        'fps': 15,  # Giảm FPS để ổn định
        'buffer_size': 1  # Giảm buffer để tránh lag
    },
    'rtsp_settings': {
        'transport': 'tcp',  # Sử dụng TCP thay vì UDP
        'timeout': 10000,    # Timeout 10 giây
        'reconnect_delay': 2  # Delay khi reconnect
    },

    # ===== HƯỚNG DẪN SỬ DỤNG =====
    'usage_guide': {
        'rtsp_format': 'rtsp://username:password@ip:port/stream_path',
        'http_format': 'http://ip:port/video_path',
        'usb_format': 'Số nguyên (0, 1, 2, 3...)',
        'examples': {
            'hikvision': 'rtsp://admin:password@192.168.1.100:554/Streaming/Channels/101',
            'dahua': 'rtsp://admin:password@192.168.1.100:554/cam/realmonitor?channel=1&subtype=0',
            'axis': 'rtsp://root:password@192.168.1.100/axis-media/media.amp',
            'generic_mjpeg': 'http://192.168.1.100:8080/video',
            'webcam_usb': 0
        }
    }
}
