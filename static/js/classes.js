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
            loadClasses();
            setupEventListeners();
        })
        .catch(error => {
            console.error('Error loading menu:', error);
            checkAuthentication();
            updateDateTime();
            setInterval(updateDateTime, 1000);
            loadClasses();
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

        // Close sidebar when clicking outside on mobile
        document.addEventListener('click', function(e) {
            if (window.innerWidth <= 1200 &&
                !sidebar.contains(e.target) &&
                !mobileMenuToggle.contains(e.target)) {
                sidebar.classList.remove('active');
            }
        });
    }

    // Logout button
    const logoutBtn = document.querySelector('.menu-item.logout');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', function(e) {
            e.preventDefault();
            handleLogout();
        });
    }

    // Class search
    const classSearch = document.getElementById('class-search');
    if (classSearch) {
        classSearch.addEventListener('input', debounce(searchClasses, 300));
    }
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

async function loadClasses() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/classes`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                displayClasses(result.data.classes);
                updateStatistics(result.data.classes);
            }
        }
    } catch (error) {
        console.error('Error loading classes:', error);
        document.getElementById('classes-tbody').innerHTML = `
            <tr>
                <td colspan="7" class="loading-message">
                    <i class="fas fa-exclamation-triangle"></i> Lỗi tải dữ liệu
                </td>
            </tr>
        `;
    }
}

function displayClasses(classes) {
    const tbody = document.getElementById('classes-tbody');
    const classCount = document.getElementById('class-count');

    if (classCount) {
        classCount.textContent = classes.length;
    }

    if (classes.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="4" class="loading-message">
                    <i class="fas fa-info-circle"></i> Chưa có lớp học nào
                </td>
            </tr>
        `;
        return;
    }

    const html = classes.map(classItem => `
        <tr>
            <td>${classItem.class_code}</td>
            <td>${classItem.class_name}</td>
            <td>
                <strong>${classItem.student_count || 0}</strong> sinh viên
                ${classItem.student_count > 0 ?
                    `<button class="btn-link" onclick="viewClassStudents(${classItem.id}, '${classItem.class_name}')" title="Xem danh sách sinh viên">
                        <i class="fas fa-users"></i>
                    </button>` : ''
                }
            </td>
            <td>
                <button class="action-btn edit-btn" onclick="editClass(${classItem.id})" title="Sửa lớp học" data-permission="classes.edit">
                    <i class="fas fa-edit"></i>
                </button>
                <button class="action-btn delete-btn" onclick="deleteClass(${classItem.id})" title="Xóa lớp học" data-permission="classes.delete">
                    <i class="fas fa-trash"></i>
                </button>
            </td>
        </tr>
    `).join('');

    tbody.innerHTML = html;

    // Apply permissions to newly created buttons
    applyPermissionsToUI();
}

function updateStatistics(classes) {
    // Total classes
    const totalClasses = classes.length;
    document.getElementById('total-classes').textContent = totalClasses;
}

function openClassModal(classId = null) {
    const modal = document.getElementById('classModal');
    const modalTitle = document.getElementById('modalTitle');
    const form = document.getElementById('classForm');

    // Reset form
    form.reset();
    document.getElementById('classId').value = '';

    // Re-enable class code field
    document.getElementById('classCode').disabled = false;

    if (classId) {
        // Edit mode
        modalTitle.textContent = 'Sửa thông tin lớp học';
        loadClassData(classId);
    } else {
        // Add mode
        modalTitle.textContent = 'Thêm lớp học mới';
    }

    // Show modal
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeClassModal() {
    const modal = document.getElementById('classModal');
    modal.classList.remove('active');
    document.body.style.overflow = 'auto';
}

async function loadClassData(classId) {
    try {
        const response = await fetch(`${API_BASE_URL}/api/classes/${classId}`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                const classData = result.data;

                // Fill form with class data
                document.getElementById('classId').value = classData.id;
                document.getElementById('classCode').value = classData.class_code || '';
                document.getElementById('className').value = classData.class_name || '';

                // Disable class code field in edit mode
                document.getElementById('classCode').disabled = true;
            }
        }
    } catch (error) {
        showStatus('Lỗi tải thông tin lớp học', 'error');
    }
}

async function saveClass() {
    const form = document.getElementById('classForm');
    const formData = new FormData(form);
    const classId = document.getElementById('classId').value;

    // Validate required fields
    const classCode = document.getElementById('classCode').value.trim();
    const className = document.getElementById('className').value.trim();

    if (!classCode || !className) {
        showStatus('Vui lòng nhập đầy đủ mã lớp và tên lớp', 'warning');
        return;
    }

    // Prepare data
    const data = {
        class_code: classCode,
        class_name: className
    };

    try {
        const url = classId ?
            `${API_BASE_URL}/api/classes/${classId}` :
            `${API_BASE_URL}/api/classes`;

        const method = classId ? 'PUT' : 'POST';

        const response = await fetch(url, {
            method: method,
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify(data)
        });

        const result = await response.json();

        if (result.success) {
            showStatus(classId ? 'Cập nhật lớp học thành công' : 'Thêm lớp học thành công', 'success');
            closeClassModal();
            loadClasses();
        } else {
            showStatus('Lỗi: ' + result.message, 'error');
        }
    } catch (error) {
        showStatus('Lỗi kết nối server', 'error');
    }
}

function editClass(id) {
    openClassModal(id);
}

async function deleteClass(id) {
    // Hiển thị dialog xác nhận với tùy chọn hard delete
    const hardDelete = confirm('Bạn có muốn XÓA HOÀN TOÀN lớp học này khỏi database?\n\n' +
        '• Nhấn OK: Xóa hoàn toàn (không thể khôi phục)\n' +
        '• Nhấn Cancel: Chỉ vô hiệu hóa (có thể khôi phục)');

    const confirmDelete = hardDelete || confirm('Bạn có chắc chắn muốn vô hiệu hóa lớp học này?');

    if (confirmDelete) {
        try {
            const url = hardDelete ?
                `${API_BASE_URL}/api/classes/${id}?hard_delete=true` :
                `${API_BASE_URL}/api/classes/${id}`;

            const response = await fetch(url, {
                method: 'DELETE',
                credentials: 'include'
            });

            const result = await response.json();

            if (result.success) {
                showStatus(result.message, 'success');
                loadClasses();

                // Hiển thị thông tin chi tiết nếu có
                if (result.data && result.data.affected_students > 0) {
                    setTimeout(() => {
                        showStatus(`Đã xử lý ${result.data.affected_students} sinh viên trong lớp`, 'info');
                    }, 2000);
                }
            } else {
                showStatus('Lỗi: ' + result.message, 'error');
            }
        } catch (error) {
            showStatus('Lỗi kết nối server', 'error');
        }
    }
}

function searchClasses() {
    const query = document.getElementById('class-search').value.trim();
    // Implement class search
    if (query) {
        fetch(`${API_BASE_URL}/api/classes?search=${encodeURIComponent(query)}`, {
            credentials: 'include'
        })
        .then(response => response.json())
        .then(result => {
            if (result.success) {
                displayClasses(result.data.classes);
                updateStatistics(result.data.classes);
            }
        })
        .catch(error => {
            console.error('Search error:', error);
        });
    } else {
        loadClasses();
    }
}

function handleLogout() {
    if (confirm('Bạn có chắc chắn muốn đăng xuất?')) {
        fetch(`${API_BASE_URL}/api/logout`, {
            method: 'POST',
            credentials: 'include'
        })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                localStorage.removeItem('dormitory_token');
                localStorage.removeItem('dormitory_user');
                localStorage.removeItem('menuCache');
                window.location.href = '/';
            }
        })
        .catch(error => {
            localStorage.removeItem('dormitory_token');
            localStorage.removeItem('dormitory_user');
            localStorage.removeItem('menuCache');
            window.location.href = '/';
        });
    }
}

// Chức năng xem sinh viên theo lớp
async function viewClassStudents(classId, className) {
    try {
        const response = await fetch(`${API_BASE_URL}/api/classes/${classId}/students?limit=50`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                showStudentsModal(result.data);
            } else {
                showStatus('Lỗi: ' + result.message, 'error');
            }
        }
    } catch (error) {
        showStatus('Lỗi kết nối server', 'error');
    }
}

function showStudentsModal(data) {
    const { class_info, students, pagination } = data;

    // Tạo modal HTML
    const modalHtml = `
        <div class="modal-overlay" id="studentsModal">
            <div class="modal-container" style="max-width: 800px;">
                <div class="modal-header">
                    <h3>Danh sách sinh viên - ${class_info.class_name}</h3>
                    <button class="modal-close" onclick="closeStudentsModal()">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
                <div class="modal-body">
                    <div class="students-controls">
                        <div class="search-box">
                            <i class="fas fa-search"></i>
                            <input type="text" placeholder="Tìm kiếm sinh viên..." id="student-search-modal">
                        </div>
                        <div class="sort-controls">
                            <select id="sort-by-modal">
                                <option value="student_code">Mã sinh viên</option>
                                <option value="full_name">Tên sinh viên</option>
                                <option value="created_time" selected>Ngày tạo</option>
                            </select>
                            <select id="sort-order-modal">
                                <option value="asc">Tăng dần</option>
                                <option value="desc" selected>Giảm dần</option>
                            </select>
                            <button class="btn btn-secondary" onclick="sortStudents(${class_info.id})">
                                <i class="fas fa-sort"></i> Sắp xếp
                            </button>
                        </div>
                    </div>
                    <div class="students-table-container">
                        <table class="data-table">
                            <thead>
                                <tr>
                                    <th>Mã sinh viên</th>
                                    <th>Tên sinh viên</th>
                                    <th>Ngày tạo</th>
                                </tr>
                            </thead>
                            <tbody id="students-modal-tbody">
                                ${students.map(student => `
                                    <tr>
                                        <td>${student.student_code}</td>
                                        <td>${student.full_name}</td>
                                        <td>${student.created_time}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                    <div class="pagination-info">
                        Tổng: ${pagination.total} sinh viên
                    </div>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" onclick="closeStudentsModal()">
                        <i class="fas fa-times"></i> Đóng
                    </button>
                </div>
            </div>
        </div>
    `;

    // Thêm modal vào DOM
    document.body.insertAdjacentHTML('beforeend', modalHtml);

    // Hiển thị modal
    const modal = document.getElementById('studentsModal');
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Thêm event listener cho tìm kiếm
    const searchInput = document.getElementById('student-search-modal');
    searchInput.addEventListener('input', debounce(() => {
        searchStudentsInModal(class_info.id, searchInput.value);
    }, 500));
}

function closeStudentsModal() {
    const modal = document.getElementById('studentsModal');
    if (modal) {
        modal.remove();
        document.body.style.overflow = '';
    }
}

async function sortStudents(classId) {
    const sortBy = document.getElementById('sort-by-modal').value;
    const sortOrder = document.getElementById('sort-order-modal').value;
    const search = document.getElementById('student-search-modal').value;

    try {
        let url = `${API_BASE_URL}/api/classes/${classId}/students?limit=50&sort_by=${sortBy}&sort_order=${sortOrder}`;
        if (search) {
            url += `&search=${encodeURIComponent(search)}`;
        }

        const response = await fetch(url, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                updateStudentsTable(result.data.students);
            }
        }
    } catch (error) {
        showStatus('Lỗi kết nối server', 'error');
    }
}

async function searchStudentsInModal(classId, searchTerm) {
    const sortBy = document.getElementById('sort-by-modal').value;
    const sortOrder = document.getElementById('sort-order-modal').value;

    try {
        let url = `${API_BASE_URL}/api/classes/${classId}/students?limit=50&sort_by=${sortBy}&sort_order=${sortOrder}`;
        if (searchTerm) {
            url += `&search=${encodeURIComponent(searchTerm)}`;
        }

        const response = await fetch(url, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                updateStudentsTable(result.data.students);
            }
        }
    } catch (error) {
        console.error('Search error:', error);
    }
}

function updateStudentsTable(students) {
    const tbody = document.getElementById('students-modal-tbody');
    if (tbody) {
        tbody.innerHTML = students.map(student => `
            <tr>
                <td>${student.student_code}</td>
                <td>${student.full_name}</td>
                <td>${student.created_time}</td>
            </tr>
        `).join('');
    }
}

// Utility functions
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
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

// Close modal when clicking outside
document.addEventListener('click', function(e) {
    const modal = document.getElementById('classModal');
    if (e.target === modal) {
        closeClassModal();
    }
});

// Close modal with Escape key
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
        closeClassModal();
    }
});

