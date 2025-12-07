"""
Camera Manager Module
Quản lý kết nối và điều khiển camera cho hệ thống nhận diện khuôn mặt
Hỗ trợ camera USB, IP Camera RTSP và HTTP
"""

import cv2
import threading
import time
import logging
from datetime import datetime
from db_config import CAMERA_CONFIG

# Thiết lập logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('error.log', encoding='utf-8'),
        logging.StreamHandler()
    ]
)

def pr(message):
    """Hàm logging lỗi theo yêu cầu"""
    timestamp = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    with open('error.log', 'a', encoding='utf-8') as f:
        f.write(f"[{timestamp}] {message}\n")
    print(f"[{timestamp}] {message}")

class CameraManager:
    """
    Quản lý camera cho hệ thống nhận diện khuôn mặt
    Hỗ trợ camera USB, IP RTSP và HTTP
    """
    
    def __init__(self):
        self.active_cameras = {}  # Dict lưu trữ camera đang hoạt động
        self.camera_threads = {}  # Dict lưu trữ thread cho mỗi camera
        self.camera_locks = {}    # Dict lưu trữ lock cho mỗi camera
        self.config = CAMERA_CONFIG
        
    def detect_usb_cameras(self):
        """
        Detect tất cả USB camera có sẵn trên hệ thống
        Returns:
            list: Danh sách USB camera được detect
        """
        try:
            import cv2
            detected_cameras = []

            # Kiểm tra từ index 0 đến 10
            for i in range(10):
                try:
                    cap = cv2.VideoCapture(i)
                    if cap.isOpened():
                        # Thử đọc frame
                        ret = False
                        for attempt in range(3):  # Thử 3 lần
                            ret, frame = cap.read()
                            if ret:
                                break

                        if ret and frame is not None:
                            # Lấy thông tin camera
                            fps = int(cap.get(cv2.CAP_PROP_FPS))
                            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
                            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

                            # Bỏ qua camera ảo (FPS = 0 hoặc resolution quá nhỏ)
                            if width > 0 and height > 0:
                                detected_cameras.append({
                                    'index': i,
                                    'name': f'webcam_{i}',
                                    'source': i,
                                    'type': 'USB',
                                    'description': f'Webcam {i} ({width}x{height})'
                                })
                                pr(f"✅ Detect camera {i}: {width}x{height} @ {fps}fps")
                        cap.release()
                except Exception as e:
                    pr(f"⚠️ Lỗi khi detect camera {i}: {str(e)}")
                    continue

            return detected_cameras
        except Exception as e:
            pr(f"Lỗi khi detect USB camera: {str(e)}")
            return []

    def list_available_cameras(self):
        """
        Lấy danh sách camera có sẵn từ cấu hình + detect USB camera
        Returns:
            list: Danh sách camera có sẵn
        """
        try:
            available_cameras = []
            added_sources = set()  # Để tránh duplicate

            # Detect tất cả USB camera
            detected_usb = self.detect_usb_cameras()
            for cam in detected_usb:
                available_cameras.append(cam)
                added_sources.add(cam['source'])

            # Thêm camera từ external_cameras (nếu chưa được detect)
            for name, source in self.config['external_cameras'].items():
                if source not in added_sources:
                    camera_type = 'RTSP' if str(source).startswith('rtsp://') else 'HTTP' if str(source).startswith('http://') else 'USB'
                    available_cameras.append({
                        'name': name,
                        'source': source,
                        'type': camera_type,
                        'description': f'Camera {camera_type} - {name}'
                    })
                    added_sources.add(source)

            # Thêm camera từ user_cameras nếu có
            if 'user_cameras' in self.config:
                for name, camera_info in self.config['user_cameras'].items():
                    if camera_info.get('enabled', True) and camera_info['source'] not in added_sources:
                        camera_type = 'RTSP' if str(camera_info['source']).startswith('rtsp://') else 'HTTP' if str(camera_info['source']).startswith('http://') else 'USB'
                        available_cameras.append({
                            'name': name,
                            'source': camera_info['source'],
                            'type': camera_type,
                            'description': camera_info.get('description', f'Camera {camera_type} - {name}'),
                            'enabled': camera_info.get('enabled', True)
                        })
                        added_sources.add(camera_info['source'])

            return available_cameras

        except Exception as e:
            pr(f"Lỗi khi lấy danh sách camera: {str(e)}")
            return []
    
    def connect_camera(self, camera_name, camera_source=None):
        """
        Kết nối đến camera
        Args:
            camera_name (str): Tên camera
            camera_source: Nguồn camera (USB index, RTSP URL, HTTP URL)
        Returns:
            cv2.VideoCapture hoặc None nếu lỗi
        """
        try:
            # Nếu camera đã kết nối, ngắt kết nối trước
            if camera_name in self.active_cameras:
                self.disconnect_camera(camera_name)
            
            # Xác định nguồn camera
            if camera_source is None:
                # Tìm trong cấu hình
                if camera_name == 'default_camera':
                    camera_source = self.config['default_camera']
                elif camera_name in self.config['external_cameras']:
                    camera_source = self.config['external_cameras'][camera_name]
                elif 'user_cameras' in self.config and camera_name in self.config['user_cameras']:
                    camera_source = self.config['user_cameras'][camera_name]['source']
                else:
                    pr(f"Không tìm thấy cấu hình cho camera: {camera_name}")
                    return None
            
            # Tạo VideoCapture
            cap = cv2.VideoCapture(camera_source)
            
            # Thiết lập các thông số camera
            settings = self.config.get('camera_settings', {})
            if settings:
                cap.set(cv2.CAP_PROP_FRAME_WIDTH, settings.get('width', 640))
                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, settings.get('height', 480))
                cap.set(cv2.CAP_PROP_FPS, settings.get('fps', 15))
                cap.set(cv2.CAP_PROP_BUFFERSIZE, settings.get('buffer_size', 1))
            
            # Thiết lập RTSP settings nếu là RTSP camera
            if str(camera_source).startswith('rtsp://'):
                rtsp_settings = self.config.get('rtsp_settings', {})
                if rtsp_settings.get('transport') == 'tcp':
                    cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc('H', '2', '6', '4'))
            
            # Kiểm tra kết nối
            if not cap.isOpened():
                pr(f"Không thể kết nối camera {camera_name} với nguồn {camera_source}")
                return None
            
            # Test đọc frame
            ret, frame = cap.read()
            if not ret:
                pr(f"Không thể đọc frame từ camera {camera_name}")
                cap.release()
                return None
            
            # Lưu thông tin camera
            self.active_cameras[camera_name] = {
                'capture': cap,
                'source': camera_source,
                'connected_at': datetime.now(),
                'status': 'connected',
                'frame_count': 0,
                'last_frame_time': datetime.now()
            }
            
            # Tạo lock cho camera
            self.camera_locks[camera_name] = threading.Lock()
            
            pr(f"Đã kết nối thành công camera {camera_name} với nguồn {camera_source}")
            return cap
            
        except Exception as e:
            pr(f"Lỗi khi kết nối camera {camera_name}: {str(e)}")
            return None
    
    def disconnect_camera(self, camera_name):
        """
        Ngắt kết nối camera
        Args:
            camera_name (str): Tên camera
        Returns:
            bool: True nếu thành công
        """
        try:
            if camera_name not in self.active_cameras:
                pr(f"Camera {camera_name} không tồn tại hoặc chưa kết nối")
                return False
            
            # Lấy thông tin camera
            camera_info = self.active_cameras[camera_name]
            cap = camera_info['capture']
            
            # Giải phóng camera
            if cap and cap.isOpened():
                cap.release()
            
            # Xóa khỏi danh sách active
            del self.active_cameras[camera_name]
            
            # Xóa lock
            if camera_name in self.camera_locks:
                del self.camera_locks[camera_name]
            
            # Xóa thread nếu có
            if camera_name in self.camera_threads:
                del self.camera_threads[camera_name]
            
            pr(f"Đã ngắt kết nối camera {camera_name}")
            return True
            
        except Exception as e:
            pr(f"Lỗi khi ngắt kết nối camera {camera_name}: {str(e)}")
            return False
    
    def get_camera_info(self, camera_name):
        """
        Lấy thông tin camera
        Args:
            camera_name (str): Tên camera
        Returns:
            dict: Thông tin camera hoặc None
        """
        try:
            if camera_name not in self.active_cameras:
                return None
            
            camera_info = self.active_cameras[camera_name].copy()
            # Xóa capture object để tránh lỗi serialization
            if 'capture' in camera_info:
                del camera_info['capture']
            
            # Thêm thông tin bổ sung
            camera_info['name'] = camera_name
            camera_info['uptime'] = str(datetime.now() - camera_info['connected_at'])
            
            return camera_info
            
        except Exception as e:
            pr(f"Lỗi khi lấy thông tin camera {camera_name}: {str(e)}")
            return None
    
    def get_frame(self, camera_name):
        """
        Lấy frame từ camera
        Args:
            camera_name (str): Tên camera
        Returns:
            tuple: (success, frame)
        """
        try:
            if camera_name not in self.active_cameras:
                return False, None
            
            camera_info = self.active_cameras[camera_name]
            cap = camera_info['capture']
            
            # Sử dụng lock để đảm bảo thread-safe
            with self.camera_locks[camera_name]:
                ret, frame = cap.read()
                
                if ret:
                    # Cập nhật thống kê
                    camera_info['frame_count'] += 1
                    camera_info['last_frame_time'] = datetime.now()
                    camera_info['status'] = 'active'
                else:
                    camera_info['status'] = 'error'
                    pr(f"Không thể đọc frame từ camera {camera_name}")
                
                return ret, frame
                
        except Exception as e:
            pr(f"Lỗi khi lấy frame từ camera {camera_name}: {str(e)}")
            return False, None
    
    def disconnect_all(self):
        """Ngắt kết nối tất cả camera"""
        try:
            camera_names = list(self.active_cameras.keys())
            for camera_name in camera_names:
                self.disconnect_camera(camera_name)
            pr("Đã ngắt kết nối tất cả camera")
            return True
        except Exception as e:
            pr(f"Lỗi khi ngắt kết nối tất cả camera: {str(e)}")
            return False

# Tạo instance global
camera_manager = CameraManager()
