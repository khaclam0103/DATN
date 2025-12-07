// Global variables
const API_BASE_URL = window.location.origin;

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

// Initialize when DOM is loaded
document.addEventListener("DOMContentLoaded", function () {
    // Load menu first
    loadSectionHTML('/static/menu.html', 'menu-container')
        .then(() => {
            checkAuthentication();
            updateDateTime();
            setInterval(updateDateTime, 1000);
            loadProfileData();
            setupEventListeners();
        })
        .catch(error => {
            console.error('Error loading menu:', error);
            checkAuthentication();
            updateDateTime();
            setInterval(updateDateTime, 1000);
            loadProfileData();
            setupEventListeners();
        });
});

function setupEventListeners() {
    // Mobile menu toggle
    const mobileMenuToggle = document.getElementById('mobile-menu-toggle');
    const sidebar = document.getElementById('sidebar');

    if (mobileMenuToggle && sidebar) {
        mobileMenuToggle.addEventListener('click', function() {
            sidebar.classList.toggle('active');
        });

        document.addEventListener('click', function(e) {
            if (window.innerWidth <= 1200 &&
                !sidebar.contains(e.target) &&
                !mobileMenuToggle.contains(e.target)) {
                sidebar.classList.remove('active');
            }
        });
    }

    // Logout button - Check if element exists before adding listener
    const logoutBtn = document.querySelector('.logout');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', handleLogout);
    }

    // Tab buttons
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', function() {
            switchTab(this.getAttribute('data-tab'));
        });
    });
}

function checkAuthentication() {
    fetch(`${API_BASE_URL}/api/check-session`, {
        credentials: 'include'
    })
    .then(response => response.json())
    .then(data => {
        if (!data.success || !data.logged_in) {
            window.location.href = '/';
        }
    })
    .catch(error => {
        console.error('Auth check failed:', error);
        window.location.href = '/';
    });
}

function updateDateTime() {
    const now = new Date();
    const dateElement = document.getElementById('current-date');
    const timeElement = document.getElementById('current-time');

    if (dateElement) {
        dateElement.textContent = now.toLocaleDateString('vi-VN', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    }

    if (timeElement) {
        timeElement.textContent = now.toLocaleTimeString('vi-VN');
    }
}

async function loadProfileData() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/my-profile`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                displayProfileData(result.data);
            } else {
                showStatus('Lỗi tải thông tin: ' + result.message, 'error');
            }
        } else {
            showStatus('Lỗi kết nối server', 'error');
        }
    } catch (error) {
        console.error('Error loading profile:', error);
        showStatus('Lỗi tải thông tin thành viên', 'error');
    }
}

function displayProfileData(user) {
    // Update header
    document.getElementById('profile-name').textContent = user.full_name || 'N/A';
    document.getElementById('profile-username').textContent = '@' + (user.username || 'user');
    document.getElementById('profile-role').textContent = getRoleText(user.role);

    // Update info tab
    document.getElementById('info-username').textContent = user.username || '-';
    document.getElementById('info-fullname').textContent = user.full_name || '-';
    document.getElementById('info-email').textContent = user.email || '-';
    document.getElementById('info-phone').textContent = user.phone || '-';
    document.getElementById('info-role').textContent = getRoleText(user.role);
    document.getElementById('info-status').textContent = user.status === 1 ? 'Hoạt động' : 'Bị khóa';

    // Store user data for editing
    window.currentUser = user;
}

function getRoleText(role) {
    const roles = {
        'admin': 'Quản trị viên',
        'staff': 'Nhân viên',
        'user': 'Người dùng'
    };
    return roles[role] || role;
}

function switchTab(tabName) {
    // Update active tab button
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');

    // Update active tab pane
    document.querySelectorAll('.tab-pane').forEach(pane => {
        pane.classList.remove('active');
    });
    document.getElementById(`${tabName}-tab`).classList.add('active');
}

function openEditModal() {
    const modal = document.getElementById('editModal');
    const user = window.currentUser;

    // Fill form with current data
    document.getElementById('edit-fullname').value = user.full_name || '';
    document.getElementById('edit-email').value = user.email || '';
    document.getElementById('edit-phone').value = user.phone || '';

    modal.style.display = 'flex';
}

function closeEditModal() {
    document.getElementById('editModal').style.display = 'none';
}

async function saveProfile() {
    const fullName = document.getElementById('edit-fullname').value.trim();
    const email = document.getElementById('edit-email').value.trim();
    const phone = document.getElementById('edit-phone').value.trim();

    // Validation
    if (!fullName) {
        showStatus('Vui lòng nhập họ và tên', 'error');
        return;
    }

    if (!email) {
        showStatus('Vui lòng nhập email', 'error');
        return;
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        showStatus('Email không hợp lệ', 'error');
        return;
    }

    try {
        const response = await fetch(`${API_BASE_URL}/api/my-profile`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                full_name: fullName,
                email: email,
                phone: phone
            })
        });

        const result = await response.json();

        if (result.success) {
            showStatus('Cập nhật thông tin thành công', 'success');
            closeEditModal();
            loadProfileData();
        } else {
            showStatus('Lỗi: ' + result.message, 'error');
        }
    } catch (error) {
        console.error('Error saving profile:', error);
        showStatus('Lỗi kết nối server', 'error');
    }
}

function openChangePasswordModal() {
    document.getElementById('changePasswordModal').style.display = 'flex';
    document.getElementById('changePasswordForm').reset();
}

function closeChangePasswordModal() {
    document.getElementById('changePasswordModal').style.display = 'none';
}

async function changePassword() {
    const newPassword = document.getElementById('new-password').value;
    const confirmPassword = document.getElementById('confirm-password').value;

    // Validation
    if (!newPassword) {
        showStatus('Vui lòng nhập mật khẩu mới', 'error');
        return;
    }

    if (newPassword.length < 6) {
        showStatus('Mật khẩu phải có ít nhất 6 ký tự', 'error');
        return;
    }

    if (newPassword !== confirmPassword) {
        showStatus('Mật khẩu xác nhận không khớp', 'error');
        return;
    }

    try {
        const response = await fetch(`${API_BASE_URL}/api/my-profile`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                password: newPassword,
                confirm_password: confirmPassword
            })
        });

        const result = await response.json();

        if (result.success) {
            showStatus('Đổi mật khẩu thành công', 'success');
            closeChangePasswordModal();
        } else {
            showStatus('Lỗi: ' + result.message, 'error');
        }
    } catch (error) {
        console.error('Error changing password:', error);
        showStatus('Lỗi kết nối server', 'error');
    }
}

function handleLogout() {
    if (confirm('Bạn có chắc chắn muốn đăng xuất?')) {
        fetch(`${API_BASE_URL}/api/logout`, {
            method: 'POST',
            credentials: 'include'
        })
        .then(() => {
            localStorage.removeItem('menuCache');
            window.location.href = '/';
        })
        .catch(error => {
            console.error('Logout error:', error);
            localStorage.removeItem('menuCache');
            window.location.href = '/';
        });
    }
}

function showStatus(message, type = 'info') {
    const statusElement = document.getElementById('statusMessage');
    statusElement.textContent = message;
    statusElement.className = `status-message ${type}`;
    statusElement.style.display = 'block';

    setTimeout(() => {
        statusElement.style.display = 'none';
    }, 3000);
}

// Close modals when clicking outside
document.addEventListener('click', function(e) {
    const editModal = document.getElementById('editModal');
    const changePasswordModal = document.getElementById('changePasswordModal');

    if (e.target === editModal) {
        closeEditModal();
    }
    if (e.target === changePasswordModal) {
        closeChangePasswordModal();
    }
});

