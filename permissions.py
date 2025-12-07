# -*- coding: utf-8 -*-
"""
Hệ thống phân quyền cho ứng dụng điểm danh
"""

from functools import wraps
from flask import session, jsonify
import json

# Định nghĩa các quyền trong hệ thống
PERMISSIONS = {
    # Dashboard
    'dashboard.view': 'Xem trang chủ',
    
    # Quản lý sinh viên
    'students.view': 'Xem danh sách sinh viên',
    'students.create': 'Thêm sinh viên mới',
    'students.edit': 'Sửa thông tin sinh viên',
    'students.delete': 'Xóa sinh viên',
    'students.import': 'Import sinh viên từ Excel',
    'students.export': 'Export danh sách sinh viên',
    
    # Quản lý lớp học
    'classes.view': 'Xem danh sách lớp học',
    'classes.create': 'Thêm lớp học mới',
    'classes.edit': 'Sửa thông tin lớp học',
    'classes.delete': 'Xóa lớp học',
    
    # Quản lý người dùng
    'users.view': 'Xem danh sách người dùng',
    'users.create': 'Thêm người dùng mới',
    'users.edit': 'Sửa thông tin người dùng',
    'users.delete': 'Xóa người dùng',
    'users.permissions': 'Quản lý quyền người dùng',
    'profile.view': 'Thông tin người dùng',
    
    # Điểm danh
    'attendance.view': 'Xem danh sách điểm danh',
    'attendance.create': 'Tạo điểm danh mới',
    'attendance.edit': 'Sửa thông tin điểm danh',
    'attendance.delete': 'Xóa điểm danh',
    
    # Lịch sử ra/vào
    'access_logs.view': 'Xem lịch sử ra/vào',
    'access_logs.delete': 'Xóa lịch sử ra/vào',
    
    # Báo cáo thống kê
    'reports.view': 'Xem báo cáo thống kê',
    'reports.export': 'Export báo cáo',
    
    # Training
    'training.execute': 'Thực hiện training model',
    
    # Cài đặt hệ thống
    'settings.view': 'Xem cài đặt hệ thống',
    'settings.edit': 'Sửa cài đặt hệ thống',

    # Quản lý camera
    # 'camera.view': 'Xem danh sách camera',
    # 'camera.config': 'Cấu hình camera',
    # 'camera.add': 'Thêm camera mới',
    # 'camera.edit': 'Sửa thông tin camera',
    # 'camera.delete': 'Xóa camera',
}

# Định nghĩa các vai trò và quyền mặc định
ROLES = {
    'admin': {
        'name': 'Quản trị viên',
        'description': 'Có toàn quyền trên hệ thống',
        'permissions': list(PERMISSIONS.keys())  # Tất cả quyền
    },
    'manager': {
        'name': 'Quản lý',
        'description': 'Quản lý sinh viên, lớp học và điểm danh',
        'permissions': [
            'dashboard.view',
            'students.view', 'students.create', 'students.edit', 'students.import', 'students.export',
            'classes.view', 'classes.create', 'classes.edit',
            'attendance.view', 'attendance.create', 'attendance.edit',
            'access_logs.view',
            'reports.view', 'reports.export',
            'training.execute',
            'profile.view'
        ]
    },
    'staff': {
        'name': 'Nhân viên',
        'description': 'Xem thông tin và điểm danh',
        'permissions': [
            'dashboard.view',
            'students.view',
            'classes.view',
            'attendance.view', 'attendance.create',
            'access_logs.view',
            'reports.view',
            'profile.view'
        ]
    },
    'viewer': {
        'name': 'Người xem',
        'description': 'Chỉ xem thông tin, không chỉnh sửa',
        'permissions': [
            'dashboard.view',
            'students.view',
            'classes.view',
            'attendance.view',
            'access_logs.view',
            'reports.view',
            'profile.view'
        ]
    }
}


def get_user_permissions(user_id, connection):
    """
    Lấy danh sách quyền của người dùng từ database
    
    Args:
        user_id: ID của người dùng
        connection: Kết nối database
        
    Returns:
        list: Danh sách quyền của người dùng
    """
    try:
        cursor = connection.cursor(dictionary=True)
        query = "SELECT role, permissions FROM attendance_admin_accounts WHERE id = %s AND status = 1"
        cursor.execute(query, (user_id,))
        user = cursor.fetchone()
        cursor.close()
        
        if not user:
            return []
        
        # Nếu có permissions tùy chỉnh trong database
        if user['permissions']:
            try:
                # Thử parse JSON
                if isinstance(user['permissions'], str):
                    custom_permissions = json.loads(user['permissions'])
                else:
                    custom_permissions = user['permissions']
                
                # Nếu là list, trả về trực tiếp
                if isinstance(custom_permissions, list):
                    return custom_permissions
                # Nếu là dict (format cũ), lấy các key có value = true
                elif isinstance(custom_permissions, dict):
                    return [k for k, v in custom_permissions.items() if v]
            except:
                pass
        
        # Nếu không có permissions tùy chỉnh, lấy theo role
        role = user.get('role', 'viewer')
        if role in ROLES:
            return ROLES[role]['permissions']
        
        return []
        
    except Exception as e:
        print(f"Error getting user permissions: {e}")
        return []


def has_permission(permission):
    """
    Decorator kiểm tra quyền truy cập
    
    Args:
        permission: Tên quyền cần kiểm tra (vd: 'students.create')
        
    Returns:
        Decorator function
    """
    def decorator(f):
        @wraps(f)
        def decorated_function(*args, **kwargs):
            # Kiểm tra đăng nhập
            if not session.get('logged_in') or not session.get('user_id'):
                return jsonify({
                    'success': False,
                    'message': 'Vui lòng đăng nhập'
                }), 401
            
            # Lấy quyền của user từ session
            user_permissions = session.get('permissions', [])
            
            # Kiểm tra quyền
            if permission not in user_permissions:
                return jsonify({
                    'success': False,
                    'message': 'Bạn không có quyền thực hiện chức năng này',
                    'required_permission': permission
                }), 403
            
            return f(*args, **kwargs)
        return decorated_function
    return decorator


def check_permission(permission, user_permissions=None):
    """
    Kiểm tra xem user có quyền hay không
    
    Args:
        permission: Tên quyền cần kiểm tra
        user_permissions: Danh sách quyền của user (nếu None sẽ lấy từ session)
        
    Returns:
        bool: True nếu có quyền, False nếu không
    """
    if user_permissions is None:
        user_permissions = session.get('permissions', [])
    
    return permission in user_permissions


def get_role_permissions(role):
    """
    Lấy danh sách quyền mặc định của một vai trò
    
    Args:
        role: Tên vai trò (admin, manager, staff, viewer)
        
    Returns:
        list: Danh sách quyền
    """
    if role in ROLES:
        return ROLES[role]['permissions']
    return []


def format_permissions_for_ui(permissions):
    """
    Format danh sách quyền để hiển thị trên UI
    
    Args:
        permissions: Danh sách quyền (list hoặc dict)
        
    Returns:
        dict: Quyền được nhóm theo module
    """
    if isinstance(permissions, dict):
        permissions = [k for k, v in permissions.items() if v]
    
    grouped = {}
    for perm in permissions:
        if '.' in perm:
            module, action = perm.split('.', 1)
            if module not in grouped:
                grouped[module] = []
            grouped[module].append({
                'key': perm,
                'action': action,
                'description': PERMISSIONS.get(perm, action)
            })
    
    return grouped


def get_all_permissions_grouped():
    """
    Lấy tất cả quyền trong hệ thống, nhóm theo module
    
    Returns:
        dict: Quyền được nhóm theo module
    """
    grouped = {}
    for perm_key, perm_desc in PERMISSIONS.items():
        if '.' in perm_key:
            module, action = perm_key.split('.', 1)
            if module not in grouped:
                grouped[module] = {
                    'name': module.capitalize(),
                    'permissions': []
                }
            grouped[module]['permissions'].append({
                'key': perm_key,
                'action': action,
                'description': perm_desc
            })
    
    return grouped

