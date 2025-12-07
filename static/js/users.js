// Users Management JavaScript

let currentPage = 1;
let totalPages = 1;
let usersPerPage = 10;
let allUsers = [];
let filteredUsers = [];
let deleteUserId = null;
let currentUserId = null; // ID của user đang đăng nhập

// Load separate HTML sections
function loadSectionHTML(url, containerId) {
    return fetch(url)
        .then(response => response.text())
        .then(html => {
            document.getElementById(containerId).innerHTML = html;
            // Execute scripts in loaded HTML
            const scripts = document.getElementById(containerId).querySelectorAll('script');
            scripts.forEach(script => {
                const newScript = document.createElement('script');
                newScript.textContent = script.textContent;
                document.body.appendChild(newScript);
            });
        });
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', function() {
    // Load menu first
    loadSectionHTML('/static/menu.html', 'menu-container')
        .then(() => {
            checkSession();
            loadUsers();
            setupEventListeners();
        })
        .catch(error => {
            console.error('Error loading menu:', error);
            checkSession();
            loadUsers();
            setupEventListeners();
        });
});

// Check session
function checkSession() {
    fetch('/api/check-session')
        .then(response => response.json())
        .then(data => {
            if (!data.logged_in) {
                window.location.href = '/home.html';
            } else {
                document.getElementById('admin-name').textContent = data.user.username || 'Admin';
                currentUserId = data.user.id; // Lưu ID của user hiện tại
            }
        })
        .catch(error => {
            console.error('Error checking session:', error);
            window.location.href = '/home.html';
        });
}

// Setup event listeners
function setupEventListeners() {
    // Search input
    document.getElementById('search-input').addEventListener('input', function() {
        filterUsers();
    });

    // Status filter
    document.getElementById('status-filter').addEventListener('change', function() {
        filterUsers();
    });

    // Mobile menu toggle
    const mobileMenuToggle = document.getElementById('mobile-menu-toggle');
    const sidebar = document.getElementById('sidebar');

    if (mobileMenuToggle) {
        mobileMenuToggle.addEventListener('click', function() {
            sidebar.classList.toggle('active');
        });
    }

    // Logout button
    const logoutBtn = document.querySelector('.menu-item.logout');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', function(e) {
            e.preventDefault();
            logout();
        });
    }

    // Close modal when clicking outside
    window.onclick = function(event) {
        const userModal = document.getElementById('user-modal');
        const deleteModal = document.getElementById('delete-modal');

        if (event.target == userModal) {
            closeUserModal();
        }
        if (event.target == deleteModal) {
            closeDeleteModal();
        }
    };
}

// Load users from API
function loadUsers() {
    fetch('/api/admin-accounts')
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                allUsers = data.data || [];
                filteredUsers = [...allUsers];
                updateStatistics();
                displayUsers();
            } else {
                showError('Không thể tải danh sách người dùng');
            }
        })
        .catch(error => {
            console.error('Error loading users:', error);
            showError('Lỗi kết nối đến server');
        });
}

// Update statistics
function updateStatistics() {
    const total = allUsers.length;
    const active = allUsers.filter(u => u.status == 1).length;
    const inactive = allUsers.filter(u => u.status == 0).length;
    
    // Calculate new users this month
    const now = new Date();
    const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const newUsers = allUsers.filter(u => {
        const createdDate = new Date(u.created_time * 1000);
        return createdDate >= firstDayOfMonth;
    }).length;

    document.getElementById('total-users').textContent = total;
    document.getElementById('active-users').textContent = active;
    document.getElementById('inactive-users').textContent = inactive;
    document.getElementById('new-users').textContent = newUsers;
}

// Filter users
function filterUsers() {
    const searchTerm = document.getElementById('search-input').value.toLowerCase();
    const statusFilter = document.getElementById('status-filter').value;

    filteredUsers = allUsers.filter(user => {
        const matchesSearch = !searchTerm ||
            user.username.toLowerCase().includes(searchTerm) ||
            user.full_name.toLowerCase().includes(searchTerm) ||
            (user.role && user.role.toLowerCase().includes(searchTerm)) ||
            (user.email && user.email.toLowerCase().includes(searchTerm));

        const matchesStatus = !statusFilter || user.status == statusFilter;

        return matchesSearch && matchesStatus;
    });

    currentPage = 1;
    displayUsers();
}

// Display users in table
function displayUsers() {
    const tbody = document.getElementById('users-table-body');
    
    if (filteredUsers.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" class="text-center">
                    <i class="fas fa-inbox"></i> Không có dữ liệu
                </td>
            </tr>
        `;
        updatePagination();
        return;
    }

    // Calculate pagination
    totalPages = Math.ceil(filteredUsers.length / usersPerPage);
    const startIndex = (currentPage - 1) * usersPerPage;
    const endIndex = startIndex + usersPerPage;
    const usersToDisplay = filteredUsers.slice(startIndex, endIndex);

    // Generate table rows
    tbody.innerHTML = usersToDisplay.map((user, index) => `
        <tr>
            <td>${startIndex + index + 1}</td>
            <td><strong>${user.username}</strong></td>
            <td>${user.full_name}</td>
            <td>${user.role || 'admin'}</td>
            <td>${user.email || '-'}</td>
            <td>${user.phone || '-'}</td>
            <td>${formatDate(user.last_login)}</td>
            <td>
                <span class="status-badge ${user.status == 1 ? 'status-active' : 'status-inactive'}">
                    ${user.status == 1 ? 'Hoạt động' : 'Không hoạt động'}
                </span>
            </td>
            <td>
                <div class="action-buttons">
                    <button class="btn btn-sm btn-info" onclick="openPermissionsModal(${user.id})" title="Quản lý quyền" data-permission="users.permissions">
                        <i class="fas fa-key"></i>
                    </button>
                    <button class="btn btn-sm btn-primary"
                            onclick="editUser(${user.id})"
                            title="${user.id === currentUserId ? 'Sửa thông tin của tôi' : 'Sửa'}"
                            ${user.id === currentUserId ? '' : 'data-permission="users.edit"'}>
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn btn-sm btn-danger" onclick="deleteUser(${user.id}, '${user.full_name}')" title="Xóa" data-permission="users.delete">
                        <i class="fas fa-trash"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');

    updatePagination();

    // Apply permissions to newly created buttons
    if (typeof applyPermissionsToUI === 'function') {
        applyPermissionsToUI();
    }
}

// Format date from timestamp
function formatDate(timestamp) {
    if (!timestamp) return '-';
    const date = new Date(timestamp * 1000);
    return date.toLocaleString('vi-VN');
}

// Update pagination
function updatePagination() {
    const pagination = document.getElementById('pagination');
    
    if (totalPages <= 1) {
        pagination.innerHTML = '';
        return;
    }

    pagination.innerHTML = `
        <button onclick="changePage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}>
            <i class="fas fa-chevron-left"></i> Trước
        </button>
        <span class="page-info">Trang ${currentPage} / ${totalPages}</span>
        <button onclick="changePage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}>
            Sau <i class="fas fa-chevron-right"></i>
        </button>
    `;
}

// Change page
function changePage(page) {
    if (page < 1 || page > totalPages) return;
    currentPage = page;
    displayUsers();
}

// Refresh user list
function refreshUserList() {
    loadUsers();
    showSuccess('Đã làm mới danh sách');
}

// Open add user modal
async function openAddUserModal() {
    document.getElementById('modal-title').innerHTML = '<i class="fas fa-user-plus"></i> Thêm người dùng mới';
    document.getElementById('user-form').reset();
    document.getElementById('user-id').value = '';
    document.getElementById('status').value = '1';
    document.getElementById('role').value = 'staff'; // Default role
    document.getElementById('password').setAttribute('required', 'required');

    // Load permissions
    await loadPermissionsInModal();

    // Apply default role permissions
    handleRoleChange();

    document.getElementById('user-modal').style.display = 'block';
}

// Edit user
async function editUser(userId) {
    const user = allUsers.find(u => u.id === userId);
    if (!user) {
        showError('Không tìm thấy người dùng');
        return;
    }

    const isEditingSelf = (userId === currentUserId);

    document.getElementById('modal-title').innerHTML = isEditingSelf
        ? '<i class="fas fa-user-edit"></i> Chỉnh sửa thông tin của tôi'
        : '<i class="fas fa-edit"></i> Chỉnh sửa người dùng';

    document.getElementById('user-id').value = user.id;
    document.getElementById('username').value = user.username;
    document.getElementById('full-name').value = user.full_name;
    document.getElementById('role').value = user.role || 'admin';
    document.getElementById('email').value = user.email || '';
    document.getElementById('phone').value = user.phone || '';
    document.getElementById('status').value = user.status;

    // Ẩn trường mật khẩu khi edit (không bắt buộc)
    document.getElementById('password').value = '';
    document.getElementById('password').removeAttribute('required');

    // Nếu đang sửa thông tin của chính mình
    if (isEditingSelf) {
        // Disable các field không được phép sửa
        document.getElementById('username').disabled = true;
        document.getElementById('role').disabled = true;
        document.getElementById('status').disabled = true;

        // Ẩn phần permissions
        const permissionsSection = document.getElementById('permissions-section');
        if (permissionsSection) {
            permissionsSection.style.display = 'none';
        }
    } else {
        // Enable tất cả field
        document.getElementById('username').disabled = false;
        document.getElementById('role').disabled = false;
        document.getElementById('status').disabled = false;

        // Hiện phần permissions
        const permissionsSection = document.getElementById('permissions-section');
        if (permissionsSection) {
            permissionsSection.style.display = 'block';
        }

        // Load permissions
        await loadPermissionsInModal();

        // Load user's current permissions
        await loadUserPermissionsInModal(user);
    }

    document.getElementById('user-modal').style.display = 'block';
}

// Close user modal
function closeUserModal() {
    document.getElementById('user-modal').style.display = 'none';
}

// Load permissions in modal
async function loadPermissionsInModal() {
    try {
        const response = await fetch('/api/permissions');
        const result = await response.json();

        if (result.success) {
            window.allPermissionsData = result.data.permissions || {};
            window.allRolesData = result.data.roles || {};
            renderPermissionsCheckboxes();
        }
    } catch (error) {
        console.error('Error loading permissions:', error);
        document.getElementById('permissions-container').innerHTML =
            '<p style="color: red; text-align: center;">Lỗi tải danh sách quyền</p>';
    }
}

// Render permissions checkboxes
function renderPermissionsCheckboxes() {
    const container = document.getElementById('permissions-container');
    let html = '';

    for (const [module, moduleData] of Object.entries(window.allPermissionsData)) {
        html += `
            <div class="permission-module" style="margin-bottom: 15px; padding: 12px; background: #f8f9fa; border-radius: 6px; border-left: 3px solid #4CAF50;">
                <h4 style="margin: 0 0 10px 0; color: #333; font-size: 14px; font-weight: 600;">
                    ${moduleData.name}
                </h4>
        `;

        for (const perm of moduleData.permissions) {
            html += `
                <div class="permission-item" style="margin: 6px 0;">
                    <label style="display: flex; align-items: center; cursor: pointer; font-size: 13px;">
                        <input type="checkbox"
                               class="permission-checkbox"
                               value="${perm.key}"
                               style="margin-right: 8px; width: 16px; height: 16px; cursor: pointer;">
                        <span>${perm.description}</span>
                    </label>
                </div>
            `;
        }

        html += `</div>`;
    }

    container.innerHTML = html;
}

// Handle role change
function handleRoleChange() {
    const roleSelect = document.getElementById('role');
    const selectedRole = roleSelect.value;

    if (selectedRole && window.allRolesData && window.allRolesData[selectedRole]) {
        const rolePermissions = window.allRolesData[selectedRole].permissions;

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

// Load user's current permissions in modal
async function loadUserPermissionsInModal(user) {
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

    // If no custom permissions, use role permissions
    if (userPermissions.length === 0 && user.role && window.allRolesData[user.role]) {
        userPermissions = window.allRolesData[user.role].permissions;
    }

    // Uncheck all first
    document.querySelectorAll('.permission-checkbox').forEach(cb => {
        cb.checked = false;
    });

    // Check user's permissions
    userPermissions.forEach(perm => {
        const checkbox = document.querySelector(`.permission-checkbox[value="${perm}"]`);
        if (checkbox) {
            checkbox.checked = true;
        }
    });
}

// Get selected permissions from checkboxes
function getSelectedPermissions() {
    const checkedPermissions = [];
    document.querySelectorAll('.permission-checkbox:checked').forEach(cb => {
        checkedPermissions.push(cb.value);
    });
    return checkedPermissions;
}

// Save user (add or update)
function saveUser() {
    const userId = document.getElementById('user-id').value;
    const username = document.getElementById('username').value.trim();
    const fullName = document.getElementById('full-name').value.trim();
    const password = document.getElementById('password').value.trim();

    const isEditingSelf = (userId && parseInt(userId) === currentUserId);

    // Validation
    if (!fullName) {
        showError('Vui lòng nhập họ và tên');
        return;
    }

    // Khi thêm mới, mật khẩu là bắt buộc
    if (!userId && !password) {
        showError('Vui lòng nhập mật khẩu');
        return;
    }

    // Nếu đang sửa thông tin của chính mình
    if (isEditingSelf) {
        const userData = {
            full_name: fullName,
            email: document.getElementById('email').value.trim(),
            phone: document.getElementById('phone').value.trim()
        };

        // Chỉ gửi password nếu có nhập
        if (password) {
            userData.password = password;
        }

        fetch('/api/my-profile', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(userData)
        })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showSuccess('Cập nhật thông tin thành công');
                closeUserModal();
                loadUsers();

                // Cập nhật tên hiển thị
                document.getElementById('admin-name').textContent = fullName;
            } else {
                showError(data.message || 'Có lỗi xảy ra');
            }
        })
        .catch(error => {
            console.error('Error saving profile:', error);
            showError('Lỗi kết nối đến server');
        });

        return;
    }

    // Nếu không phải sửa thông tin của chính mình (admin sửa user khác)
    if (!username) {
        showError('Vui lòng nhập tên đăng nhập');
        return;
    }

    // Get selected permissions
    const selectedPermissions = getSelectedPermissions();

    const userData = {
        username: username,
        full_name: fullName,
        email: document.getElementById('email').value.trim(),
        phone: document.getElementById('phone').value.trim(),
        role: document.getElementById('role').value,
        status: parseInt(document.getElementById('status').value),
        permissions: selectedPermissions
    };

    // Chỉ gửi password nếu có nhập (khi thêm mới hoặc đổi mật khẩu)
    if (password) {
        userData.password = password;
    }

    const url = userId ? `/api/admin-accounts/${userId}` : '/api/admin-accounts';
    const method = userId ? 'PUT' : 'POST';

    fetch(url, {
        method: method,
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(userData)
    })
    .then(response => response.json())
    .then(data => {
        if (data.success) {
            showSuccess(userId ? 'Cập nhật người dùng thành công' : 'Thêm người dùng thành công');
            closeUserModal();
            loadUsers();
        } else {
            showError(data.message || 'Có lỗi xảy ra');
        }
    })
    .catch(error => {
        console.error('Error saving user:', error);
        showError('Lỗi kết nối đến server');
    });
}

// Delete user
function deleteUser(userId, userName) {
    deleteUserId = userId;
    document.getElementById('delete-user-name').textContent = userName;
    document.getElementById('delete-modal').style.display = 'block';
}

// Close delete modal
function closeDeleteModal() {
    document.getElementById('delete-modal').style.display = 'none';
    deleteUserId = null;
}

// Confirm delete
function confirmDelete() {
    if (!deleteUserId) return;

    fetch(`/api/admin-accounts/${deleteUserId}`, {
        method: 'DELETE'
    })
    .then(response => response.json())
    .then(data => {
        if (data.success) {
            showSuccess('Xóa người dùng thành công');
            closeDeleteModal();
            loadUsers();
        } else {
            showError(data.message || 'Có lỗi xảy ra');
        }
    })
    .catch(error => {
        console.error('Error deleting user:', error);
        showError('Lỗi kết nối đến server');
    });
}

// Logout
function logout() {
    if (confirm('Bạn có chắc chắn muốn đăng xuất?')) {
        fetch('/api/logout', { method: 'POST' })
            .then(() => {
                localStorage.removeItem('menuCache');
                window.location.href = '/home.html';
            })
            .catch(error => {
                console.error('Error logging out:', error);
                localStorage.removeItem('menuCache');
                window.location.href = '/home.html';
            });
    }
}

// Show success message
function showSuccess(message) {
    alert(message);
}

// Show error message
function showError(message) {
    alert('Lỗi: ' + message);
}

