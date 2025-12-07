// Permissions Management JavaScript

let currentUserPermissions = [];
let allPermissions = {};
let allRoles = {};

// Load user permissions on page load
document.addEventListener('DOMContentLoaded', function() {
    loadUserPermissions();
});

// Load current user permissions
async function loadUserPermissions() {
    try {
        const response = await fetch('/api/user-permissions');
        const result = await response.json();
        
        if (result.success) {
            currentUserPermissions = result.data.permissions || [];
            console.log('User permissions loaded:', currentUserPermissions);
            
            // Apply permissions to UI
            applyPermissionsToUI();
        }
    } catch (error) {
        console.error('Error loading user permissions:', error);
    }
}

// Check if user has permission
function hasPermission(permission) {
    return currentUserPermissions.includes(permission);
}

// Apply permissions to UI elements
function applyPermissionsToUI() {
    // Show/hide ALL elements with data-permission attribute (including menu items)
    document.querySelectorAll('[data-permission]').forEach(element => {
        const requiredPermission = element.getAttribute('data-permission');
        if (requiredPermission && hasPermission(requiredPermission)) {
            // Có quyền → Thêm class để CSS hiện element
            element.classList.add('permission-granted');
            element.classList.remove('permission-hidden');
        } else if (requiredPermission) {
            // Không có quyền → Giữ nguyên ẩn
            element.classList.remove('permission-granted');
            element.classList.add('permission-hidden');
        }
    });
}

// Show permission denied message
function showPermissionDenied(message = 'Bạn không có quyền thực hiện chức năng này') {
    alert(message);
}

// Load all permissions for management
async function loadAllPermissions() {
    try {
        const response = await fetch('/api/permissions');
        const result = await response.json();
        
        if (result.success) {
            allPermissions = result.data.permissions || {};
            allRoles = result.data.roles || {};
            return true;
        }
        return false;
    } catch (error) {
        console.error('Error loading all permissions:', error);
        return false;
    }
}

// Open permissions modal for user
async function openPermissionsModal(userId) {
    console.log('openPermissionsModal called with userId:', userId);

    if (!hasPermission('users.permissions')) {
        console.log('User does not have users.permissions');
        showPermissionDenied();
        return;
    }

    console.log('Loading all permissions...');
    // Load all permissions first
    await loadAllPermissions();

    // Load user data
    try {
        console.log('Fetching user data from /api/admin-accounts/' + userId);
        const response = await fetch(`/api/admin-accounts/${userId}`);
        const result = await response.json();

        console.log('User data response:', result);

        if (result.success) {
            const user = result.data;
            console.log('Showing permissions editor for user:', user);
            showPermissionsEditor(user);
        } else {
            alert('Lỗi: ' + result.message);
        }
    } catch (error) {
        console.error('Error loading user data:', error);
        alert('Lỗi tải dữ liệu người dùng: ' + error.message);
    }
}

// Show permissions editor
function showPermissionsEditor(user) {
    let userPermissions = [];
    
    // Parse user permissions
    if (user.permissions) {
        try {
            if (typeof user.permissions === 'string') {
                userPermissions = JSON.parse(user.permissions);
            } else {
                userPermissions = user.permissions;
            }
            
            // Convert object to array if needed
            if (typeof userPermissions === 'object' && !Array.isArray(userPermissions)) {
                userPermissions = Object.keys(userPermissions).filter(k => userPermissions[k]);
            }
        } catch (e) {
            console.error('Error parsing permissions:', e);
        }
    }
    
    // Build permissions HTML
    let html = `
        <div class="modal" id="permissions-modal" style="display: block;">
            <div class="modal-content" style="max-width: 800px;">
                <div class="modal-header">
                    <h2>Quản lý quyền: ${user.full_name}</h2>
                    <span class="close" onclick="closePermissionsModal()">&times;</span>
                </div>
                <div class="modal-body">
                    <div class="form-group">
                        <label>Vai trò:</label>
                        <select id="user-role" class="form-control" onchange="applyRolePermissions()">
                            <option value="">Tùy chỉnh</option>
    `;
    
    // Add roles
    for (const [roleKey, roleData] of Object.entries(allRoles)) {
        const selected = user.role === roleKey ? 'selected' : '';
        html += `<option value="${roleKey}" ${selected}>${roleData.name} - ${roleData.description}</option>`;
    }
    
    html += `
                        </select>
                    </div>
                    
                    <div class="permissions-list" style="max-height: 400px; overflow-y: auto; margin-top: 20px;">
    `;
    
    // Add permissions by module
    for (const [module, moduleData] of Object.entries(allPermissions)) {
        html += `
            <div class="permission-module" style="margin-bottom: 20px; padding: 15px; background: #f8f9fa; border-radius: 8px;">
                <h4 style="margin-bottom: 10px; color: #333;">${moduleData.name}</h4>
        `;
    
        for (const perm of moduleData.permissions) {
            const checked = userPermissions.includes(perm.key) ? 'checked' : '';
            html += `
                <div class="permission-item" style="margin: 8px 0;">
                    <label style="display: flex; align-items: center; cursor: pointer;">
                        <input type="checkbox" 
                               class="permission-checkbox" 
                               value="${perm.key}" 
                               ${checked}
                               style="margin-right: 10px;">
                        <span>${perm.description}</span>
                    </label>
                </div>
            `;
        }
        
        html += `</div>`;
    }
    
    html += `
                    </div>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="closePermissionsModal()">Hủy</button>
                    <button type="button" class="btn btn-primary" onclick="saveUserPermissions(${user.id})">Lưu quyền</button>
                </div>
            </div>
        </div>
    `;
    
    // Add to page
    const modalContainer = document.createElement('div');
    modalContainer.id = 'permissions-modal-container';
    modalContainer.innerHTML = html;
    document.body.appendChild(modalContainer);
}

// Apply role permissions
function applyRolePermissions() {
    const roleSelect = document.getElementById('user-role');
    const selectedRole = roleSelect.value;
    
    if (selectedRole && allRoles[selectedRole]) {
        const rolePermissions = allRoles[selectedRole].permissions;
        
        // Uncheck all
        document.querySelectorAll('.permission-checkbox').forEach(cb => {
            cb.checked = false;
        });
        
        // Check role permissions
        rolePermissions.forEach(perm => {
            const checkbox = document.querySelector(`.permission-checkbox[value="${perm}"]`);
            if (checkbox) {
                checkbox.checked = true;
            }
        });
    }
}

// Save user permissions
async function saveUserPermissions(userId) {
    console.log('saveUserPermissions called with userId:', userId);

    const checkedPermissions = [];
    document.querySelectorAll('.permission-checkbox:checked').forEach(cb => {
        checkedPermissions.push(cb.value);
    });

    console.log('Checked permissions:', checkedPermissions);

    if (checkedPermissions.length === 0) {
        alert('Vui lòng chọn ít nhất một quyền');
        return;
    }

    // Get selected role
    const roleSelect = document.getElementById('user-role');
    const selectedRole = roleSelect ? roleSelect.value : '';
    console.log('Selected role:', selectedRole);

    try {
        const requestBody = {
            permissions: checkedPermissions
        };

        // Nếu có role được chọn (không phải "Tùy chỉnh"), thêm vào request
        if (selectedRole) {
            requestBody.role = selectedRole;
        }

        const response = await fetch(`/api/admin-accounts/${userId}/permissions`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(requestBody)
        });

        console.log('Response status:', response.status);
        const result = await response.json();
        console.log('Response result:', result);

        if (result.success) {
            alert('Cập nhật quyền thành công');
            closePermissionsModal();

            // Reload users list if function exists
            if (typeof loadUsers === 'function') {
                loadUsers();
            }
        } else {
            alert('Lỗi: ' + result.message);
        }
    } catch (error) {
        console.error('Error saving permissions:', error);
        alert('Lỗi kết nối server: ' + error.message);
    }
}

// Close permissions modal
function closePermissionsModal() {
    const container = document.getElementById('permissions-modal-container');
    if (container) {
        container.remove();
    }
}

// Export functions for global use
window.hasPermission = hasPermission;
window.showPermissionDenied = showPermissionDenied;
window.openPermissionsModal = openPermissionsModal;
window.closePermissionsModal = closePermissionsModal;
window.applyRolePermissions = applyRolePermissions;
window.saveUserPermissions = saveUserPermissions;

