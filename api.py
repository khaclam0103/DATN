from flask import Flask, request, jsonify, render_template, send_from_directory, redirect, url_for, session, Response
from flask_cors import CORS
import base64
import cv2
import numpy as np
import threading
import time
import torch
from face_detection.scrfd.detector import SCRFD
from face_recognition.arcface.model import iresnet_inference
from face_recognition.arcface.utils import compare_encodings, read_features
from face_alignment.alignment import norm_crop
import mysql.connector
from datetime import datetime
import os
import shutil
from torchvision import transforms
from add_persons import add_persons
from db_config import DB_CONFIG, JWT_CONFIG, FACE_RECOGNITION_CONFIG, API_CONFIG, CAMERA_CONFIG
from camera_manager import camera_manager
from permissions import (
    has_permission, check_permission, get_user_permissions,
    get_role_permissions, PERMISSIONS, ROLES,
    format_permissions_for_ui, get_all_permissions_grouped
)
from menu_api import register_menu_routes

app = Flask(__name__,
           template_folder='templates',
           static_folder='static',
           static_url_path='/static')
CORS(app, origins=['http://localhost:5001', 'http://127.0.0.1:5001'],
     supports_credentials=True,
     allow_headers=['Content-Type', 'Authorization'],
     methods=['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'])

# Cấu hình session
app.config['SECRET_KEY'] = 'your-secret-key-here-change-in-production'
app.config['SESSION_TYPE'] = 'filesystem'

# Khởi tạo các biến global
device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

# Face detector
detector = SCRFD(model_file="face_detection/scrfd/weights/scrfd_2.5g_bnkps.onnx")

# Face recognizer
recognizer = iresnet_inference(
    model_name="r100",
    path="face_recognition/arcface/weights/arcface_r100.pth",
    device=device
)

# Load features
print("\nĐang tải dữ liệu nhận diện...")
features = None
try:
    features = read_features(feature_path="./datasets/face_features/feature")
    if features is not None:
        images_names, images_embs = features
        print(f"✓ Đã tải dữ liệu: {len(images_names)} mẫu")
except Exception as e:
    print(f"! Lỗi khi tải dữ liệu: {str(e)}")

def connect_database():
    """Kết nối đến cơ sở dữ liệu"""
    try:
        connection = mysql.connector.connect(**DB_CONFIG)
        return connection
    except mysql.connector.Error as error:
        print(f"Lỗi kết nối database: {error}")
        return None



def get_person_name(connection, folder_name):
    """Lấy tên sinh viên từ database dựa vào folder name (student_code)"""
    try:
        cursor = connection.cursor(dictionary=True)

        # Làm sạch folder_name (loại bỏ khoảng trắng, ký tự đặc biệt)
        clean_folder_name = str(folder_name).strip()

        print(f"🔍 Tìm kiếm sinh viên với mã: '{clean_folder_name}' (độ dài: {len(clean_folder_name)})")

        # Thử tìm chính xác trước
        sql = """SELECT full_name, birth_date, student_code, room_number, class_name
                FROM students
                WHERE student_code = %s AND status = 1"""
        cursor.execute(sql, (clean_folder_name,))
        result = cursor.fetchone()

        # Nếu không tìm thấy, thử tìm với LIKE
        if not result:
            print(f"🔍 Không tìm thấy chính xác, thử tìm với LIKE...")
            sql_like = """SELECT full_name, birth_date, student_code, room_number, class_name
                         FROM students
                         WHERE student_code LIKE %s AND status = 1"""
            cursor.execute(sql_like, (f"%{clean_folder_name}%",))
            result = cursor.fetchone()

        # Debug: Hiển thị tất cả sinh viên có status = 1
        if not result:
            print(f"🔍 Debug: Tất cả sinh viên hoạt động trong database:")
            debug_sql = """SELECT student_code, full_name FROM students WHERE status = 1 LIMIT 10"""
            cursor.execute(debug_sql)
            debug_results = cursor.fetchall()
            for debug_student in debug_results:
                print(f"  - '{debug_student['student_code']}': {debug_student['full_name']}")

        cursor.close()

        if result:
            print(f"✅ Tìm thấy sinh viên: {result}")
            if result['birth_date']:
                birthday = result['birth_date'].strftime("%d/%m/%Y")
                return {
                    'name': f"{result['full_name']} ({birthday})",
                    'student_code': result['student_code'],
                    'room_number': result['room_number'] or 'N/A',
                    'class_name': result['class_name'] or 'N/A',
                    'birth_date': birthday
                }
            else:
                return {
                    'name': result['full_name'] or 'N/A',
                    'student_code': result['student_code'],
                    'room_number': result['room_number'] or 'N/A',
                    'class_name': result['class_name'] or 'N/A',
                    'birth_date': None
                }
        else:
            print(f"❌ Không tìm thấy sinh viên với mã: '{clean_folder_name}'")
            return None
    except mysql.connector.Error as error:
        print(f"❌ Lỗi truy vấn database: {error}")
        return None

def process_frame(frame):
    """Xử lý frame và trả về kết quả nhận diện"""
    try:
        # Phát hiện khuôn mặt
        bboxes, landmarks = detector.detect(frame)

        results = []
        if bboxes is not None and len(bboxes) > 0:
            for i, (bbox, landmark) in enumerate(zip(bboxes, landmarks)):
                try:
                    # Căn chỉnh khuôn mặt
                    face_aligned = norm_crop(frame, landmark)

                    # Chuyển đổi từ BGR sang RGB
                    face_aligned = cv2.cvtColor(face_aligned, cv2.COLOR_BGR2RGB)

                    # Chuyển đổi từ HWC sang CHW
                    face_aligned = face_aligned.transpose(2, 0, 1)

                    # Trích xuất đặc trưng
                    face_tensor = torch.from_numpy(face_aligned).float()
                    face_tensor = face_tensor.to(device)
                    face_tensor = face_tensor.unsqueeze(0)  # Thêm batch dimension

                    # Chuẩn hóa ảnh
                    face_tensor = (face_tensor - 127.5) / 128.0

                    # Thêm detach() trước khi chuyển sang numpy
                    embedding = recognizer(face_tensor).detach().cpu().numpy()

                    # So sánh với database
                    if features is not None:
                        score, idx = compare_encodings(embedding, images_embs)
                        folder_name = images_names[idx]
                        score = float(score[0])  # Chuyển score từ array sang float

                        # Chỉ thêm kết quả nếu score >= ngưỡng cấu hình
                        if score >= FACE_RECOGNITION_CONFIG['min_score_threshold']:
                            connection = connect_database()
                            if connection:
                                try:
                                    # folder_name chính là student_code - kiểm tra trong database
                                    print(f"🔍 Nhận diện được mã: {folder_name} với score: {score:.2f}")
                                    student_info = get_person_name(connection, folder_name)

                                    if student_info:
                                        # Tìm thấy sinh viên trong database
                                        print(f"✅ Hiển thị thông tin sinh viên: {student_info['name']}")
                                        results.append({
                                            "bbox": bbox.tolist(),
                                            "score": score,
                                            "name": student_info['name'],
                                            "student_code": student_info['student_code'],
                                            "room_number": student_info['room_number'],
                                            "class_name": student_info['class_name'],
                                            "birth_date": student_info['birth_date'],
                                            "folder_name": folder_name,
                                            "found_in_db": True
                                        })
                                    else:
                                        # Không tìm thấy trong DB - hiển thị thông tin cơ bản
                                        print(f"❌ Không tìm thấy sinh viên {folder_name} trong database")
                                        results.append({
                                            "bbox": bbox.tolist(),
                                            "score": score,
                                            "name": f"Unknown ({folder_name})",
                                            "student_code": folder_name,
                                            "room_number": "Chưa có thông tin",
                                            "class_name": "Chưa có thông tin",
                                            "birth_date": None,
                                            "folder_name": folder_name,
                                            "found_in_db": False
                                        })
                                finally:
                                    connection.close()
                            else:
                                # Lỗi kết nối database
                                print(f"❌ Lỗi kết nối database khi kiểm tra sinh viên {folder_name}")
                                results.append({
                                    "bbox": bbox.tolist(),
                                    "score": score,
                                    "name": f"DB Error ({folder_name})",
                                    "student_code": folder_name,
                                    "room_number": "Lỗi database",
                                    "class_name": "Lỗi database",
                                    "birth_date": None,
                                    "folder_name": folder_name,
                                    "found_in_db": False
                                })

                except Exception as e:
                    continue

        return results

    except Exception as e:
        return []

@app.route('/api/recognize', methods=['POST'])
def recognize():
    try:
        # Hỗ trợ cả JSON (base64) và FormData (file upload)
        if request.content_type and 'multipart/form-data' in request.content_type:
            # FormData từ trang công khai
            if 'image' not in request.files:
                return jsonify({
                    "success": False,
                    "error": "Không có file ảnh"
                })

            file = request.files['image']
            file_bytes = file.read()
            nparr = np.frombuffer(file_bytes, np.uint8)
            frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        else:
            # JSON base64 từ dashboard
            data = request.json
            frame_b64 = data['frame'].split(',')[1]
            frame_data = base64.b64decode(frame_b64)
            nparr = np.frombuffer(frame_data, np.uint8)
            frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

        # Kiểm tra frame
        if frame is None:
            return jsonify({
                "success": False,
                "error": "Không thể đọc frame"
            })

        # Xử lý nhận diện
        results = process_frame(frame)

        # Phát hiện khuôn mặt trong frame
        bboxes, landmarks = detector.detect(frame)
        faces_detected = len(bboxes) if bboxes is not None else 0

        # Kiểm tra kết quả phát hiện khuôn mặt
        if results:
            # Tự động ghi nhận ra vào nếu có kết quả nhận diện
            # Kiểm tra xem request có data không (JSON) hay FormData
            auto_log_access = False
            access_type = 1  # Mặc định: Vào

            if request.content_type and 'application/json' in request.content_type:
                data = request.json
                auto_log_access = data.get('auto_log_access', False)
                access_type = data.get('access_type', 1)

            if auto_log_access and results:
                for result in results:
                    if result.get('student_code') and result.get('score', 0) >= FACE_RECOGNITION_CONFIG['auto_log_threshold']:  # Chỉ log nếu score cao
                        try:
                            # Ghi nhận ra vào tự động với logic thông minh
                            connection = connect_database()
                            if connection:
                                try:
                                    cursor = connection.cursor(dictionary=True)

                                    # Kiểm tra sinh viên tồn tại
                                    student_query = "SELECT id FROM students WHERE student_code = %s AND status = 1"
                                    cursor.execute(student_query, (result['student_code'],))
                                    student = cursor.fetchone()

                                    if student:
                                        current_time = int(datetime.now().timestamp())

                                        # **LOGIC THÔNG MINH: Kiểm tra trạng thái vào/ra gần nhất**
                                        last_access_query = """
                                            SELECT access_type, access_time
                                            FROM attendance_access_logs
                                            WHERE student_code = %s
                                            ORDER BY access_time DESC
                                            LIMIT 1
                                        """
                                        cursor.execute(last_access_query, (result['student_code'],))
                                        last_access = cursor.fetchone()

                                        # Xác định access_type dựa trên lần cuối
                                        if last_access:
                                            # Nếu lần cuối là "Vào" (1) → Lần này là "Ra" (2)
                                            # Nếu lần cuối là "Ra" (2) → Lần này là "Vào" (1)
                                            smart_access_type = 2 if last_access['access_type'] == 1 else 1
                                            action_text = "ra khỏi" if smart_access_type == 2 else "vào"
                                        else:
                                            # Lần đầu tiên → Mặc định là "Vào"
                                            smart_access_type = 1
                                            action_text = "vào"

                                        # Ghi log với access_type thông minh
                                        insert_query = """
                                            INSERT INTO attendance_access_logs
                                            (student_id, student_code, access_type, access_time, gate_location,
                                             verification_method, device_id, device_name, ip_address,
                                             recognition_rate, notes, status, created_time)
                                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                                        """

                                        values = (
                                            student['id'],
                                            result['student_code'],
                                            smart_access_type,  # Sử dụng access_type thông minh
                                            current_time,
                                            data.get('gate_location', 'Cổng chính'),
                                            'Nhận diện khuôn mặt',
                                            data.get('device_id', 'FACE_RECOGNITION_CAM'),
                                            data.get('device_name', 'Camera nhận diện khuôn mặt'),
                                            request.remote_addr,
                                            result['score'] * 100,  # Convert to percentage
                                            f"Nhận diện tự động - {action_text} KTX - Score: {result['score']:.2f}",
                                            1,
                                            current_time
                                        )

                                        cursor.execute(insert_query, values)
                                        connection.commit()

                                        result['access_logged'] = True
                                        result['log_id'] = cursor.lastrowid
                                        result['access_type'] = smart_access_type
                                        result['action_text'] = action_text

                                finally:
                                    cursor.close()
                                    connection.close()

                        except Exception as e:
                            result['access_logged'] = False

        # Tạo thông báo dựa trên kết quả
        message = ""
        if faces_detected == 0:
            message = "Không phát hiện khuôn mặt nào trong frame"
        elif len(results) == 0 and faces_detected > 0:
            message = f"Phát hiện {faces_detected} khuôn mặt nhưng không nhận diện được (score thấp hoặc không có trong database)"
        elif len(results) > 0:
            message = f"Nhận diện thành công {len(results)} khuôn mặt"

        return jsonify({
            "success": True,
            "results": results,
            "faces_detected": faces_detected,
            "recognized_faces": len(results),
            "message": message,
            "frame_size": {
                "width": frame.shape[1],
                "height": frame.shape[0],
                "channels": frame.shape[2]
            }
        })

    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        })



# ===== CAMERA MANAGEMENT APIs =====

@app.route('/api/cameras/available', methods=['GET'])
def get_available_cameras():
    """Lấy danh sách camera từ database"""
    try:
        conn = mysql.connector.connect(**DB_CONFIG)
        cursor = conn.cursor(dictionary=True)

        # Lấy danh sách camera từ database
        cursor.execute("""
            SELECT id, name, label, type, source, description, enabled, is_default,
                   resolution_width, resolution_height, fps, test_status
            FROM attendance_cameras
            WHERE enabled = 1
            ORDER BY is_default DESC, id ASC
        """)

        cameras = cursor.fetchall()
        cursor.close()
        conn.close()

        return jsonify({
            "success": True,
            "cameras": cameras,
            "total": len(cameras)
        })
    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        })

@app.route('/api/cameras/connect', methods=['POST'])
def connect_camera():
    """Kết nối camera"""
    try:
        data = request.get_json()
        camera_name = data.get('camera_name')
        camera_source = data.get('camera_source')

        if not camera_name:
            return jsonify({
                "success": False,
                "error": "Tên camera là bắt buộc"
            })

        cap = camera_manager.connect_camera(camera_name, camera_source)

        if cap:
            camera_info = camera_manager.get_camera_info(camera_name)
            return jsonify({
                "success": True,
                "message": f"Đã kết nối camera {camera_name}",
                "camera_info": camera_info
            })
        else:
            return jsonify({
                "success": False,
                "error": f"Không thể kết nối camera {camera_name}"
            })

    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        })

@app.route('/api/cameras/disconnect', methods=['POST'])
def disconnect_camera():
    """Ngắt kết nối camera"""
    try:
        data = request.get_json()
        camera_name = data.get('camera_name')

        if not camera_name:
            return jsonify({
                "success": False,
                "error": "Tên camera là bắt buộc"
            })

        success = camera_manager.disconnect_camera(camera_name)

        if success:
            return jsonify({
                "success": True,
                "message": f"Đã ngắt kết nối camera {camera_name}"
            })
        else:
            return jsonify({
                "success": False,
                "error": f"Không thể ngắt kết nối camera {camera_name}"
            })

    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        })

@app.route('/api/cameras/active', methods=['GET'])
def get_active_cameras():
    """Lấy danh sách camera đang hoạt động"""
    try:
        active_cameras = []
        for camera_name in camera_manager.active_cameras:
            camera_info = camera_manager.get_camera_info(camera_name)
            if camera_info:
                active_cameras.append(camera_info)

        return jsonify({
            "success": True,
            "cameras": active_cameras,
            "total": len(active_cameras)
        })
    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        })

@app.route('/api/cameras/user/add', methods=['POST'])
def add_user_camera():
    """Thêm camera người dùng mới"""
    try:
        data = request.get_json()
        camera_name = data.get('camera_name')
        camera_source = data.get('camera_source')
        description = data.get('description', '')
        enabled = data.get('enabled', True)

        if not camera_name or not camera_source:
            return jsonify({
                "success": False,
                "error": "Tên camera và nguồn camera là bắt buộc"
            })

        # Kiểm tra camera đã tồn tại chưa
        available_cameras = camera_manager.list_available_cameras()
        for cam in available_cameras:
            if cam['name'] == camera_name:
                return jsonify({
                    "success": False,
                    "error": f"Camera {camera_name} đã tồn tại"
                })

        # Thêm vào cấu hình (trong thực tế cần lưu vào file config hoặc database)
        if 'user_cameras' not in CAMERA_CONFIG:
            CAMERA_CONFIG['user_cameras'] = {}

        CAMERA_CONFIG['user_cameras'][camera_name] = {
            'source': camera_source,
            'description': description,
            'enabled': enabled
        }

        return jsonify({
            "success": True,
            "message": f"Đã thêm camera {camera_name} thành công",
            "camera": {
                "name": camera_name,
                "source": camera_source,
                "description": description,
                "enabled": enabled
            }
        })

    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        })

@app.route('/api/cameras/user/update', methods=['POST'])
def update_user_camera():
    """Sửa camera người dùng"""
    try:
        data = request.get_json()
        camera_name = data.get('camera_name')
        new_name = data.get('new_name', camera_name)
        camera_source = data.get('camera_source')
        description = data.get('description', '')
        enabled = data.get('enabled', True)

        if not camera_name or not camera_source:
            return jsonify({
                "success": False,
                "error": "Tên camera và nguồn camera là bắt buộc"
            })

        # Kiểm tra camera tồn tại
        if 'user_cameras' not in CAMERA_CONFIG or camera_name not in CAMERA_CONFIG['user_cameras']:
            return jsonify({
                "success": False,
                "error": f"Không tìm thấy camera {camera_name}"
            })

        # Ngắt kết nối nếu đang hoạt động
        if camera_name in camera_manager.active_cameras:
            camera_manager.disconnect_camera(camera_name)

        # Cập nhật cấu hình
        CAMERA_CONFIG['user_cameras'][new_name] = {
            'source': camera_source,
            'description': description,
            'enabled': enabled
        }

        # Nếu tên thay đổi, xóa tên cũ
        if new_name != camera_name:
            del CAMERA_CONFIG['user_cameras'][camera_name]

        return jsonify({
            "success": True,
            "message": f"Đã cập nhật camera thành công",
            "camera": {
                "name": new_name,
                "source": camera_source,
                "description": description,
                "enabled": enabled
            }
        })

    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        })

@app.route('/api/cameras/user/remove', methods=['POST'])
def remove_user_camera():
    """Xóa camera người dùng"""
    try:
        data = request.get_json()
        camera_name = data.get('camera_name')

        if not camera_name:
            return jsonify({
                "success": False,
                "error": "Tên camera là bắt buộc"
            })

        # Ngắt kết nối nếu đang hoạt động
        if camera_name in camera_manager.active_cameras:
            camera_manager.disconnect_camera(camera_name)

        # Xóa khỏi cấu hình
        if 'user_cameras' in CAMERA_CONFIG and camera_name in CAMERA_CONFIG['user_cameras']:
            del CAMERA_CONFIG['user_cameras'][camera_name]

            return jsonify({
                "success": True,
                "message": f"Đã xóa camera {camera_name} thành công"
            })
        else:
            return jsonify({
                "success": False,
                "error": f"Không tìm thấy camera {camera_name}"
            })

    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        })

@app.route('/api/cameras/test', methods=['POST'])
def test_camera_connection():
    """Test kết nối camera"""
    try:
        data = request.get_json()
        camera_source = data.get('camera_source')

        if not camera_source:
            return jsonify({
                "success": False,
                "error": "Nguồn camera là bắt buộc"
            })

        # Test kết nối
        import cv2
        cap = cv2.VideoCapture(camera_source)

        if not cap.isOpened():
            return jsonify({
                "success": False,
                "error": "Không thể kết nối đến camera"
            })

        # Test đọc frame
        ret, frame = cap.read()
        cap.release()

        if not ret:
            return jsonify({
                "success": False,
                "error": "Không thể đọc frame từ camera"
            })

        return jsonify({
            "success": True,
            "message": "Kết nối camera thành công",
            "frame_size": f"{frame.shape[1]}x{frame.shape[0]}" if frame is not None else "Unknown"
        })

    except Exception as e:
        return jsonify({
            "success": False,
            "error": f"Lỗi test camera: {str(e)}"
        })

@app.route('/api/cameras/default', methods=['GET'])
def get_default_camera():
    """Lấy camera mặc định cho điểm danh"""
    try:
        # Tìm camera được kích hoạt đầu tiên trong user_cameras
        if 'user_cameras' in CAMERA_CONFIG:
            for name, camera_info in CAMERA_CONFIG['user_cameras'].items():
                if camera_info.get('enabled', True):
                    camera_type = 'RTSP' if str(camera_info['source']).startswith('rtsp://') else 'HTTP' if str(camera_info['source']).startswith('http://') else 'USB'
                    return jsonify({
                        "success": True,
                        "camera": {
                            "name": name,
                            "source": camera_info['source'],
                            "type": camera_type,
                            "description": camera_info.get('description', f'Camera {camera_type}'),
                            "use_ip_camera": camera_type in ['RTSP', 'HTTP']
                        }
                    })

        # Nếu không có user_cameras được kích hoạt, sử dụng camera mặc định
        return jsonify({
            "success": True,
            "camera": {
                "name": "default_camera",
                "source": CAMERA_CONFIG['default_camera'],
                "type": "USB",
                "description": "Camera USB mặc định",
                "use_ip_camera": False
            }
        })

    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        })

@app.route('/api/cameras/stream/<camera_name>')
def camera_stream(camera_name):
    """Stream video từ camera IP/RTSP"""
    try:
        def generate_frames():
            # Kết nối camera
            cap = camera_manager.connect_camera(camera_name)
            if cap is None:
                return

            try:
                while True:
                    ret, frame = camera_manager.get_frame(camera_name)
                    if not ret:
                        break

                    # Encode frame thành JPEG
                    ret, buffer = cv2.imencode('.jpg', frame)
                    if not ret:
                        continue

                    frame_bytes = buffer.tobytes()

                    # Trả về frame theo định dạng multipart
                    yield (b'--frame\r\n'
                           b'Content-Type: image/jpeg\r\n\r\n' + frame_bytes + b'\r\n')

            except Exception as e:
                print(f"Lỗi stream camera {camera_name}: {str(e)}")
            finally:
                camera_manager.disconnect_camera(camera_name)

        return Response(generate_frames(),
                       mimetype='multipart/x-mixed-replace; boundary=frame')

    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        }), 500

# Route mặc định cho trang chủ đã được di chuyển xuống dưới

def save_face_images(student_code, images_base64):
    """Lưu ảnh khuôn mặt của sinh viên"""
    try:
        # Tạo thư mục cho sinh viên
        student_dir = f"./datasets/new_persons/{student_code}"
        os.makedirs(student_dir, exist_ok=True)

        # Lưu từng ảnh
        for i, image_base64 in enumerate(images_base64):
            # Loại bỏ header data URL nếu có
            if ',' in image_base64:
                image_base64 = image_base64.split(',')[1]

            # Decode base64
            image_data = base64.b64decode(image_base64)

            # Lưu file
            image_path = os.path.join(student_dir, f"{student_code}_{i+1:03d}.jpg")
            with open(image_path, 'wb') as f:
                f.write(image_data)

        return True

    except Exception as e:
        return False

def delete_face_images(student_code):
    """
    Xóa ảnh khuôn mặt của sinh viên và cập nhật file feature.npz

    Args:
        student_code: Mã sinh viên cần xóa

    Returns:
        bool: True nếu thành công, False nếu có lỗi
    """
    try:
        # Xóa trong thư mục new_persons
        student_dir = f"./datasets/new_persons/{student_code}"
        if os.path.exists(student_dir):
            shutil.rmtree(student_dir)
            print(f"✓ Đã xóa thư mục: {student_dir}")

        # Xóa trong thư mục data
        data_dir = f"./datasets/data/{student_code}"
        if os.path.exists(data_dir):
            shutil.rmtree(data_dir)
            print(f"✓ Đã xóa thư mục: {data_dir}")

        # Xóa trong thư mục backup
        backup_dir = f"./datasets/backup/{student_code}"
        if os.path.exists(backup_dir):
            shutil.rmtree(backup_dir)
            print(f"✓ Đã xóa thư mục: {backup_dir}")

        # Cập nhật file feature.npz - loại bỏ features của sinh viên này
        features_path = "./datasets/face_features/feature"
        if os.path.exists(features_path + ".npz"):
            try:
                # Đọc features hiện tại
                data = np.load(features_path + ".npz", allow_pickle=True)
                images_names = data["images_name"]
                images_embs = data["images_emb"]

                # Lọc bỏ các features của sinh viên bị xóa
                mask = images_names != student_code
                new_images_names = images_names[mask]
                new_images_embs = images_embs[mask]

                # Lưu lại file features đã cập nhật
                if len(new_images_names) > 0:
                    np.savez_compressed(features_path,
                                      images_name=new_images_names,
                                      images_emb=new_images_embs)
                    print(f"✓ Đã cập nhật file feature.npz (còn {len(new_images_names)} mẫu)")
                else:
                    # Nếu không còn features nào, xóa file
                    os.remove(features_path + ".npz")
                    print("✓ Đã xóa file feature.npz (không còn dữ liệu)")

                # Reload features vào bộ nhớ
                global features
                if len(new_images_names) > 0:
                    features = (new_images_names, new_images_embs)
                else:
                    features = None

            except Exception as e:
                print(f"! Lỗi khi cập nhật feature.npz: {str(e)}")
                # Không return False vì đã xóa được thư mục ảnh

        return True

    except Exception as e:
        print(f"! Lỗi khi xóa ảnh sinh viên: {str(e)}")
        return False

def get_feature(face_image):
    """
    Extract facial features from an image using the face recognition model.
    """
    try:
        # Chuyển đổi sang RGB
        face_image = cv2.cvtColor(face_image, cv2.COLOR_BGR2RGB)

        # Định nghĩa các bước tiền xử lý
        face_preprocess = transforms.Compose([
            transforms.ToTensor(),
            transforms.Resize((112, 112)),
            transforms.Normalize(mean=[0.5, 0.5, 0.5], std=[0.5, 0.5, 0.5])
        ])

        # Áp dụng tiền xử lý
        face_tensor = face_preprocess(face_image).unsqueeze(0).to(device)

        # Trích xuất đặc trưng
        with torch.no_grad():
            emb = recognizer(face_tensor)[0].cpu().numpy()

        # Chuẩn hóa vector đặc trưng
        emb = emb / np.linalg.norm(emb)
        return emb

    except Exception as e:
        return None

def process_training(progress_callback=None):
    """
    Hàm xử lý training bằng cách gọi hàm add_persons từ file add_persons.py

    Args:
        progress_callback: Hàm callback để báo cáo tiến trình (nhận dict với keys: step, total_steps, message, percent)
    """
    try:
        backup_dir = "./datasets/backup"
        add_persons_dir = "./datasets/new_persons"
        faces_save_dir = "./datasets/data/"
        features_path = "./datasets/face_features/feature"

        # Đảm bảo các thư mục tồn tại
        os.makedirs(backup_dir, exist_ok=True)
        os.makedirs(add_persons_dir, exist_ok=True)
        os.makedirs(faces_save_dir, exist_ok=True)
        os.makedirs(os.path.dirname(features_path), exist_ok=True)

        # Kiểm tra xem có dữ liệu để training không
        if not os.path.exists(add_persons_dir) or not os.listdir(add_persons_dir):
            return False, "Không có dữ liệu để training. Vui lòng thêm ảnh vào thư mục datasets/new_persons"

        # Đếm số lượng người và ảnh cần xử lý
        total_persons = len([d for d in os.listdir(add_persons_dir) if os.path.isdir(os.path.join(add_persons_dir, d))])
        total_images = 0
        for person_dir in os.listdir(add_persons_dir):
            person_path = os.path.join(add_persons_dir, person_dir)
            if os.path.isdir(person_path):
                total_images += len([f for f in os.listdir(person_path) if f.lower().endswith(('.jpg', '.jpeg', '.png'))])

        if progress_callback:
            progress_callback({
                'step': 1,
                'total_steps': 5,
                'message': f'Bắt đầu training {total_persons} người với {total_images} ảnh...',
                'percent': 0
            })

        # Gọi hàm add_persons từ file add_persons.py với callback
        add_persons(
            backup_dir=backup_dir,
            add_persons_dir=add_persons_dir,
            faces_save_dir=faces_save_dir,
            features_path=features_path,
            reset_cache=True,  # Reset cache để đảm bảo xử lý lại toàn bộ dữ liệu
            progress_callback=progress_callback
        )

        if progress_callback:
            progress_callback({
                'step': 5,
                'total_steps': 5,
                'message': 'Training hoàn thành!',
                'percent': 100
            })

        return True, "Training thành công! Đã xử lý và cập nhật dữ liệu nhận diện khuôn mặt."

    except Exception as e:
        return False, f"Lỗi trong quá trình training: {str(e)}"

@app.route('/api/training', methods=['POST'])
def training():
    """
    API endpoint để xử lý yêu cầu training
    """
    try:
        success, message = process_training()

        if success:
            # Cập nhật is_trained = 1 cho tất cả sinh viên
            try:
                connection = mysql.connector.connect(**DB_CONFIG)
                cursor = connection.cursor()

                # Lấy danh sách tất cả sinh viên có ảnh
                add_persons_dir = "./datasets/new_persons"
                if os.path.exists(add_persons_dir):
                    trained_students = [d for d in os.listdir(add_persons_dir) if os.path.isdir(os.path.join(add_persons_dir, d))]

                    for student_code in trained_students:
                        update_query = "UPDATE students SET is_trained = 1 WHERE student_code = %s"
                        cursor.execute(update_query, (student_code,))

                    connection.commit()
                    print(f"✓ Đã cập nhật is_trained = 1 cho {len(trained_students)} sinh viên")

                cursor.close()
                connection.close()
            except Exception as e:
                print(f"! Lỗi khi cập nhật is_trained: {str(e)}")

            # Reload features sau khi training thành công
            global features
            try:
                features = read_features(feature_path="./datasets/face_features/feature")
                if features is not None:
                    images_names, images_embs = features
                    print(f"✓ Đã reload features: {len(images_names)} mẫu")
                else:
                    print("! Không có features để reload")
            except Exception as e:
                print(f"! Lỗi khi reload features: {str(e)}")

            return jsonify({
                "success": True,
                "message": message
            })
        else:
            return jsonify({
                "success": False,
                "error": message
            })
    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        })

def process_training_individual(student_code, progress_callback=None):
    """
    Hàm xử lý training cho một sinh viên cụ thể
    """
    try:
        import sys
        import os

        # Thêm thư mục gốc vào sys.path để import add_persons
        current_dir = os.path.dirname(os.path.abspath(__file__))
        if current_dir not in sys.path:
            sys.path.append(current_dir)

        from add_persons import add_persons

        # Gọi hàm add_persons với student_code cụ thể
        result = add_persons(specific_student=student_code, progress_callback=progress_callback)

        if result:
            return True, f"Training thành công cho sinh viên {student_code}!"
        else:
            return False, f"Training thất bại cho sinh viên {student_code}"

    except Exception as e:
        return False, f"Lỗi trong quá trình training sinh viên {student_code}: {str(e)}"

@app.route('/api/students/<student_code>/training', methods=['POST'])
def training_individual_student(student_code):
    """
    API endpoint để training riêng cho một sinh viên
    """
    try:
        # Kiểm tra sinh viên tồn tại
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra sinh viên
            check_query = "SELECT student_code, full_name FROM students WHERE student_code = %s AND status = 1"
            cursor.execute(check_query, (student_code,))
            student = cursor.fetchone()

            if not student:
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy sinh viên'
                }), 404

            # Kiểm tra thư mục ảnh của sinh viên
            student_folder = f"./datasets/new_persons/{student_code}"
            if not os.path.exists(student_folder):
                return jsonify({
                    'success': False,
                    'message': f'Không tìm thấy thư mục ảnh cho sinh viên {student_code}'
                }), 404

            # Kiểm tra có ảnh nào trong thư mục không
            image_files = [f for f in os.listdir(student_folder)
                          if f.lower().endswith(('.png', '.jpg', '.jpeg'))]

            if not image_files:
                return jsonify({
                    'success': False,
                    'message': f'Không có ảnh nào để training cho sinh viên {student_code}'
                }), 400

            # Thực hiện training cho sinh viên này
            def progress_callback(progress_info):
                # Có thể implement real-time progress update sau
                pass

            success, message = process_training_individual(student_code, progress_callback)

            if success:
                # Cập nhật is_trained = 1 trong database
                try:
                    update_query = "UPDATE students SET is_trained = 1 WHERE student_code = %s"
                    cursor.execute(update_query, (student_code,))
                    connection.commit()
                    print(f"✓ Đã cập nhật is_trained = 1 cho sinh viên {student_code}")
                except Exception as e:
                    print(f"! Lỗi khi cập nhật is_trained: {str(e)}")

                # Reload features sau khi training thành công
                global features
                try:
                    features = read_features(feature_path="./datasets/face_features/feature")
                    if features is not None:
                        images_names, images_embs = features
                        print(f"✓ Đã reload features: {len(images_names)} mẫu")
                    else:
                        print("! Không có features để reload")
                except Exception as e:
                    print(f"! Lỗi khi reload features: {str(e)}")

                return jsonify({
                    'success': True,
                    'message': f'Training thành công cho sinh viên {student["full_name"]} ({student_code})',
                    'data': {
                        'student_code': student_code,
                        'student_name': student['full_name'],
                        'images_processed': len(image_files)
                    }
                })
            else:
                return jsonify({
                    'success': False,
                    'message': message
                }), 500

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi server: {str(e)}'
        }), 500

# =====================================================
# API QUẢN LÝ KÝ TÚC XÁ SINH VIÊN
# =====================================================

import jwt
import hashlib
from functools import wraps

# Cấu hình JWT
app.config['SECRET_KEY'] = JWT_CONFIG['secret_key']

def hash_password(password):
    """Mã hóa mật khẩu bằng SHA256"""
    return hashlib.sha256(password.encode()).hexdigest()

def token_required(f):
    """Decorator để kiểm tra JWT token"""
    @wraps(f)
    def decorated(*args, **kwargs):
        token = request.headers.get('Authorization')

        if not token:
            return jsonify({'success': False, 'message': 'Token không tồn tại'}), 401

        try:
            if token.startswith('Bearer '):
                token = token[7:]

            data = jwt.decode(token, app.config['SECRET_KEY'], algorithms=['HS256'])
            current_user_id = data['user_id']
        except jwt.ExpiredSignatureError:
            return jsonify({'success': False, 'message': 'Token đã hết hạn'}), 401
        except jwt.InvalidTokenError:
            return jsonify({'success': False, 'message': 'Token không hợp lệ'}), 401

        return f(current_user_id, *args, **kwargs)

    return decorated

@app.route('/api/login', methods=['POST'])
def login():
    """API đăng nhập tài khoản quản trị"""
    try:
        data = request.get_json()

        if not data or not data.get('username') or not data.get('password'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng nhập đầy đủ username và password'
            }), 400

        username = data['username']
        password = data['password']

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            query = """
                SELECT id, username, password, full_name, email, phone, role, permissions, status
                FROM attendance_admin_accounts
                WHERE username = %s AND status = 1
            """
            cursor.execute(query, (username,))
            user = cursor.fetchone()

            if not user:
                return jsonify({
                    'success': False,
                    'message': 'Tài khoản không tồn tại hoặc đã bị khóa'
                }), 401

            # Kiểm tra mật khẩu với MD5
            import hashlib
            password_md5 = hashlib.md5(password.encode()).hexdigest()
            if password_md5 != user['password']:
                return jsonify({
                    'success': False,
                    'message': 'Mật khẩu không chính xác'
                }), 401

            # Tạo JWT token
            token_payload = {
                'user_id': user['id'],
                'username': user['username'],
                'role': user['role'],
                'exp': datetime.utcnow() + timedelta(hours=24)
            }

            token = jwt.encode(token_payload, app.config['SECRET_KEY'], algorithm='HS256')

            # Lấy quyền của user
            user_permissions = get_user_permissions(user['id'], connection)

            # Lưu thông tin vào session
            session['logged_in'] = True
            session['user_id'] = user['id']
            session['username'] = user['username']
            session['full_name'] = user['full_name']
            session['role'] = user['role']
            session['permissions'] = user_permissions

            # Cập nhật thời gian đăng nhập cuối
            current_time = int(datetime.now().timestamp())
            update_query = """
                UPDATE attendance_admin_accounts
                SET last_login = %s, last_ip = %s, updated_time = %s
                WHERE id = %s
            """
            cursor.execute(update_query, (current_time, request.remote_addr, current_time, user['id']))
            connection.commit()

            return jsonify({
                'success': True,
                'message': 'Đăng nhập thành công',
                'data': {
                    'token': token,
                    'user': {
                        'id': user['id'],
                        'username': user['username'],
                        'full_name': user['full_name'],
                        'email': user['email'],
                        'phone': user['phone'],
                        'role': user['role']
                    },
                    'redirect_url': '/dashboard.html'  # Redirect đến dashboard sau login
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/logout', methods=['POST'])
def logout():
    """API đăng xuất"""
    try:
        # Xóa session
        session.clear()

        return jsonify({
            'success': True,
            'message': 'Đăng xuất thành công',
            'redirect_url': '/login'
        })
    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/check-session', methods=['GET'])
def check_session():
    """Kiểm tra trạng thái session"""
    try:
        if session.get('logged_in'):
            return jsonify({
                'success': True,
                'logged_in': True,
                'user': {
                    'id': session.get('user_id'),
                    'username': session.get('username'),
                    'full_name': session.get('full_name'),
                    'role': session.get('role')
                }
            })
        else:
            return jsonify({
                'success': True,
                'logged_in': False
            })
    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/change-password', methods=['POST'])
def change_password():
    """API đổi mật khẩu admin - Không cần mật khẩu cũ"""
    try:
        # Kiểm tra session
        if not session.get('logged_in') or not session.get('user_id'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập để thực hiện thao tác này'
            }), 401

        data = request.get_json()

        if not data or not data.get('new_password'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng nhập mật khẩu mới'
            }), 400

        new_password = data['new_password']
        confirm_password = data.get('confirm_password', '')

        # Kiểm tra mật khẩu mới và xác nhận
        if new_password != confirm_password:
            return jsonify({
                'success': False,
                'message': 'Mật khẩu mới và xác nhận mật khẩu không khớp'
            }), 400

        # Kiểm tra độ dài mật khẩu mới - tối thiểu 3 ký tự
        if len(new_password) < 3:
            return jsonify({
                'success': False,
                'message': 'Mật khẩu mới phải có ít nhất 3 ký tự'
            }), 400

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)
            user_id = session.get('user_id')

            # Kiểm tra user tồn tại
            query = "SELECT id FROM attendance_admin_accounts WHERE id = %s AND status = 1"
            cursor.execute(query, (user_id,))
            user = cursor.fetchone()

            if not user:
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy tài khoản'
                }), 404

            # Cập nhật mật khẩu mới (không cần kiểm tra mật khẩu cũ)
            current_time = int(datetime.now().timestamp())
            update_query = """
                UPDATE attendance_admin_accounts
                SET password = %s, updated_time = %s
                WHERE id = %s
            """
            cursor.execute(update_query, (new_password, current_time, user_id))
            connection.commit()

            return jsonify({
                'success': True,
                'message': 'Đổi mật khẩu thành công'
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/my-profile', methods=['GET', 'PUT'])
def my_profile():
    """API để user xem và cập nhật thông tin của chính họ"""
    try:
        # Kiểm tra session
        if not session.get('logged_in') or not session.get('user_id'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập'
            }), 401

        user_id = session.get('user_id')

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            if request.method == 'GET':
                # Lấy thông tin user
                query = """
                    SELECT id, username, full_name, email, phone, role, status,
                           created_time, updated_time, last_login
                    FROM attendance_admin_accounts
                    WHERE id = %s
                """
                cursor.execute(query, (user_id,))
                user = cursor.fetchone()

                if not user:
                    return jsonify({
                        'success': False,
                        'message': 'Không tìm thấy tài khoản'
                    }), 404

                return jsonify({
                    'success': True,
                    'data': user
                })

            elif request.method == 'PUT':
                # Cập nhật thông tin user (chỉ cho phép sửa một số field)
                data = request.get_json()

                # Các field được phép sửa
                allowed_fields = ['full_name', 'email', 'phone']
                update_fields = []
                params = []

                for field in allowed_fields:
                    if field in data:
                        update_fields.append(f"{field} = %s")
                        params.append(data[field])

                # Nếu có password, cho phép đổi
                if data.get('password'):
                    import hashlib
                    password_md5 = hashlib.md5(data['password'].encode()).hexdigest()
                    update_fields.append("password = %s")
                    params.append(password_md5)

                if not update_fields:
                    return jsonify({
                        'success': False,
                        'message': 'Không có dữ liệu để cập nhật'
                    }), 400

                # Thêm updated_time
                current_time = int(datetime.now().timestamp())
                update_fields.append("updated_time = %s")
                params.append(current_time)

                # Thêm user_id
                params.append(user_id)

                update_query = f"""
                    UPDATE attendance_admin_accounts
                    SET {', '.join(update_fields)}
                    WHERE id = %s
                """
                cursor.execute(update_query, params)
                connection.commit()

                # Cập nhật session nếu đổi full_name
                if 'full_name' in data:
                    session['full_name'] = data['full_name']

                return jsonify({
                    'success': True,
                    'message': 'Cập nhật thông tin thành công'
                })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi server: {str(e)}'
        }), 500

@app.route('/api/students', methods=['POST'])
def create_student():
    """Tạo sinh viên mới"""
    try:
        # Kiểm tra quyền
        if not session.get('logged_in'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập'
            }), 401

        if not check_permission('students.create'):
            return jsonify({
                'success': False,
                'message': 'Bạn không có quyền thêm sinh viên mới'
            }), 403

        data = request.get_json()

        required_fields = ['student_code', 'full_name']
        for field in required_fields:
            if not data.get(field):
                return jsonify({
                    'success': False,
                    'message': f'Trường {field} là bắt buộc'
                }), 400

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra mã sinh viên đã tồn tại
            check_query = "SELECT id FROM students WHERE student_code = %s"
            cursor.execute(check_query, (data['student_code'],))
            if cursor.fetchone():
                return jsonify({
                    'success': False,
                    'message': 'Mã sinh viên đã tồn tại'
                }), 400

            # Thêm sinh viên mới
            current_time = int(datetime.now().timestamp())

            insert_query = """
                INSERT INTO students
                (student_code, full_name, class_name, status, created_time, updated_time)
                VALUES (%s, %s, %s, %s, %s, %s)
            """

            values = (
                data['student_code'],
                data['full_name'],
                data.get('class_name', ''),
                data.get('status', 1),
                current_time,
                current_time
            )

            cursor.execute(insert_query, values)
            connection.commit()

            student_id = cursor.lastrowid

            # Xử lý ảnh khuôn mặt nếu có
            if data.get('images_base64'):
                save_face_images(data['student_code'], data['images_base64'])

            return jsonify({
                'success': True,
                'message': 'Thêm sinh viên thành công',
                'data': {
                    'id': student_id,
                    'student_code': data['student_code']
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/students', methods=['GET'])
def get_students():
    """Lấy danh sách sinh viên"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Lấy tất cả sinh viên cho client-side pagination
            search = request.args.get('search', '')

            where_clause = "WHERE status = 1"
            params = []

            if search:
                where_clause += " AND (student_code LIKE %s OR full_name LIKE %s OR room_number LIKE %s)"
                search_param = f"%{search}%"
                params.extend([search_param, search_param, search_param])

            # Đếm tổng số bản ghi
            count_query = f"SELECT COUNT(*) as total FROM students {where_clause}"
            cursor.execute(count_query, params)
            total = cursor.fetchone()['total']

            # Lấy tất cả dữ liệu
            query = f"""
                SELECT id, student_code, full_name, class_name, created_time, is_trained
                FROM students
                {where_clause}
                ORDER BY created_time DESC
            """
            cursor.execute(query, params)
            students = cursor.fetchall()

            # Format dữ liệu
            for student in students:
                if student.get('created_time'):
                    student['created_time'] = datetime.fromtimestamp(student['created_time']).strftime('%Y-%m-%d %H:%M:%S')

            return jsonify({
                'success': True,
                'data': {
                    'students': students,
                    'total': total
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/students/<int:student_id>', methods=['GET'])
def get_student(student_id):
    """Lấy thông tin chi tiết 1 sinh viên"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            query = """
                SELECT id, student_code, full_name, class_name, created_time, updated_time
                FROM students
                WHERE id = %s AND status = 1
            """
            cursor.execute(query, (student_id,))
            student = cursor.fetchone()

            if not student:
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy sinh viên'
                }), 404

            # Format dữ liệu
            if student['created_time']:
                student['created_time'] = datetime.fromtimestamp(student['created_time']).strftime('%Y-%m-%d %H:%M:%S')

            if student['updated_time']:
                student['updated_time'] = datetime.fromtimestamp(student['updated_time']).strftime('%Y-%m-%d %H:%M:%S')

            return jsonify({
                'success': True,
                'data': student
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/students/<int:student_id>', methods=['PUT'])
def update_student(student_id):
    """Cập nhật thông tin sinh viên"""
    try:
        # Kiểm tra quyền
        if not session.get('logged_in'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập'
            }), 401

        if not check_permission('students.edit'):
            return jsonify({
                'success': False,
                'message': 'Bạn không có quyền sửa thông tin sinh viên'
            }), 403

        data = request.get_json()

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra sinh viên tồn tại
            check_query = "SELECT id FROM students WHERE id = %s"
            cursor.execute(check_query, (student_id,))
            if not cursor.fetchone():
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy sinh viên'
                }), 404

            # Cập nhật thông tin
            current_time = int(datetime.now().timestamp())

            update_query = """
                UPDATE students
                SET full_name = %s, class_name = %s, updated_time = %s
                WHERE id = %s
            """

            values = (
                data.get('full_name', ''),
                data.get('class_name', ''),
                current_time,
                student_id
            )

            cursor.execute(update_query, values)
            connection.commit()

            # Xử lý ảnh khuôn mặt nếu có
            if data.get('images_base64'):
                save_face_images(data.get('student_code', str(student_id)), data['images_base64'])

            return jsonify({
                'success': True,
                'message': 'Cập nhật thông tin sinh viên thành công'
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/students/<int:student_id>', methods=['DELETE'])
def delete_student(student_id):
    """Xóa sinh viên và dữ liệu liên quan"""
    try:
        # Kiểm tra quyền
        if not session.get('logged_in'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập'
            }), 401

        if not check_permission('students.delete'):
            return jsonify({
                'success': False,
                'message': 'Bạn không có quyền xóa sinh viên'
            }), 403

        # Lấy tham số hard_delete từ query string
        hard_delete = request.args.get('hard_delete', 'false').lower() == 'true'

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra sinh viên tồn tại và lấy thông tin
            check_query = "SELECT student_code, full_name FROM students WHERE id = %s AND status = 1"
            cursor.execute(check_query, (student_id,))
            student = cursor.fetchone()

            if not student:
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy sinh viên'
                }), 404

            student_code = student['student_code']
            student_name = student['full_name']

            if hard_delete:
                # Hard delete: Xóa hoàn toàn khỏi database

                # Xóa dữ liệu điểm danh liên quan
                delete_attendance_query = "DELETE FROM attendance_history WHERE student_code = %s"
                cursor.execute(delete_attendance_query, (student_code,))

                # Xóa dữ liệu access logs liên quan
                delete_access_logs_query = "DELETE FROM attendance_access_logs WHERE student_code = %s"
                cursor.execute(delete_access_logs_query, (student_code,))

                # Xóa sinh viên
                delete_student_query = "DELETE FROM students WHERE id = %s"
                cursor.execute(delete_student_query, (student_id,))

                message = f'Đã xóa hoàn toàn sinh viên {student_name} và tất cả dữ liệu liên quan'
            else:
                # Soft delete: Chỉ đánh dấu status = 0
                current_time = int(datetime.now().timestamp())
                delete_query = "UPDATE students SET status = 0, updated_time = %s WHERE id = %s"
                cursor.execute(delete_query, (current_time, student_id))

                message = f'Đã vô hiệu hóa sinh viên {student_name}'

            connection.commit()

            # Xóa ảnh khuôn mặt trong mọi trường hợp
            try:
                delete_face_images(student_code)
            except Exception as e:
                print(f"Warning: Could not delete face images for {student_code}: {e}")

            return jsonify({
                'success': True,
                'message': message,
                'data': {
                    'student_code': student_code,
                    'student_name': student_name,
                    'hard_delete': hard_delete
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        print(f"Error deleting student: {e}")
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/students/<student_code>/check-images', methods=['GET'])
def check_student_images(student_code):
    """Kiểm tra trạng thái ảnh của sinh viên"""
    try:
        new_persons_dir = f"./datasets/new_persons/{student_code}"
        trained_dir = f"./datasets/data/{student_code}"

        # Kiểm tra thư mục new_persons (chưa training)
        has_new_images = False
        new_image_files = []
        if os.path.exists(new_persons_dir):
            all_files = os.listdir(new_persons_dir)
            new_image_files = [f for f in all_files if f.lower().endswith(('.jpg', '.jpeg', '.png'))]
            has_new_images = len(new_image_files) > 0

        # Kiểm tra thư mục data (đã training)
        has_trained_images = False
        trained_image_files = []
        if os.path.exists(trained_dir):
            all_files = os.listdir(trained_dir)
            trained_image_files = [f for f in all_files if f.lower().endswith(('.jpg', '.jpeg', '.png'))]
            has_trained_images = len(trained_image_files) > 0

        # Xác định trạng thái
        if has_new_images:
            status = 'untrained'  # Có ảnh chưa training
            message = 'Có ảnh chưa training'
        elif has_trained_images:
            status = 'trained'  # Đã training
            message = 'Đã training'
        else:
            status = 'no_images'  # Chưa có ảnh
            message = 'Chưa có ảnh'

        result = {
            'success': True,
            'status': status,
            'has_images': has_new_images or has_trained_images,
            'has_new_images': has_new_images,
            'has_trained_images': has_trained_images,
            'new_image_count': len(new_image_files),
            'trained_image_count': len(trained_image_files),
            'new_image_files': new_image_files,
            'trained_image_files': trained_image_files,
            'message': message,
            'new_persons_dir': new_persons_dir,
            'trained_dir': trained_dir
        }

        return jsonify(result)

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ',
            'error': str(e)
        }), 500

@app.route('/api/students/<student_code>/images/<filename>', methods=['DELETE'])
def delete_student_image(student_code, filename):
    """Xóa ảnh của sinh viên trong thư mục new_persons"""
    try:
        image_path = f"./datasets/new_persons/{student_code}/{filename}"

        if not os.path.exists(image_path):
            return jsonify({
                'success': False,
                'message': 'Không tìm thấy ảnh'
            }), 404

        # Xóa file ảnh
        os.remove(image_path)

        # Kiểm tra xem thư mục còn ảnh không
        student_dir = f"./datasets/new_persons/{student_code}"
        remaining_files = [f for f in os.listdir(student_dir)
                          if f.lower().endswith(('.jpg', '.jpeg', '.png'))]

        # Nếu không còn ảnh nào, xóa thư mục
        if len(remaining_files) == 0:
            os.rmdir(student_dir)

        return jsonify({
            'success': True,
            'message': 'Đã xóa ảnh thành công',
            'remaining_images': len(remaining_files)
        })

    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi xóa ảnh: {str(e)}'
        }), 500

@app.route('/api/students/<student_code>/upload-image', methods=['POST'])
def upload_student_image(student_code):
    """Upload một ảnh cho sinh viên vào thư mục new_persons"""
    try:
        data = request.get_json()

        if not data.get('image_base64'):
            return jsonify({
                'success': False,
                'message': 'Thiếu dữ liệu ảnh'
            }), 400

        # Tạo thư mục cho sinh viên nếu chưa có
        student_dir = f"./datasets/new_persons/{student_code}"
        os.makedirs(student_dir, exist_ok=True)

        # Lấy tên file từ request hoặc tạo tên mới
        filename = data.get('filename', f"{student_code}_{int(time.time())}.jpg")

        # Đảm bảo tên file có extension hợp lệ
        if not filename.lower().endswith(('.jpg', '.jpeg', '.png')):
            filename = f"{os.path.splitext(filename)[0]}.jpg"

        # Loại bỏ header data URL nếu có
        image_base64 = data['image_base64']
        if ',' in image_base64:
            image_base64 = image_base64.split(',')[1]

        # Decode base64
        image_data = base64.b64decode(image_base64)

        # Lưu file
        image_path = os.path.join(student_dir, filename)
        with open(image_path, 'wb') as f:
            f.write(image_data)

        return jsonify({
            'success': True,
            'message': 'Upload ảnh thành công',
            'filename': filename
        })

    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi upload ảnh: {str(e)}'
        }), 500

@app.route('/api/classes/<int:class_id>/students', methods=['GET'])
def get_class_students(class_id):
    """Lấy danh sách sinh viên trong lớp"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Lấy thông tin lớp học
            class_query = "SELECT id, class_code, class_name FROM attendance_classes WHERE id = %s AND status = 1"
            cursor.execute(class_query, (class_id,))
            class_info = cursor.fetchone()

            if not class_info:
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy lớp học'
                }), 404

            # Lấy tham số phân trang và sắp xếp
            page = int(request.args.get('page', 1))
            limit = int(request.args.get('limit', 20))
            search = request.args.get('search', '')
            sort_by = request.args.get('sort_by', 'created_time')  # student_code, full_name, created_time
            sort_order = request.args.get('sort_order', 'desc')  # asc, desc

            offset = (page - 1) * limit

            # Xây dựng điều kiện WHERE (so sánh bằng class_code)
            where_clause = "WHERE class_name = %s AND status = 1"
            params = [class_info['class_code']]

            if search:
                where_clause += " AND (student_code LIKE %s OR full_name LIKE %s)"
                search_param = f"%{search}%"
                params.extend([search_param, search_param])

            # Xây dựng ORDER BY
            valid_sort_fields = ['student_code', 'full_name', 'created_time']
            if sort_by not in valid_sort_fields:
                sort_by = 'created_time'

            if sort_order.lower() not in ['asc', 'desc']:
                sort_order = 'desc'

            order_clause = f"ORDER BY {sort_by} {sort_order.upper()}"

            # Đếm tổng số sinh viên
            count_query = f"SELECT COUNT(*) as total FROM students {where_clause}"
            cursor.execute(count_query, params)
            total = cursor.fetchone()['total']

            # Lấy danh sách sinh viên với phân trang
            query = f"""
                SELECT id, student_code, full_name, created_time, updated_time
                FROM students
                {where_clause}
                {order_clause}
                LIMIT %s OFFSET %s
            """
            params.extend([limit, offset])
            cursor.execute(query, params)
            students = cursor.fetchall()

            # Format dữ liệu
            for student in students:
                if student.get('created_time'):
                    student['created_time'] = datetime.fromtimestamp(student['created_time']).strftime('%Y-%m-%d %H:%M:%S')
                if student.get('updated_time'):
                    student['updated_time'] = datetime.fromtimestamp(student['updated_time']).strftime('%Y-%m-%d %H:%M:%S')

            return jsonify({
                'success': True,
                'data': {
                    'class_info': class_info,
                    'students': students,
                    'pagination': {
                        'page': page,
                        'limit': limit,
                        'total': total,
                        'total_pages': (total + limit - 1) // limit
                    },
                    'sort': {
                        'sort_by': sort_by,
                        'sort_order': sort_order
                    }
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        print(f"Error getting class students: {e}")
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/access-logs', methods=['GET'])
def get_access_logs():
    """Lấy danh sách lịch sử ra/vào"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            page = int(request.args.get('page', 1))
            limit = int(request.args.get('limit', 50))
            offset = (page - 1) * limit

            # Query để lấy access logs với thông tin sinh viên
            query = """
                SELECT al.id, al.student_code,
                       FROM_UNIXTIME(al.access_time) as access_time,
                       al.access_type, al.gate_location,
                       al.verification_method, al.recognition_rate, al.notes,
                       s.full_name as student_name, s.room_number
                FROM attendance_access_logs al
                LEFT JOIN students s ON al.student_code = s.student_code
                ORDER BY al.access_time DESC
                LIMIT %s OFFSET %s
            """

            cursor.execute(query, (limit, offset))
            logs = cursor.fetchall()

            # Format dữ liệu
            for log in logs:
                # access_time đã được format bởi FROM_UNIXTIME trong query
                if log['access_time'] and hasattr(log['access_time'], 'strftime'):
                    log['access_time'] = log['access_time'].strftime('%Y-%m-%d %H:%M:%S')

                # Chuyển đổi access_type từ số sang text
                if log['access_type'] == 1:
                    log['access_type'] = 'entry'
                elif log['access_type'] == 2:
                    log['access_type'] = 'exit'

            return jsonify({
                'success': True,
                'data': logs
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        error_msg = str(e)

        # Kiểm tra nếu bảng không tồn tại
        if "doesn't exist" in error_msg or "Table" in error_msg:
            return jsonify({
                'success': True,
                'data': [],
                'message': 'Bảng access logs chưa được tạo. Hệ thống sẽ tạo tự động khi có dữ liệu đầu tiên.'
            })

        return jsonify({
            'success': False,
            'message': f'Lỗi server nội bộ: {error_msg}'
        }), 500

@app.route('/api/access-logs', methods=['POST'])
@token_required
def create_access_log(current_user_id):
    """Tạo bản ghi ra vào từ nhận diện khuôn mặt"""
    try:
        data = request.get_json()

        required_fields = ['student_code', 'access_type']
        for field in required_fields:
            if not data.get(field):
                return jsonify({
                    'success': False,
                    'message': f'Trường {field} là bắt buộc'
                }), 400

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Tìm sinh viên theo mã
            student_query = "SELECT id FROM students WHERE student_code = %s AND status = 1"
            cursor.execute(student_query, (data['student_code'],))
            student = cursor.fetchone()

            if not student:
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy sinh viên với mã này'
                }), 404

            # Thêm bản ghi ra vào
            current_time = int(datetime.now().timestamp())

            insert_query = """
                INSERT INTO attendance_access_logs
                (student_id, student_code, access_type, access_time, gate_location,
                 verification_method, device_id, device_name, ip_address,
                 recognition_rate, notes, status, created_time)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """

            values = (
                student['id'],
                data['student_code'],
                data['access_type'],
                current_time,
                data.get('gate_location', 'Cổng chính'),
                data.get('verification_method', 'Nhận diện khuôn mặt'),
                data.get('device_id', 'FACE_RECOGNITION_CAM'),
                data.get('device_name', 'Camera nhận diện khuôn mặt'),
                request.remote_addr,
                data.get('recognition_rate', 0),
                data.get('notes', 'Nhận diện tự động'),
                data.get('status', 1),
                current_time
            )

            cursor.execute(insert_query, values)
            connection.commit()

            log_id = cursor.lastrowid

            return jsonify({
                'success': True,
                'message': 'Ghi nhận ra vào thành công',
                'data': {
                    'log_id': log_id,
                    'student_code': data['student_code'],
                    'access_type': data['access_type'],
                    'access_time': current_time
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

# =====================================================
# API QUẢN LÝ LỚP HỌC
# =====================================================

@app.route('/api/classes', methods=['GET'])
def get_classes():
    """Lấy danh sách lớp học"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            page = int(request.args.get('page', 1))
            limit = int(request.args.get('limit', 10))
            search = request.args.get('search', '')

            offset = (page - 1) * limit

            where_clause = "WHERE status = 1"
            params = []

            if search:
                where_clause += " AND (class_code LIKE %s OR class_name LIKE %s OR faculty LIKE %s)"
                search_param = f"%{search}%"
                params.extend([search_param, search_param, search_param])

            # Đếm tổng số bản ghi
            count_query = f"SELECT COUNT(*) as total FROM attendance_classes {where_clause}"
            cursor.execute(count_query, params)
            total = cursor.fetchone()['total']

            # Lấy dữ liệu với phân trang
            query = f"""
                SELECT id, class_code, class_name, created_time
                FROM attendance_classes
                {where_clause}
                ORDER BY created_time DESC
                LIMIT %s OFFSET %s
            """
            params.extend([limit, offset])
            cursor.execute(query, params)
            classes = cursor.fetchall()

            # Format dữ liệu và đếm số sinh viên trong mỗi lớp
            for class_item in classes:
                if class_item['created_time']:
                    class_item['created_time'] = datetime.fromtimestamp(class_item['created_time']).strftime('%Y-%m-%d %H:%M:%S')

                # Đếm số sinh viên trong lớp (so sánh bằng class_code)
                count_query = "SELECT COUNT(*) as student_count FROM students WHERE class_name = %s AND status = 1"
                cursor.execute(count_query, (class_item['class_code'],))
                count_result = cursor.fetchone()
                class_item['student_count'] = count_result['student_count'] if count_result else 0

            return jsonify({
                'success': True,
                'data': {
                    'classes': classes,
                    'pagination': {
                        'page': page,
                        'limit': limit,
                        'total': total,
                        'total_pages': (total + limit - 1) // limit
                    }
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/classes', methods=['POST'])
def create_class():
    """Tạo lớp học mới"""
    try:
        # Kiểm tra quyền
        if not session.get('logged_in'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập'
            }), 401

        if not check_permission('classes.create'):
            return jsonify({
                'success': False,
                'message': 'Bạn không có quyền thêm lớp học mới'
            }), 403

        data = request.get_json()

        required_fields = ['class_code', 'class_name']
        for field in required_fields:
            if not data.get(field):
                return jsonify({
                    'success': False,
                    'message': f'Trường {field} là bắt buộc'
                }), 400

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra mã lớp đã tồn tại
            check_query = "SELECT id FROM attendance_classes WHERE class_code = %s"
            cursor.execute(check_query, (data['class_code'],))
            if cursor.fetchone():
                return jsonify({
                    'success': False,
                    'message': 'Mã lớp đã tồn tại'
                }), 400

            # Thêm lớp học mới
            current_time = int(datetime.now().timestamp())

            insert_query = """
                INSERT INTO attendance_classes
                (class_code, class_name, status, created_time, updated_time)
                VALUES (%s, %s, %s, %s, %s)
            """

            values = (
                data['class_code'],
                data['class_name'],
                data.get('status', 1),
                current_time,
                current_time
            )

            cursor.execute(insert_query, values)
            connection.commit()

            class_id = cursor.lastrowid

            return jsonify({
                'success': True,
                'message': 'Thêm lớp học thành công',
                'data': {
                    'id': class_id,
                    'class_code': data['class_code']
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/classes/<int:class_id>', methods=['GET'])
def get_class(class_id):
    """Lấy thông tin chi tiết 1 lớp học"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            query = """
                SELECT id, class_code, class_name, created_time, updated_time
                FROM attendance_classes
                WHERE id = %s AND status = 1
            """
            cursor.execute(query, (class_id,))
            class_item = cursor.fetchone()

            if not class_item:
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy lớp học'
                }), 404

            # Format dữ liệu
            if class_item['created_time']:
                class_item['created_time'] = datetime.fromtimestamp(class_item['created_time']).strftime('%Y-%m-%d %H:%M:%S')

            if class_item['updated_time']:
                class_item['updated_time'] = datetime.fromtimestamp(class_item['updated_time']).strftime('%Y-%m-%d %H:%M:%S')

            return jsonify({
                'success': True,
                'data': class_item
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/classes/<int:class_id>', methods=['PUT'])
def update_class(class_id):
    """Cập nhật thông tin lớp học"""
    try:
        # Kiểm tra quyền
        if not session.get('logged_in'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập'
            }), 401

        if not check_permission('classes.edit'):
            return jsonify({
                'success': False,
                'message': 'Bạn không có quyền sửa thông tin lớp học'
            }), 403

        data = request.get_json()

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra lớp học tồn tại
            check_query = "SELECT id FROM attendance_classes WHERE id = %s"
            cursor.execute(check_query, (class_id,))
            if not cursor.fetchone():
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy lớp học'
                }), 404

            # Cập nhật thông tin
            current_time = int(datetime.now().timestamp())

            update_query = """
                UPDATE attendance_classes
                SET class_name = %s, updated_time = %s
                WHERE id = %s
            """

            values = (
                data.get('class_name', ''),
                current_time,
                class_id
            )

            cursor.execute(update_query, values)
            connection.commit()

            return jsonify({
                'success': True,
                'message': 'Cập nhật lớp học thành công'
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/classes/<int:class_id>', methods=['DELETE'])
def delete_class(class_id):
    """Xóa lớp học và xử lý sinh viên trong lớp"""
    try:
        # Kiểm tra quyền
        if not session.get('logged_in'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập'
            }), 401

        if not check_permission('classes.delete'):
            return jsonify({
                'success': False,
                'message': 'Bạn không có quyền xóa lớp học'
            }), 403

        # Lấy tham số hard_delete từ query string
        hard_delete = request.args.get('hard_delete', 'false').lower() == 'true'

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra lớp học tồn tại và lấy thông tin
            check_query = "SELECT id, class_code, class_name FROM attendance_classes WHERE id = %s AND status = 1"
            cursor.execute(check_query, (class_id,))
            class_info = cursor.fetchone()

            if not class_info:
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy lớp học'
                }), 404

            class_name = class_info['class_name']
            class_code = class_info['class_code']

            # Lấy danh sách sinh viên trong lớp để xóa ảnh
            students_query = "SELECT student_code FROM students WHERE class_name = %s AND status = 1"
            cursor.execute(students_query, (class_code,))
            students = cursor.fetchall()
            student_count = len(students)

            if hard_delete:
                # Hard delete: Xóa hoàn toàn khỏi database
                if student_count > 0:
                    # Xóa dữ liệu điểm danh của sinh viên trong lớp
                    for student in students:
                        student_code = student['student_code']
                        # Xóa attendance
                        delete_attendance_query = "DELETE FROM attendance_history WHERE student_code = %s"
                        cursor.execute(delete_attendance_query, (student_code,))
                        # Xóa access logs
                        delete_logs_query = "DELETE FROM attendance_access_logs WHERE student_code = %s"
                        cursor.execute(delete_logs_query, (student_code,))

                    # Xóa sinh viên trong lớp
                    delete_students_query = "DELETE FROM students WHERE class_name = %s"
                    cursor.execute(delete_students_query, (class_code,))

                # Xóa lớp học
                delete_class_query = "DELETE FROM attendance_classes WHERE id = %s"
                cursor.execute(delete_class_query, (class_id,))

                message = f'Đã xóa hoàn toàn lớp học {class_name} và {student_count} sinh viên'
            else:
                # Soft delete: Chỉ đánh dấu status = 0
                current_time = int(datetime.now().timestamp())

                if student_count > 0:
                    # Đánh dấu sinh viên trong lớp là không hoạt động
                    update_students_query = "UPDATE students SET status = 0, updated_time = %s WHERE class_name = %s"
                    cursor.execute(update_students_query, (current_time, class_code))

                # Đánh dấu lớp học là không hoạt động
                delete_query = "UPDATE attendance_classes SET status = 0, updated_time = %s WHERE id = %s"
                cursor.execute(delete_query, (current_time, class_id))

                message = f'Đã vô hiệu hóa lớp học {class_name} và {student_count} sinh viên'

            connection.commit()

            # Xóa ảnh khuôn mặt của tất cả sinh viên trong lớp (trong mọi trường hợp)
            deleted_images_count = 0
            for student in students:
                try:
                    student_code = student['student_code']
                    delete_face_images(student_code)
                    deleted_images_count += 1
                    print(f"✓ Đã xóa ảnh của sinh viên: {student_code}")
                except Exception as e:
                    print(f"Warning: Could not delete face images for {student_code}: {e}")

            return jsonify({
                'success': True,
                'message': message,
                'data': {
                    'affected_students': student_count,
                    'deleted_images': deleted_images_count,
                    'hard_delete': hard_delete
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        print(f"Error deleting class: {e}")
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

# =====================================================
# API QUẢN LÝ QUYỀN HẠN
# =====================================================

@app.route('/api/permissions', methods=['GET'])
def get_permissions_list():
    """Lấy danh sách tất cả quyền trong hệ thống"""
    try:
        # Kiểm tra đăng nhập
        if not session.get('logged_in'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập'
            }), 401

        # Lấy tất cả quyền nhóm theo module
        permissions_grouped = get_all_permissions_grouped()

        return jsonify({
            'success': True,
            'data': {
                'permissions': permissions_grouped,
                'roles': ROLES
            }
        })
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi server: {str(e)}'
        }), 500

@app.route('/api/user-permissions', methods=['GET'])
def get_current_user_permissions():
    """Lấy quyền của user hiện tại"""
    try:
        # Kiểm tra đăng nhập
        if not session.get('logged_in'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập'
            }), 401

        user_permissions = session.get('permissions', [])
        user_role = session.get('role', 'viewer')

        return jsonify({
            'success': True,
            'data': {
                'role': user_role,
                'permissions': user_permissions,
                'permissions_grouped': format_permissions_for_ui(user_permissions)
            }
        })
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi server: {str(e)}'
        }), 500

# =====================================================
# API QUẢN LÝ TÀI KHOẢN ADMIN
# =====================================================

@app.route('/api/admin-accounts', methods=['GET'])
def get_admin_accounts():
    """Lấy danh sách tài khoản admin"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            search = request.args.get('search', '')
            where_clause = "WHERE 1=1"
            params = []

            if search:
                where_clause += " AND (username LIKE %s OR full_name LIKE %s OR email LIKE %s)"
                search_param = f"%{search}%"
                params.extend([search_param, search_param, search_param])

            query = f"""
                SELECT id, username, full_name, email, phone, role, status,
                       created_time, updated_time, last_login, last_ip
                FROM attendance_admin_accounts
                {where_clause}
                ORDER BY created_time DESC
            """
            cursor.execute(query, params)
            accounts = cursor.fetchall()

            cursor.close()
            connection.close()

            return jsonify({
                'success': True,
                'data': accounts,
                'total': len(accounts)
            })

        except Exception as e:
            connection.close()
            return jsonify({
                'success': False,
                'message': f'Lỗi truy vấn: {str(e)}'
            }), 500

    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi server: {str(e)}'
        }), 500

@app.route('/api/admin-accounts/<int:account_id>', methods=['GET'])
def get_admin_account(account_id):
    """Lấy thông tin chi tiết 1 tài khoản admin"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            query = """
                SELECT id, username, full_name, email, phone, role, permissions, status,
                       created_time, updated_time, last_login, last_ip
                FROM attendance_admin_accounts
                WHERE id = %s
            """
            cursor.execute(query, (account_id,))
            account = cursor.fetchone()

            cursor.close()
            connection.close()

            if not account:
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy tài khoản'
                }), 404

            return jsonify({
                'success': True,
                'data': account
            })

        except Exception as e:
            connection.close()
            return jsonify({
                'success': False,
                'message': f'Lỗi truy vấn: {str(e)}'
            }), 500

    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi server: {str(e)}'
        }), 500

@app.route('/api/admin-accounts', methods=['POST'])
def create_admin_account():
    """Tạo tài khoản admin mới"""
    try:
        data = request.get_json()

        required_fields = ['username', 'password', 'full_name']
        for field in required_fields:
            if not data.get(field):
                return jsonify({
                    'success': False,
                    'message': f'Trường {field} là bắt buộc'
                }), 400

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra username đã tồn tại chưa
            check_query = "SELECT id FROM attendance_admin_accounts WHERE username = %s"
            cursor.execute(check_query, (data['username'],))
            if cursor.fetchone():
                cursor.close()
                connection.close()
                return jsonify({
                    'success': False,
                    'message': 'Tên đăng nhập đã tồn tại'
                }), 400

            # Mã hóa mật khẩu bằng MD5
            import hashlib
            import json
            password_md5 = hashlib.md5(data['password'].encode()).hexdigest()

            current_time = int(datetime.now().timestamp())

            # Xử lý permissions
            permissions_json = None
            if 'permissions' in data and data['permissions']:
                permissions_json = json.dumps(data['permissions'])

            insert_query = """
                INSERT INTO attendance_admin_accounts
                (username, password, full_name, email, phone, role, permissions, status, created_time)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """
            cursor.execute(insert_query, (
                data['username'],
                password_md5,
                data['full_name'],
                data.get('email', ''),
                data.get('phone', ''),
                data.get('role', 'admin'),
                permissions_json,
                data.get('status', 1),
                current_time
            ))

            connection.commit()
            account_id = cursor.lastrowid

            cursor.close()
            connection.close()

            return jsonify({
                'success': True,
                'message': 'Tạo tài khoản thành công',
                'data': {'id': account_id}
            }), 201

        except Exception as e:
            connection.rollback()
            connection.close()
            return jsonify({
                'success': False,
                'message': f'Lỗi tạo tài khoản: {str(e)}'
            }), 500

    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi server: {str(e)}'
        }), 500

@app.route('/api/admin-accounts/<int:account_id>', methods=['PUT'])
def update_admin_account(account_id):
    """Cập nhật thông tin tài khoản admin"""
    try:
        data = request.get_json()

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra tài khoản tồn tại
            check_query = "SELECT id, username FROM attendance_admin_accounts WHERE id = %s"
            cursor.execute(check_query, (account_id,))
            account = cursor.fetchone()

            if not account:
                cursor.close()
                connection.close()
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy tài khoản'
                }), 404

            # Nếu thay đổi username, kiểm tra trùng lặp
            if data.get('username') and data['username'] != account['username']:
                check_username = "SELECT id FROM attendance_admin_accounts WHERE username = %s AND id != %s"
                cursor.execute(check_username, (data['username'], account_id))
                if cursor.fetchone():
                    cursor.close()
                    connection.close()
                    return jsonify({
                        'success': False,
                        'message': 'Tên đăng nhập đã tồn tại'
                    }), 400

            # Xây dựng câu lệnh UPDATE
            update_fields = []
            params = []

            if data.get('username'):
                update_fields.append("username = %s")
                params.append(data['username'])

            if data.get('full_name'):
                update_fields.append("full_name = %s")
                params.append(data['full_name'])

            if data.get('email') is not None:
                update_fields.append("email = %s")
                params.append(data['email'])

            if data.get('phone') is not None:
                update_fields.append("phone = %s")
                params.append(data['phone'])

            if data.get('role'):
                update_fields.append("role = %s")
                params.append(data['role'])

            if data.get('status') is not None:
                update_fields.append("status = %s")
                params.append(int(data['status']))

            # Cập nhật permissions
            if 'permissions' in data:
                import json
                permissions_json = json.dumps(data['permissions']) if data['permissions'] else None
                update_fields.append("permissions = %s")
                params.append(permissions_json)

            # Nếu có thay đổi mật khẩu
            if data.get('password'):
                import hashlib
                password_md5 = hashlib.md5(data['password'].encode()).hexdigest()
                update_fields.append("password = %s")
                params.append(password_md5)

            if not update_fields:
                cursor.close()
                connection.close()
                return jsonify({
                    'success': False,
                    'message': 'Không có dữ liệu để cập nhật'
                }), 400

            # Thêm updated_time
            current_time = int(datetime.now().timestamp())
            update_fields.append("updated_time = %s")
            params.append(current_time)

            # Thêm account_id vào params
            params.append(account_id)

            update_query = f"""
                UPDATE attendance_admin_accounts
                SET {', '.join(update_fields)}
                WHERE id = %s
            """
            cursor.execute(update_query, params)
            connection.commit()

            cursor.close()
            connection.close()

            return jsonify({
                'success': True,
                'message': 'Cập nhật tài khoản thành công'
            })

        except Exception as e:
            connection.rollback()
            connection.close()
            return jsonify({
                'success': False,
                'message': f'Lỗi cập nhật: {str(e)}'
            }), 500

    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi server: {str(e)}'
        }), 500

@app.route('/api/admin-accounts/<int:account_id>', methods=['DELETE'])
def delete_admin_account(account_id):
    """Xóa tài khoản admin"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra tài khoản tồn tại
            check_query = "SELECT id, username FROM attendance_admin_accounts WHERE id = %s"
            cursor.execute(check_query, (account_id,))
            account = cursor.fetchone()

            if not account:
                cursor.close()
                connection.close()
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy tài khoản'
                }), 404

            # Không cho phép xóa tài khoản đang đăng nhập
            if session.get('user_id') == account_id:
                cursor.close()
                connection.close()
                return jsonify({
                    'success': False,
                    'message': 'Không thể xóa tài khoản đang đăng nhập'
                }), 400

            # Xóa tài khoản (soft delete - set status = 0)
            delete_query = "UPDATE attendance_admin_accounts SET status = 0 WHERE id = %s"
            cursor.execute(delete_query, (account_id,))
            connection.commit()

            cursor.close()
            connection.close()

            return jsonify({
                'success': True,
                'message': 'Xóa tài khoản thành công'
            })

        except Exception as e:
            connection.rollback()
            connection.close()
            return jsonify({
                'success': False,
                'message': f'Lỗi xóa tài khoản: {str(e)}'
            }), 500

    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi server: {str(e)}'
        }), 500

@app.route('/api/admin-accounts/<int:account_id>/permissions', methods=['PUT'])
def update_account_permissions(account_id):
    """Cập nhật quyền cho tài khoản"""
    try:
        # Kiểm tra quyền
        if not session.get('logged_in'):
            return jsonify({
                'success': False,
                'message': 'Vui lòng đăng nhập'
            }), 401

        # Chỉ admin mới được cập nhật quyền
        if not check_permission('users.permissions'):
            return jsonify({
                'success': False,
                'message': 'Bạn không có quyền cập nhật quyền người dùng'
            }), 403

        data = request.get_json()

        if not data or 'permissions' not in data:
            return jsonify({
                'success': False,
                'message': 'Thiếu thông tin quyền'
            }), 400

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Kiểm tra tài khoản tồn tại
            check_query = "SELECT id FROM attendance_admin_accounts WHERE id = %s"
            cursor.execute(check_query, (account_id,))
            if not cursor.fetchone():
                cursor.close()
                connection.close()
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy tài khoản'
                }), 404

            # Cập nhật quyền
            import json
            permissions_json = json.dumps(data['permissions'])
            current_time = int(datetime.now().timestamp())

            # Nếu có role trong request, cập nhật cả role
            role = data.get('role', '')

            update_query = """
                UPDATE attendance_admin_accounts
                SET permissions = %s, updated_time = %s
            """
            params = [permissions_json, current_time]

            # Nếu có role, thêm vào query
            if role:
                update_query += ", role = %s"
                params.append(role)

            update_query += " WHERE id = %s"
            params.append(account_id)

            cursor.execute(update_query, params)
            connection.commit()

            cursor.close()
            connection.close()

            return jsonify({
                'success': True,
                'message': 'Cập nhật quyền thành công'
            })

        except Exception as e:
            connection.rollback()
            connection.close()
            return jsonify({
                'success': False,
                'message': f'Lỗi cập nhật: {str(e)}'
            }), 500

    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Lỗi server: {str(e)}'
        }), 500

# =====================================================
# API QUẢN LÝ ĐIỂM DANH
# =====================================================

@app.route('/api/attendance', methods=['GET'])
def get_attendance():
    """Lấy danh sách điểm danh"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Lấy tham số phân trang và tìm kiếm
            page = int(request.args.get('page', 1))
            limit = int(request.args.get('limit', 50))
            offset = (page - 1) * limit
            search = request.args.get('search', '').strip()
            date_filter = request.args.get('date', '').strip()
            class_filter = request.args.get('class', '').strip()
            status_filter = request.args.get('status', '').strip()

            # Xây dựng điều kiện WHERE
            where_conditions = []
            params = []

            if search:
                where_conditions.append("(student_code LIKE %s OR full_name LIKE %s)")
                search_param = f"%{search}%"
                params.extend([search_param, search_param])

            if date_filter:
                where_conditions.append("attendance_date = %s")
                params.append(date_filter)

            if class_filter:
                where_conditions.append("class_name = %s")
                params.append(class_filter)

            if status_filter:
                where_conditions.append("status = %s")
                params.append(status_filter)

            where_clause = "WHERE " + " AND ".join(where_conditions) if where_conditions else ""

            # Đếm tổng số bản ghi
            count_query = f"SELECT COUNT(*) as total FROM attendance_history {where_clause}"
            cursor.execute(count_query, params)
            total = cursor.fetchone()['total']

            # Lấy dữ liệu với phân trang (bao gồm ảnh)
            query = f"""
                SELECT id, student_id, student_code, full_name, class_name, status,
                       attendance_date, attendance_time, addtime, verification_method,
                       device_name, recognition_rate, note, attendance_image
                FROM attendance_history
                {where_clause}
                ORDER BY addtime DESC
                LIMIT %s OFFSET %s
            """
            params.extend([limit, offset])
            cursor.execute(query, params)
            attendance_records = cursor.fetchall()

            # Format dữ liệu và chuyển ảnh BLOB thành Base64
            import base64
            for record in attendance_records:
                if record['attendance_date']:
                    record['attendance_date'] = record['attendance_date'].strftime('%Y-%m-%d')
                if record['attendance_time']:
                    record['attendance_time'] = str(record['attendance_time'])
                if record['addtime']:
                    record['addtime_formatted'] = datetime.fromtimestamp(record['addtime']).strftime('%d/%m/%Y %H:%M:%S')

                # Chuyển ảnh BLOB thành Base64 URL
                if record.get('attendance_image'):
                    image_base64 = base64.b64encode(record['attendance_image']).decode('utf-8')
                    record['attendance_image_url'] = f"data:image/jpeg;base64,{image_base64}"
                    del record['attendance_image']  # Xóa BLOB gốc
                else:
                    record['attendance_image_url'] = None

            return jsonify({
                'success': True,
                'data': {
                    'attendance': attendance_records,
                    'pagination': {
                        'page': page,
                        'limit': limit,
                        'total': total,
                        'total_pages': (total + limit - 1) // limit
                    }
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/attendance', methods=['POST'])
def create_attendance():
    """Tạo bản ghi điểm danh mới"""
    try:
        # Nhận JSON (có Base64 image)
        data = request.get_json()
        print(f"📥 Nhận JSON điểm danh: {data.get('student_code') if data else None}")

        # Xử lý ảnh Base64
        image_base64 = data.get('attendance_image_base64') if data else None
        attendance_image_data = None

        if image_base64:
            try:
                # Loại bỏ header "data:image/jpeg;base64,"
                if ',' in image_base64:
                    image_base64 = image_base64.split(',')[1]

                # Decode Base64 thành binary
                import base64
                attendance_image_data = base64.b64decode(image_base64)
                print(f"✅ Đã decode ảnh Base64: {len(attendance_image_data)} bytes")
            except Exception as e:
                print(f"⚠️ Lỗi decode Base64: {e}")
                attendance_image_data = None

        if not data:
            print("❌ Không có dữ liệu")
            return jsonify({
                'success': False,
                'message': 'Không có dữ liệu'
            }), 400

        required_fields = ['student_code']
        for field in required_fields:
            if not data.get(field):
                print(f"❌ Thiếu trường: {field}")
                return jsonify({
                    'success': False,
                    'message': f'Trường {field} là bắt buộc'
                }), 400

        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Lấy thông tin sinh viên
            student_query = "SELECT id, student_code, full_name, class_name FROM students WHERE student_code = %s AND status = 1"
            cursor.execute(student_query, (data['student_code'],))
            student = cursor.fetchone()

            if not student:
                print(f"❌ Không tìm thấy sinh viên: {data['student_code']}")
                return jsonify({
                    'success': False,
                    'message': 'Không tìm thấy sinh viên'
                }), 404

            print(f"✅ Tìm thấy sinh viên: {student['student_code']} - {student['full_name']}")

            # Lấy ngày hiện tại
            current_date = datetime.now().date()
            current_time = datetime.now().time()
            current_timestamp = int(datetime.now().timestamp())

            # Kiểm tra điểm danh gần nhất (trong vòng 2 phút = 120 giây)
            check_query = """
                SELECT id, addtime
                FROM attendance_history
                WHERE student_id = %s
                AND attendance_date = %s
                ORDER BY addtime DESC
                LIMIT 1
            """
            cursor.execute(check_query, (student['id'], current_date))
            existing = cursor.fetchone()

            if existing:
                last_attendance_time = existing['addtime']
                time_diff = current_timestamp - last_attendance_time

                # Khoảng cách tối thiểu giữa 2 lần điểm danh (lấy từ request hoặc mặc định 120 giây = 2 phút)
                min_interval = data.get('min_interval', 120)

                if time_diff < min_interval:
                    remaining_seconds = min_interval - time_diff
                    print(f"⚠️  Sinh viên {student['student_code']} vừa điểm danh {time_diff}s trước. Còn {remaining_seconds}s nữa mới được điểm danh lại.")
                    return jsonify({
                        'success': False,
                        'message': f'Vui lòng chờ {remaining_seconds} giây nữa để điểm danh lại',
                        'remaining_seconds': remaining_seconds
                    }), 400
                else:
                    print(f"✅ Cho phép điểm danh lại sau {time_diff}s (> {min_interval}s)")

            # Thêm bản ghi điểm danh (đã xóa device_id và photo_path)
            insert_query = """
                INSERT INTO attendance_history
                (student_id, student_code, full_name, class_name, status, attendance_date,
                 attendance_time, addtime, verification_method, device_name,
                 recognition_rate, note, attendance_image)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """

            values = (
                student['id'],
                student['student_code'],
                student['full_name'],
                student['class_name'],
                data.get('status', 1),  # 1: Có mặt
                current_date,
                current_time,
                current_timestamp,
                data.get('verification_method', 'Nhận diện khuôn mặt'),
                data.get('device_name', 'Hệ thống điểm danh tự động'),
                data.get('recognition_rate', 0),
                data.get('note', ''),
                attendance_image_data  # Ảnh điểm danh (BLOB từ Base64)
            )

            cursor.execute(insert_query, values)
            connection.commit()

            attendance_id = cursor.lastrowid

            print(f"✅ Điểm danh thành công: ID={attendance_id}, {student['student_code']} - {student['full_name']}")

            return jsonify({
                'success': True,
                'message': 'Điểm danh thành công',
                'data': {
                    'id': attendance_id,
                    'student_code': student['student_code'],
                    'full_name': student['full_name'],
                    'attendance_date': current_date.strftime('%Y-%m-%d'),
                    'attendance_time': current_time.strftime('%H:%M:%S')
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        print(f"Error in create_attendance: {str(e)}")
        return jsonify({
            'success': False,
            'message': f'Lỗi server nội bộ: {str(e)}'
        }), 500

@app.route('/api/attendance/stats', methods=['GET'])
def get_attendance_stats():
    """Lấy thống kê điểm danh"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Lấy ngày hiện tại
            current_date = datetime.now().date()

            # Tổng số sinh viên
            cursor.execute("SELECT COUNT(*) as total FROM students WHERE status = 1")
            total_students = cursor.fetchone()['total']

            # Số sinh viên đã điểm danh hôm nay (DISTINCT để không đếm trùng)
            cursor.execute("""
                SELECT COUNT(DISTINCT student_id) as total
                FROM attendance_history
                WHERE attendance_date = %s AND status = 1
            """, (current_date,))
            attended_today = cursor.fetchone()['total']

            # Số sinh viên chưa điểm danh = Tổng sinh viên - Sinh viên đã điểm danh
            not_attended = total_students - attended_today

            # Tổng số lớp
            cursor.execute("SELECT COUNT(*) as total FROM attendance_classes WHERE status = 1")
            total_classes = cursor.fetchone()['total']

            return jsonify({
                'success': True,
                'data': {
                    'total_students': total_students,
                    'total_classes': total_classes,
                    'attended_today': attended_today,
                    'not_attended_today': not_attended,
                    'attendance_date': current_date.strftime('%Y-%m-%d')
                }
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/attendance/today', methods=['GET'])
def get_attendance_today():
    """Lấy danh sách điểm danh hôm nay"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Lấy ngày hiện tại
            current_date = datetime.now().date()

            # Lấy limit từ query params
            limit = request.args.get('limit', 10, type=int)

            # Query lấy danh sách điểm danh hôm nay - bao gồm ảnh
            query = """
                SELECT
                    a.id,
                    a.student_id,
                    s.student_code,
                    s.full_name,
                    s.class_name,
                    a.status,
                    a.addtime,
                    a.verification_method,
                    a.recognition_rate,
                    a.attendance_image
                FROM attendance_history a
                INNER JOIN students s ON a.student_id = s.id
                WHERE a.attendance_date = %s
                ORDER BY a.addtime DESC
                LIMIT %s
            """

            cursor.execute(query, (current_date, limit))
            attendances = cursor.fetchall()

            # Chuyển ảnh BLOB thành Base64 URL
            import base64
            for item in attendances:
                if item.get('attendance_image'):
                    # Chuyển BLOB thành Base64
                    image_base64 = base64.b64encode(item['attendance_image']).decode('utf-8')
                    item['attendance_image_url'] = f"data:image/jpeg;base64,{image_base64}"
                    # Xóa BLOB gốc để giảm kích thước response
                    del item['attendance_image']
                else:
                    item['attendance_image_url'] = None

            return jsonify({
                'success': True,
                'data': attendances,
                'total': len(attendances)
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        print(f"Error in get_attendance_today: {str(e)}")
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/attendance/filter', methods=['GET'])
def get_attendance_filter():
    """Lấy danh sách điểm danh với bộ lọc"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Lấy các tham số từ query
            date_from = request.args.get('date_from')
            date_to = request.args.get('date_to')
            search_term = request.args.get('search', '').strip()
            limit = request.args.get('limit', 1000, type=int)

            # Nếu không có ngày, sử dụng ngày hiện tại
            if not date_from or not date_to:
                today = datetime.now().date()
                date_from = date_from or today
                date_to = date_to or today

            # Xây dựng query
            query = """
                SELECT
                    a.id,
                    a.student_id,
                    s.student_code,
                    s.full_name,
                    s.class_name,
                    a.status,
                    a.addtime,
                    a.verification_method,
                    a.recognition_rate
                FROM attendance_history a
                INNER JOIN students s ON a.student_id = s.id
                WHERE a.attendance_date BETWEEN %s AND %s
                AND s.status = 1
            """

            params = [date_from, date_to]

            # Thêm điều kiện tìm kiếm nếu có
            if search_term:
                query += """
                AND (
                    s.student_code LIKE %s
                    OR s.full_name LIKE %s
                    OR s.class_name LIKE %s
                )
                """
                search_pattern = f"%{search_term}%"
                params.extend([search_pattern, search_pattern, search_pattern])

            query += " ORDER BY a.addtime DESC LIMIT %s"
            params.append(limit)

            cursor.execute(query, params)
            attendances = cursor.fetchall()

            return jsonify({
                'success': True,
                'data': attendances,
                'total': len(attendances)
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        print(f"Error in get_attendance_filter: {str(e)}")
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/attendance/statistics', methods=['GET'])
def get_attendance_statistics():
    """Lấy báo cáo thống kê điểm danh theo lớp"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Lấy các tham số từ query
            date_from_str = request.args.get('date_from')
            date_to_str = request.args.get('date_to')

            # Convert string to date object
            try:
                if date_from_str:
                    date_from = datetime.strptime(date_from_str, '%Y-%m-%d').date()
                else:
                    date_from = datetime.now().date()

                if date_to_str:
                    date_to = datetime.strptime(date_to_str, '%Y-%m-%d').date()
                else:
                    date_to = datetime.now().date()
            except ValueError:
                date_from = datetime.now().date()
                date_to = datetime.now().date()

            # Query thống kê theo lớp
            # Chỉ lấy sinh viên đã điểm danh trong khoảng ngày được chỉ định
            query = """
                SELECT
                    s.class_name,
                    COUNT(DISTINCT s.id) as total_students,
                    COUNT(DISTINCT CASE WHEN a.id IS NOT NULL AND a.attendance_date BETWEEN %s AND %s THEN s.id END) as attended_students
                FROM students s
                LEFT JOIN attendance_history a ON s.id = a.student_id
                WHERE s.status = 1
                GROUP BY s.class_name
                ORDER BY s.class_name
            """

            cursor.execute(query, (date_from, date_to))
            statistics = cursor.fetchall()

            return jsonify({
                'success': True,
                'data': statistics,
                'total': len(statistics)
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        print(f"Error in get_attendance_statistics: {str(e)}")
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

@app.route('/api/attendance/class-detail', methods=['GET'])
def get_class_attendance_detail():
    """Lấy chi tiết điểm danh của một lớp"""
    try:
        connection = connect_database()
        if not connection:
            return jsonify({
                'success': False,
                'message': 'Lỗi kết nối database'
            }), 500

        try:
            cursor = connection.cursor(dictionary=True)

            # Lấy các tham số từ query
            class_name = request.args.get('class_name')
            date_from = request.args.get('date_from')
            date_to = request.args.get('date_to')

            if not class_name:
                return jsonify({
                    'success': False,
                    'message': 'Thiếu tham số class_name'
                }), 400

            # Nếu không có ngày, sử dụng ngày hiện tại
            if not date_from or not date_to:
                today = datetime.now().date()
                date_from = date_from or today
                date_to = date_to or today

            # Query chi tiết sinh viên trong lớp - chỉ lấy lần điểm danh gần nhất của mỗi sinh viên
            query = """
                SELECT
                    s.student_code,
                    s.full_name,
                    CASE WHEN latest_attendance.id IS NOT NULL THEN 1 ELSE 0 END as attended,
                    latest_attendance.addtime as attendance_time
                FROM students s
                LEFT JOIN (
                    SELECT
                        a1.student_id,
                        a1.id,
                        a1.addtime
                    FROM attendance_history a1
                    INNER JOIN (
                        SELECT
                            student_id,
                            MAX(addtime) as max_time
                        FROM attendance_history
                        WHERE attendance_date BETWEEN %s AND %s
                        GROUP BY student_id
                    ) a2 ON a1.student_id = a2.student_id AND a1.addtime = a2.max_time
                    WHERE a1.attendance_date BETWEEN %s AND %s
                ) latest_attendance ON s.id = latest_attendance.student_id
                WHERE s.class_name = %s AND s.status = 1
                ORDER BY s.student_code
            """

            cursor.execute(query, (date_from, date_to, date_from, date_to, class_name))
            students = cursor.fetchall()

            return jsonify({
                'success': True,
                'data': students,
                'total': len(students)
            })

        finally:
            cursor.close()
            connection.close()

    except Exception as e:
        print(f"Error in get_class_attendance_detail: {str(e)}")
        return jsonify({
            'success': False,
            'message': 'Lỗi server nội bộ'
        }), 500

# =====================================================
# ROUTES SERVE STATIC FILES VÀ FRONTEND
# =====================================================

@app.route('/')
def index():
    """Trang chủ - Hiển thị giao diện điểm danh tự động"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang login
        return redirect('/login')

    # Đã login → hiển thị dashboard
    return send_from_directory(app.static_folder, 'dashboard.html')

@app.route('/login')
def login_page():
    """Trang đăng nhập"""
    # Nếu đã login rồi thì redirect về trang chủ
    if session.get('logged_in') and session.get('user_id'):
        return redirect('/')

    return send_from_directory(app.static_folder, 'home.html')

@app.route('/admin')
def admin_dashboard():
    """Dashboard quản trị - yêu cầu đăng nhập"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang login
        return redirect('/login')

    # Đã login → hiển thị dashboard
    return send_from_directory(app.static_folder, 'dashboard.html')

# Giữ lại các route cũ để tương thích ngược
@app.route('/home.html')
def old_login_page():
    """Trang đăng nhập (route cũ)"""
    return redirect('/login')

@app.route('/index.html')
def old_dashboard():
    """Dashboard (route cũ)"""
    return send_from_directory(app.static_folder, 'dashboard.html')

@app.route('/dashboard')
def dashboard_redirect():
    """Redirect dashboard cũ"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        return redirect('/login')

    return send_from_directory(app.static_folder, 'dashboard.html')

@app.route('/dashboard.html')
def dashboard_page():
    """Trang dashboard - yêu cầu đăng nhập"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang chủ (sẽ hiển thị login)
        return redirect('/')

    # Đã login → hiển thị trang dashboard
    return send_from_directory(app.static_folder, 'dashboard.html')

@app.route('/classes.html')
def classes_page():
    """Trang quản lý lớp học - yêu cầu đăng nhập"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang chủ (sẽ hiển thị login)
        return redirect('/')

    # Đã login → hiển thị trang quản lý lớp học
    return send_from_directory(app.static_folder, 'classes.html')

@app.route('/users.html')
def users_page():
    """Trang quản lý người dùng - yêu cầu đăng nhập"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang chủ (sẽ hiển thị login)
        return redirect('/')

    # Đã login → hiển thị trang quản lý người dùng
    return send_from_directory(app.static_folder, 'users.html')

import os

import os
import mysql.connector  # hoặc thư viện kết nối MySQL bạn dùng

def check_table_exists(connection, table_name):
    cursor = connection.cursor()
    cursor.execute("""
        SELECT COUNT(*)
        FROM information_schema.tables 
        WHERE table_schema = DATABASE() AND table_name = %s
    """, (table_name,))
    exists = cursor.fetchone()[0] == 1
    cursor.close()
    return exists

def initialize_database():
    connection = connect_database()
    if not connection:
        print("Không thể kết nối MySQL để khởi tạo DB")
        return False
    
    if check_table_exists(connection, 'students'):
        print("✅ Bảng đã tồn tại, không cần khởi tạo lại.")
        connection.close()
        return True
    
    cursor = connection.cursor()
    try:
        base_dir = os.path.dirname(os.path.abspath(__file__))  
        sql_file_path = os.path.join(base_dir, 'database', 'db_ktx.sql')

        with open(sql_file_path, 'r', encoding='utf-8') as f:
            sql_commands = f.read()
        
        sql_statements = sql_commands.split(';')
        
        for statement in sql_statements:
            stmt = statement.strip()
            if stmt:
                cursor.execute(stmt)
        
        connection.commit()
        print("✅ Đã khởi tạo CSDL và bảng từ file SQL")
        return True
    except Exception as e:
        print(f"❌ Lỗi khởi tạo DB: {e}")
        return False
    finally:
        cursor.close()
        connection.close()

@app.route('/profile.html')
def profile_page():
    """Trang thông tin thành viên - yêu cầu đăng nhập"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang chủ (sẽ hiển thị login)
        return redirect('/')

    # Đã login → hiển thị trang thông tin thành viên
    return send_from_directory(app.static_folder, 'profile.html')

@app.route('/change-password.html')
def change_password_page():
    """Trang đổi mật khẩu - yêu cầu đăng nhập"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang chủ (sẽ hiển thị login)
        return redirect('/')

    # Đã login → hiển thị trang đổi mật khẩu
    return send_from_directory(app.static_folder, 'change_password.html')

@app.route('/attendance-history.html')
def attendance_history_page():
    """Trang lịch sử điểm danh - yêu cầu đăng nhập"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang chủ (sẽ hiển thị login)
        return redirect('/')

    # Đã login → hiển thị trang lịch sử điểm danh
    return send_from_directory(app.static_folder, 'attendance-history.html')

@app.route('/student.html')
def student_page():
    """Trang quản lý sinh viên - yêu cầu đăng nhập"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang chủ (sẽ hiển thị login)
        return redirect('/')

    # Đã login → hiển thị trang quản lý sinh viên
    return send_from_directory(app.static_folder, 'student.html')

@app.route('/statistics.html')
def statistics_page():
    """Trang báo cáo thống kê - yêu cầu đăng nhập"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang chủ (sẽ hiển thị login)
        return redirect('/')

    # Đã login → hiển thị trang báo cáo thống kê
    return send_from_directory(app.static_folder, 'statistics.html')

@app.route('/admin-camera-config.html')
def admin_camera_config_page():
    """Trang cấu hình camera - yêu cầu đăng nhập"""
    # Kiểm tra authentication
    if not session.get('logged_in') or not session.get('user_id'):
        # Chưa login → redirect về trang chủ (sẽ hiển thị login)
        return redirect('/')

    # Đã login → hiển thị trang cấu hình camera
    return send_from_directory(app.static_folder, 'admin-camera-config.html')

@app.route('/attendance-public.html')
def attendance_public_page():
    """Trang điểm danh công khai - KHÔNG CẦN ĐĂNG NHẬP"""
    return send_from_directory(app.static_folder, 'attendance-public.html')

@app.route('/test-attendance-public.html')
def test_attendance_public_page():
    """Trang test điểm danh công khai - KHÔNG CẦN ĐĂNG NHẬP"""
    return send_from_directory('.', 'test-attendance-public.html')

@app.route('/css/<path:filename>')
def serve_css(filename):
    """Serve CSS files"""
    return send_from_directory(os.path.join(app.static_folder, 'css'), filename)

@app.route('/js/<path:filename>')
def serve_js(filename):
    """Serve JavaScript files"""
    return send_from_directory(os.path.join(app.static_folder, 'js'), filename)

@app.route('/images/<path:filename>')
def serve_images(filename):
    """Serve image files"""
    return send_from_directory(os.path.join(app.static_folder, 'images'), filename)

@app.route('/datasets/<path:filename>')
def serve_datasets(filename):
    """Serve dataset files (images from datasets folder)"""
    return send_from_directory('datasets', filename)

# Đăng ký các route menu
register_menu_routes(app)

if __name__ == '__main__':
    # Import thêm datetime và timedelta
    from datetime import datetime, timedelta

    # Khởi tạo DB nếu cần
    initialize_database()

    print("🚀 Starting Face Recognition + Dormitory API...")

    print("📋 Available endpoints:")
    print("   GET  / - Trang chủ (login nếu chưa đăng nhập, dashboard nếu đã đăng nhập)")
    print("   GET  /home.html - Trang đăng nhập")
    print("   GET  /index.html - Dashboard (yêu cầu đăng nhập)")
    print("   GET  /users.html - 👥 Quản lý người dùng (yêu cầu đăng nhập)")
    print("   GET  /classes.html - 📚 Quản lý lớp học (yêu cầu đăng nhập)")
    print("   GET  /profile.html - 👤 Thông tin thành viên (yêu cầu đăng nhập)")
    print("   GET  /change-password.html - 🔑 Đổi mật khẩu (yêu cầu đăng nhập)")
    print("   GET  /api/test - Test connection")
    print("   POST /api/recognize - Face recognition")
    print("   POST /api/training - 🧠 Training model")
    print("   POST /api/login - Login")
    print("   POST /api/logout - Logout")
    print("   POST /api/change-password - 🔑 Change admin password")
    print("   GET  /api/check-session - Check session status")
    print("   GET  /api/students - Get students list")
    print("   GET  /api/students/<id> - Get student details")
    print("   POST /api/students - Create new student")
    print("   PUT  /api/students/<id> - Update student")
    print("   DELETE /api/students/<id> - Delete student")
    print("   GET  /api/students/<code>/check-images - Check existing images")
    print("   GET  /api/access-logs - Get access logs")
    print("   POST /api/access-logs - Create access log")
    print("   GET  /api/classes - 📚 Get classes list")
    print("   GET  /api/classes/<id> - 📚 Get class details")
    print("   POST /api/classes - 📚 Create new class")
    print("   PUT  /api/classes/<id> - 📚 Update class")
    print("   DELETE /api/classes/<id> - 📚 Delete class")
    print("   GET  /api/admin-accounts - 👥 Get admin accounts list")
    print("   GET  /api/admin-accounts/<id> - 👥 Get admin account details")
    print("   POST /api/admin-accounts - 👥 Create new admin account")
    print("   PUT  /api/admin-accounts/<id> - 👥 Update admin account")
    print("   DELETE /api/admin-accounts/<id> - 👥 Delete admin account")
    print("🌐 Server running on http://localhost:5001")
    print("🔑 Default login: admin / password")
    print("� Truy cập http://localhost:5001 để sử dụng hệ thống")

    app.run(
        host=API_CONFIG['host'],
        port=API_CONFIG['port'],
        debug=False,  # Tắt debug mode để tránh lỗi
        use_reloader=False,  # Tắt auto-reload
        threaded=True  # Cho phép xử lý nhiều request đồng thời
    )
