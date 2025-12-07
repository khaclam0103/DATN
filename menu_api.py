# API endpoints cho quản lý menu
# File này chứa các route liên quan đến menu

from flask import jsonify, session, request
from permissions import get_user_permissions, PERMISSIONS
import mysql.connector
from db_config import DB_CONFIG

def connect_database():
    """Kết nối đến database"""
    try:
        connection = mysql.connector.connect(**DB_CONFIG)
        return connection
    except Exception as e:
        print(f"Database connection error: {e}")
        return None

def register_menu_routes(app):
    """Đăng ký các route menu vào Flask app"""
    
    @app.route('/api/menus', methods=['GET'])
    def get_menus():
        """
        Lấy danh sách menu dựa trên quyền của user hiện tại
        Response: JSON array của menu items
        """
        try:
            # Kiểm tra authentication
            if not session.get('logged_in') or not session.get('user_id'):
                return jsonify({
                    'success': False,
                    'message': 'Chưa đăng nhập'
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
                
                # Lấy quyền của user
                user_permissions = get_user_permissions(user_id, connection)
                
                # Lấy tất cả menu items từ database
                query = """
                    SELECT id, name, label, icon, url, permission, parent_id, `order`
                    FROM attendance_menus
                    WHERE status = 1
                    ORDER BY `order` ASC
                """
                cursor.execute(query)
                all_menus = cursor.fetchall()
                
                # Lọc menu dựa trên quyền
                filtered_menus = []
                for menu in all_menus:
                    permission = menu.get('permission', '')
                    
                    # Nếu menu không yêu cầu quyền hoặc user có quyền đó
                    if not permission or permission in user_permissions or permission == 'logout':
                        filtered_menus.append({
                            'id': menu['id'],
                            'name': menu['name'],
                            'label': menu['label'],
                            'icon': menu['icon'],
                            'url': menu['url'],
                            'permission': menu['permission'],
                            'parent_id': menu['parent_id'],
                            'order': menu['order']
                        })
                
                cursor.close()
                connection.close()
                
                return jsonify({
                    'success': True,
                    'data': filtered_menus,
                    'user_permissions': user_permissions
                }), 200
                
            except Exception as e:
                cursor.close()
                connection.close()
                print(f"Error in get_menus: {str(e)}")
                return jsonify({
                    'success': False,
                    'message': f'Lỗi: {str(e)}'
                }), 500
        
        except Exception as e:
            print(f"Error in get_menus: {str(e)}")
            return jsonify({
                'success': False,
                'message': 'Lỗi server nội bộ'
            }), 500
    
    @app.route('/api/menus/all', methods=['GET'])
    def get_all_menus():
        """
        Lấy tất cả menu items (chỉ dành cho admin)
        """
        try:
            # Kiểm tra authentication
            if not session.get('logged_in') or not session.get('user_id'):
                return jsonify({
                    'success': False,
                    'message': 'Chưa đăng nhập'
                }), 401
            
            # Kiểm tra quyền admin
            user_id = session.get('user_id')
            connection = connect_database()
            if not connection:
                return jsonify({
                    'success': False,
                    'message': 'Lỗi kết nối database'
                }), 500
            
            try:
                cursor = connection.cursor(dictionary=True)
                
                # Kiểm tra user có phải admin không
                query = "SELECT role FROM attendance_admin_accounts WHERE id = %s"
                cursor.execute(query, (user_id,))
                user = cursor.fetchone()
                
                if not user or user['role'] != 'admin':
                    cursor.close()
                    connection.close()
                    return jsonify({
                        'success': False,
                        'message': 'Không có quyền truy cập'
                    }), 403
                
                # Lấy tất cả menu
                query = """
                    SELECT * FROM attendance_menus
                    ORDER BY `order` ASC
                """
                cursor.execute(query)
                menus = cursor.fetchall()
                
                cursor.close()
                connection.close()
                
                return jsonify({
                    'success': True,
                    'data': menus
                }), 200
                
            except Exception as e:
                cursor.close()
                connection.close()
                return jsonify({
                    'success': False,
                    'message': f'Lỗi: {str(e)}'
                }), 500
        
        except Exception as e:
            return jsonify({
                'success': False,
                'message': 'Lỗi server nội bộ'
            }), 500

