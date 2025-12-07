// Global variables
const API_BASE_URL = window.location.origin;
let currentSection = 'dashboard';
let isStandalonePage = false; // Flag to detect standalone pages

// Detect if this is a standalone page (not dashboard.html)
function detectStandalonePage() {
    const currentPath = window.location.pathname;
    isStandalonePage = !currentPath.includes('dashboard.html');
    return isStandalonePage;
}

// Initialize when DOM is loaded
document.addEventListener("DOMContentLoaded", function () {
    detectStandalonePage();
    initializeElements();
    setupEventListeners();
    checkAuthentication();
    updateDateTime();
    setInterval(updateDateTime, 1000);

    // Initialize search functionality
    initializeStudentSearch();

    // Load section from URL hash only on dashboard.html
    if (!isStandalonePage) {
        loadSectionFromURL();
    }

    // Load dashboard data
    loadDashboardData();
});

// Handle URL hash changes
window.addEventListener('hashchange', function() {
    loadSectionFromURL();
});

function loadSectionFromURL() {
    const hash = window.location.hash.substring(1); // Remove #
    const sectionName = hash || 'dashboard';

    // Check if the section element exists
    let targetSection = document.getElementById(`${sectionName}-section`);

    // If not found, try to find in containers
    if (!targetSection) {
        if (sectionName === 'student') {
            targetSection = document.querySelector('#student-section-container .student-section');
        } else if (sectionName === 'access-logs') {
            targetSection = document.querySelector('#access-logs-section-container .access-logs-section');
        } else if (sectionName === 'statistics') {
            targetSection = document.querySelector('#reports-section-container .statistics-section');
        }
    }

    // If section not found, wait a bit and retry
    if (!targetSection && (sectionName === 'student' || sectionName === 'access-logs' || sectionName === 'statistics')) {
        console.log(`Section ${sectionName} not found, retrying...`);
        setTimeout(() => loadSectionFromURL(), 100);
        return;
    }

    switchSection(sectionName);
}

function initializeElements() {
    // Initialize any required elements
    console.log('Dashboard initialized');
}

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

    // Menu item clicks
    document.querySelectorAll('.menu-item').forEach(item => {
        item.addEventListener('click', function() {
            if (this.classList.contains('logout')) {
                handleLogout();
                return;
            }

            const section = this.getAttribute('data-section');
            if (section) {
                switchSection(section);
                // Close mobile menu after selection
                if (window.innerWidth <= 1200) {
                    sidebar.classList.remove('active');
                }
            }
        });
    });

    // Student search
    const studentSearch = document.getElementById('student-search');
    if (studentSearch) {
        studentSearch.addEventListener('input', debounce(searchStudents, 300));
    }

    // MSSV search
    const mssvInput = document.getElementById('mssv-input');
    if (mssvInput) {
        mssvInput.addEventListener('keypress', function(e) {
            if (e.key === 'Enter') {
                searchByMSSV();
            }
        });
    }
}

function checkAuthentication() {
    // Check if user is authenticated
    fetch(`${API_BASE_URL}/api/check-session`, {
        credentials: 'include'
    })
    .then(response => response.json())
    .then(data => {
        if (!data.success || !data.logged_in) {
            // Not authenticated, redirect to home (will show login)
            window.location.href = '/';
        }
    })
    .catch(error => {
        console.error('Auth check failed:', error);
        // Redirect to home on error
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

function switchSection(sectionName) {
    // Update URL hash
    if (window.location.hash.substring(1) !== sectionName) {
        window.location.hash = sectionName;
    }

    // Update active menu item
    document.querySelectorAll('.menu-item').forEach(item => {
        item.classList.remove('active');
    });
    const activeMenuItem = document.querySelector(`[data-section="${sectionName}"]`);
    if (activeMenuItem) {
        activeMenuItem.classList.add('active');
    }

    // Hide all sections
    document.querySelectorAll('.dashboard-section, .student-section, .checkin-section, .access-logs-section, .statistics-section').forEach(section => {
        section.style.display = 'none';
    });

    // Show selected section
    let targetSection = document.getElementById(`${sectionName}-section`);

    // If not found, try to find in containers
    if (!targetSection) {
        if (sectionName === 'student') {
            targetSection = document.querySelector('#student-section-container .student-section');
        } else if (sectionName === 'access-logs') {
            targetSection = document.querySelector('#access-logs-section-container .access-logs-section');
        } else if (sectionName === 'statistics') {
            targetSection = document.querySelector('#reports-section-container .statistics-section');
        }
    }

    if (targetSection) {
        targetSection.style.display = 'block';
    }

    // Update page title
    const titles = {
        'dashboard': 'Trang chủ',
        'student': 'Quản lý sinh viên',
        'checkin': 'Điểm danh sinh viên',
        'access-logs': 'Lịch sử Điểm danh sinh viên',
        'statistics': 'Báo cáo thống kê'
    };

    document.getElementById('page-title').textContent = titles[sectionName] || 'Trang chủ';
    currentSection = sectionName;

    // Load section data
    switch(sectionName) {
        case 'dashboard':
            // Dừng hệ thống điểm danh nếu đang chạy
            if (typeof stopAutoAttendance === 'function') {
                stopAutoAttendance();
            }
            loadDashboardData();
            break;
        case 'student':
            // Dừng hệ thống điểm danh nếu đang chạy
            if (typeof stopAutoAttendance === 'function') {
                stopAutoAttendance();
            }
            loadStudents();
            break;
        case 'checkin':
            // Khởi động hệ thống điểm danh tự động
            if (typeof initAutoAttendance === 'function') {
                initAutoAttendance();
            }
            break;
        case 'access-logs':
            // Dừng hệ thống điểm danh nếu đang chạy
            if (typeof stopAutoAttendance === 'function') {
                stopAutoAttendance();
            }
            initializeAccessLogsPage();
            break;
        case 'statistics':
            // Dừng hệ thống điểm danh nếu đang chạy
            if (typeof stopAutoAttendance === 'function') {
                stopAutoAttendance();
            }
            initializeStatisticsPage();
            break;
    }
}

async function loadDashboardData() {
    try {
        // Only load dashboard data if on dashboard.html
        if (isStandalonePage) {
            return;
        }

        // Load statistics
        await loadStatistics();
        await loadRecentActivity();
    } catch (error) {
        console.error('Error loading dashboard data:', error);
        showStatus('Lỗi tải dữ liệu dashboard', 'error');
    }
}

async function loadStatistics() {
    try {
        // Load attendance statistics
        const statsResponse = await fetch(`${API_BASE_URL}/api/attendance/stats`, {
            credentials: 'include'
        });

        if (statsResponse.ok) {
            const statsResult = await statsResponse.json();
            if (statsResult.success) {
                const stats = statsResult.data;

                // Check if elements exist before updating
                const totalClassesEl = document.getElementById('total-classes');
                if (totalClassesEl) totalClassesEl.textContent = stats.total_classes || 0;

                const totalStudentsEl = document.getElementById('total-students');
                if (totalStudentsEl) totalStudentsEl.textContent = stats.total_students || 0;

                const attendedTodayEl = document.getElementById('attended-today');
                if (attendedTodayEl) attendedTodayEl.textContent = stats.attended_today || 0;

                const notAttendedTodayEl = document.getElementById('not-attended-today');
                if (notAttendedTodayEl) notAttendedTodayEl.textContent = stats.not_attended_today || 0;

                // Update student count in student section
                const studentCountElement = document.getElementById('student-count');
                if (studentCountElement) {
                    studentCountElement.textContent = stats.total_students || 0;
                }
            }
        }
    } catch (error) {
        console.error('Error loading statistics:', error);
    }
}

async function loadRecentActivity() {
    try {
        // Lấy danh sách điểm danh hôm nay
        const response = await fetch(`${API_BASE_URL}/api/attendance/today?limit=10`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                const attendances = result.data || [];
                displayRecentActivity(attendances);
            } else {
                throw new Error(result.message || 'API returned error');
            }
        } else {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
    } catch (error) {
        console.error('Error loading recent activity:', error);
        document.getElementById('recent-activity').innerHTML = `
            <div class="loading-message">
                <i class="fas fa-exclamation-triangle"></i> Lỗi tải dữ liệu: ${error.message}
            </div>
        `;
    }
}

function displayRecentActivity(attendances) {
    const container = document.getElementById('recent-activity');

    if (!attendances || attendances.length === 0) {
        container.innerHTML = `
            <div class="loading-message">
                <i class="fas fa-info-circle"></i> Chưa có hoạt động điểm danh hôm nay
            </div>
        `;
        return;
    }

    const html = attendances.map(att => {
        const time = new Date(att.addtime * 1000).toLocaleString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        const statusClass = att.status === 1 ? 'status-in' : 'status-out';
        const statusText = att.status === 1 ? 'Đã điểm danh' : 'Chưa điểm danh';

        return `
            <div class="log-item">
                <div class="log-status ${statusClass}"></div>
                <div class="log-details">
                    <div class="log-time">${time}</div>
                    <div class="log-message">
                        <strong>${att.full_name || 'N/A'} (${att.student_code || 'N/A'})</strong>
                        - ${statusText} - ${att.class_name || 'N/A'}
                    </div>
                </div>
            </div>
        `;
    }).join('');

    container.innerHTML = html;
}

async function loadStudents() {
    try {
        // Load cả students và classes song song để tối ưu hiệu suất
        const [studentsResponse, classesResponse] = await Promise.all([
            fetch(`${API_BASE_URL}/api/students`, {
                credentials: 'include'
            }),
            fetch(`${API_BASE_URL}/api/classes?limit=1000`, {
                credentials: 'include'
            })
        ]);

        // Xử lý response students
        if (studentsResponse.ok) {
            const studentsResult = await studentsResponse.json();
            if (studentsResult.success) {
                displayStudents(studentsResult.data.students);
            }
        }

        // Xử lý response classes và populate dropdown
        if (classesResponse.ok) {
            const classesResult = await classesResponse.json();
            if (classesResult.success) {
                classesData = classesResult.data.classes;
                populateClassFilter();
            }
        }

    } catch (error) {
        console.error('Error loading students:', error);
        document.getElementById('students-tbody').innerHTML = `
            <tr>
                <td colspan="6" class="loading-message">
                    <i class="fas fa-exclamation-triangle"></i> Lỗi tải dữ liệu
                </td>
            </tr>
        `;
    }
}

// Global variables for pagination
let allStudentsData = [];
let filteredStudentsData = [];
let currentPage = 1;
let pageSize = 10;
let totalPages = 1;

// Global variables for optimization
let imageStatusCache = {}; // Cache cho image status để tránh gọi API nhiều lần
let classesData = []; // Cache cho danh sách lớp học
let selectedClassFilter = ''; // Lớp được chọn trong filter
let selectedTrainingFilter = ''; // Trạng thái training được chọn trong filter

async function displayStudents(students) {
    allStudentsData = students;
    filteredStudentsData = students;
    currentPage = 1;

    // Update student count
    document.getElementById('student-count').textContent = students.length;

    if (students.length === 0) {
        const tbody = document.getElementById('students-tbody');
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="loading-message">
                    <i class="fas fa-info-circle"></i> Chưa có sinh viên nào
                </td>
            </tr>
        `;
        document.getElementById('pagination-container').style.display = 'none';
        return;
    }

    // Show pagination if there are students
    document.getElementById('pagination-container').style.display = 'block';

    // Render current page
    await renderStudentsPage();
}

async function renderStudentsPage() {
    const tbody = document.getElementById('students-tbody');

    // Calculate pagination
    totalPages = Math.ceil(filteredStudentsData.length / pageSize);
    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = Math.min(startIndex + pageSize, filteredStudentsData.length);
    const pageStudents = filteredStudentsData.slice(startIndex, endIndex);

    // Show loading state
    tbody.innerHTML = `
        <tr>
            <td colspan="6" class="loading-message">
                <i class="fas fa-spinner fa-spin"></i> Đang tải dữ liệu...
            </td>
        </tr>
    `;

    // Batch check image status for students not in cache
    await batchCheckImageStatus(pageStudents);

    // Generate HTML for current page students
    const html = pageStudents.map(student => {
        // Get image status from cache
        const imageStatus = imageStatusCache[student.student_code] || 'no_images';
        let imageStatusHtml = '<span class="badge badge-warning"><i class="fas fa-times"></i> Chưa có</span>';

        if (imageStatus === 'untrained') {
            imageStatusHtml = '<span class="badge badge-info"><i class="fas fa-image"></i> Chưa training</span>';
        } else if (imageStatus === 'trained') {
            imageStatusHtml = '<span class="badge badge-success"><i class="fas fa-check"></i> Đã training</span>';
        }

        // Training button - always show for all students
        let trainingButtonHtml = '';
        if (imageStatus === 'trained') {
            trainingButtonHtml = `
                <button type="button" class="action-btn training-btn trained" onclick="openIndividualTrainingModal('${student.student_code}', '${student.full_name}')" title="Re-training (Đã training)">
                    <i class="fas fa-check-circle"></i>
                </button>
            `;
        } else if (imageStatus === 'untrained') {
            trainingButtonHtml = `
                <button type="button" class="action-btn training-btn" onclick="openIndividualTrainingModal('${student.student_code}', '${student.full_name}')" title="Training (Có ảnh chưa training)">
                    <i class="fas fa-brain"></i>
                </button>
            `;
        } else {
            // No images - still show training button but with different style
            trainingButtonHtml = `
                <button type="button" class="action-btn training-btn no-images" onclick="openIndividualTrainingModal('${student.student_code}', '${student.full_name}')" title="Training (Chưa có ảnh)">
                    <i class="fas fa-brain"></i>
                </button>
            `;
        }

        // Trạng thái training
        const trainingStatus = student.is_trained ?
            '<span class="badge badge-success"><i class="fas fa-check"></i> Đã training</span>' :
            '<span class="badge badge-warning"><i class="fas fa-clock"></i> Chưa training</span>';

        return `
            <tr data-student-id="${student.id}" data-student-code="${student.student_code}" data-image-status="${imageStatus}" data-is-trained="${student.is_trained || 0}">
                <td>${student.student_code}</td>
                <td>${student.full_name}</td>
                <td>${student.class_name || 'Chưa có'}</td>
                <td>${imageStatusHtml}</td>
                <td>${trainingStatus}</td>
                <td>${trainingButtonHtml}</td>
                <td>
                    <button class="action-btn edit-btn" onclick="editStudent(${student.id})" title="Sửa" data-permission="students.edit">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="action-btn delete-btn" onclick="deleteStudent(${student.id})" title="Xóa" data-permission="students.delete">
                        <i class="fas fa-trash"></i>
                    </button>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html.join('');

    // Apply permissions to newly created buttons
    applyPermissionsToUI();

    // Update pagination info and controls
    updatePaginationInfo();
    updatePaginationControls();
}

// Batch check image status for multiple students
async function batchCheckImageStatus(students) {
    // Filter students that are not in cache
    const studentsToCheck = students.filter(student =>
        !imageStatusCache.hasOwnProperty(student.student_code)
    );

    if (studentsToCheck.length === 0) {
        return; // All students already in cache
    }

    // Check image status for students not in cache (parallel requests)
    const promises = studentsToCheck.map(async student => {
        try {
            const response = await fetch(`${API_BASE_URL}/api/students/${student.student_code}/check-images`, {
                credentials: 'include'
            });

            if (response.ok) {
                const result = await response.json();
                // Cache the result
                imageStatusCache[student.student_code] = result.status || 'no_images';
            } else {
                // Cache as no_images if API fails
                imageStatusCache[student.student_code] = 'no_images';
            }
        } catch (error) {
            console.error(`Error checking images for ${student.student_code}:`, error);
            // Cache as no_images if request fails
            imageStatusCache[student.student_code] = 'no_images';
        }
    });

    // Wait for all requests to complete
    await Promise.all(promises);
}

// Clear image status cache (useful when students are updated)
function clearImageStatusCache(studentCode = null) {
    if (studentCode) {
        delete imageStatusCache[studentCode];
    } else {
        imageStatusCache = {};
    }
}

function updatePaginationInfo() {
    const startIndex = (currentPage - 1) * pageSize + 1;
    const endIndex = Math.min(currentPage * pageSize, filteredStudentsData.length);
    const infoText = `Hiển thị ${startIndex}-${endIndex} của ${filteredStudentsData.length} sinh viên`;
    document.getElementById('pagination-info-text').textContent = infoText;
}

function updatePaginationControls() {
    // Update page buttons state
    document.getElementById('first-page').disabled = currentPage === 1;
    document.getElementById('prev-page').disabled = currentPage === 1;
    document.getElementById('next-page').disabled = currentPage === totalPages;
    document.getElementById('last-page').disabled = currentPage === totalPages;

    // Generate page numbers
    const pageNumbers = document.getElementById('page-numbers');
    pageNumbers.innerHTML = '';

    // Show max 5 page numbers
    let startPage = Math.max(1, currentPage - 2);
    let endPage = Math.min(totalPages, startPage + 4);

    if (endPage - startPage < 4) {
        startPage = Math.max(1, endPage - 4);
    }

    for (let i = startPage; i <= endPage; i++) {
        const button = document.createElement('button');
        button.textContent = i;
        button.className = i === currentPage ? 'page-btn active' : 'page-btn';
        button.onclick = () => goToPage(i);
        pageNumbers.appendChild(button);
    }
}

// Pagination functions
function goToPage(page) {
    if (page >= 1 && page <= totalPages) {
        currentPage = page;
        renderStudentsPage();
    }
}

function goToPrevPage() {
    if (currentPage > 1) {
        currentPage--;
        renderStudentsPage();
    }
}

function goToNextPage() {
    if (currentPage < totalPages) {
        currentPage++;
        renderStudentsPage();
    }
}

function goToLastPage() {
    currentPage = totalPages;
    renderStudentsPage();
}

function changePageSize() {
    pageSize = parseInt(document.getElementById('page-size').value);
    currentPage = 1; // Reset to first page
    renderStudentsPage();
}

// Search functionality
function filterStudents(searchTerm) {
    // Use the combined filter function
    applyFilters(searchTerm, selectedClassFilter, selectedTrainingFilter);
}

// Initialize search functionality
function initializeStudentSearch() {
    const searchInput = document.getElementById('student-search');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            filterStudents(e.target.value);
        });
    }
}

// Populate class filter dropdown
function populateClassFilter() {
    const classFilter = document.getElementById('class-filter');
    if (!classFilter) return;

    // Clear existing options except "Tất cả lớp"
    classFilter.innerHTML = '<option value="">Tất cả lớp</option>';

    // Add classes to dropdown
    classesData.forEach(classItem => {
        const option = document.createElement('option');
        option.value = classItem.class_code;
        option.textContent = `${classItem.class_code} - ${classItem.class_name}`;
        classFilter.appendChild(option);
    });
}

// Filter students by class
function filterByClass() {
    const classFilter = document.getElementById('class-filter');
    selectedClassFilter = classFilter.value;

    // Apply both search and class filters
    const searchInput = document.getElementById('student-search');
    const searchTerm = searchInput ? searchInput.value : '';

    applyFilters(searchTerm, selectedClassFilter, selectedTrainingFilter);
}

// Filter students by training status
function filterByTraining() {
    const trainingFilter = document.getElementById('training-filter');
    selectedTrainingFilter = trainingFilter.value;

    // Apply all filters
    const searchInput = document.getElementById('student-search');
    const searchTerm = searchInput ? searchInput.value : '';

    applyFilters(searchTerm, selectedClassFilter, selectedTrainingFilter);
}

// Apply combined filters (search + class + training)
function applyFilters(searchTerm = '', classFilter = '', trainingFilter = '') {
    filteredStudentsData = allStudentsData.filter(student => {
        // Search filter
        const matchesSearch = !searchTerm.trim() ||
            student.student_code.toLowerCase().includes(searchTerm.toLowerCase()) ||
            student.full_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            (student.class_name && student.class_name.toLowerCase().includes(searchTerm.toLowerCase()));

        // Class filter
        const matchesClass = !classFilter || student.class_name === classFilter;

        // Training filter
        const matchesTraining = !trainingFilter ||
            (trainingFilter === '1' && student.is_trained === 1) ||
            (trainingFilter === '0' && (!student.is_trained || student.is_trained === 0));

        return matchesSearch && matchesClass && matchesTraining;
    });

    currentPage = 1; // Reset to first page
    renderStudentsPage();
}

async function loadAccessLogs(dateFrom = null, dateTo = null, searchTerm = '') {
    try {
        // Nếu không có dateFrom và dateTo, sử dụng ngày hiện tại
        if (!dateFrom && !dateTo) {
            const today = new Date().toISOString().split('T')[0];
            dateFrom = today;
            dateTo = today;
        }

        // Tạo URL với các tham số lọc
        let url = `${API_BASE_URL}/api/attendance/filter?limit=1000`;
        if (dateFrom) url += `&date_from=${dateFrom}`;
        if (dateTo) url += `&date_to=${dateTo}`;
        if (searchTerm) url += `&search=${encodeURIComponent(searchTerm)}`;

        const response = await fetch(url, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                displayAccessLogs(result.data || []);
            } else {
                throw new Error(result.message || 'API returned error');
            }
        } else {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
    } catch (error) {
        console.error('Error loading access logs:', error);
        document.getElementById('access-logs-tbody').innerHTML = `
            <tr>
                <td colspan="6" class="loading-message">
                    <i class="fas fa-exclamation-triangle"></i> Lỗi tải dữ liệu: ${error.message}
                </td>
            </tr>
        `;
    }
}

function displayAccessLogs(attendances) {
    const tbody = document.getElementById('access-logs-tbody');

    if (!attendances || attendances.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="loading-message">
                    <i class="fas fa-info-circle"></i> Chưa có lịch sử điểm danh hôm nay
                </td>
            </tr>
        `;
        return;
    }

    const html = attendances.map((att, index) => {
        const time = new Date(att.addtime * 1000).toLocaleString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        });
        const statusText = att.status === 1 ? 'Đã điểm danh' : 'Chưa điểm danh';
        const statusClass = att.status === 1 ? 'badge-success' : 'badge-danger';

        return `
            <tr>
                <td>${index + 1}</td>
                <td>${time}</td>
                <td>${att.student_code || 'N/A'}</td>
                <td>${att.full_name || 'N/A'}</td>
                <td>${att.class_name || 'N/A'}</td>
                <td>
                    <span class="badge ${statusClass}">${statusText}</span>
                </td>
            </tr>
        `;
    }).join('');

    tbody.innerHTML = html;
}

// Xuất Excel
function exportAttendanceToExcel() {
    const table = document.getElementById('access-logs-table');
    const rows = table.querySelectorAll('tr');

    let csv = [];

    // Header
    const headers = [];
    rows[0].querySelectorAll('th').forEach(th => {
        headers.push(th.textContent.trim());
    });
    csv.push(headers.join(','));

    // Data rows
    const tbody = table.querySelector('tbody');
    tbody.querySelectorAll('tr').forEach(row => {
        const cols = row.querySelectorAll('td');
        if (cols.length > 0 && !cols[0].classList.contains('loading-message')) {
            const rowData = [];
            cols.forEach(col => {
                // Lấy text content, bỏ qua các badge
                let text = col.textContent.trim();
                // Escape dấu phẩy và dấu ngoặc kép
                text = text.replace(/"/g, '""');
                rowData.push(`"${text}"`);
            });
            csv.push(rowData.join(','));
        }
    });

    // Tạo file và download
    const csvContent = '\uFEFF' + csv.join('\n'); // \uFEFF for UTF-8 BOM
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);

    const today = new Date().toISOString().split('T')[0];
    link.setAttribute('href', url);
    link.setAttribute('download', `diem-danh-${today}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    showStatus('Đã xuất file Excel thành công', 'success');
}

// In bảng
function printAttendanceTable() {
    const printWindow = window.open('', '', 'height=600,width=800');
    const table = document.getElementById('access-logs-table').cloneNode(true);

    // Tạo HTML cho trang in
    const today = new Date().toLocaleDateString('vi-VN');
    const html = `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <title>Danh sách điểm danh - ${today}</title>
            <style>
                body {
                    font-family: Arial, sans-serif;
                    padding: 20px;
                }
                h1 {
                    text-align: center;
                    color: #2c3e50;
                }
                .info {
                    text-align: center;
                    margin-bottom: 20px;
                    color: #7f8c8d;
                }
                table {
                    width: 100%;
                    border-collapse: collapse;
                    margin-top: 20px;
                }
                th, td {
                    border: 1px solid #ddd;
                    padding: 12px;
                    text-align: left;
                }
                th {
                    background-color: #3498db;
                    color: white;
                    font-weight: bold;
                }
                tr:nth-child(even) {
                    background-color: #f8f9fa;
                }
                .badge {
                    padding: 4px 8px;
                    border-radius: 4px;
                    font-size: 12px;
                }
                .badge-success {
                    background-color: #2ecc71;
                    color: white;
                }
                .badge-danger {
                    background-color: #e74c3c;
                    color: white;
                }
                @media print {
                    body { padding: 0; }
                }
            </style>
        </head>
        <body>
            <h1>DANH SÁCH ĐIỂM DANH SINH VIÊN</h1>
            <div class="info">
                <p><strong>Ngày:</strong> ${today}</p>
                <p><strong>Thời gian in:</strong> ${new Date().toLocaleString('vi-VN')}</p>
            </div>
            ${table.outerHTML}
            <script>
                window.onload = function() {
                    window.print();
                    window.onafterprint = function() {
                        window.close();
                    };
                };
            </script>
        </body>
        </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();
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
    }, 5000);
}

// Action functions
function refreshRecentActivity() {
    loadRecentActivity();
    showStatus('Đã làm mới hoạt động gần đây', 'success');
}

function refreshAccessLogs() {
    loadAccessLogs();
    showStatus('Đã làm mới lịch sử ra/vào', 'success');
}

// Hàm khởi tạo trang lịch sử điểm danh
function initializeAccessLogsPage() {
    const dateFromEl = document.getElementById('date-from');
    const dateToEl = document.getElementById('date-to');

    if (!dateFromEl || !dateToEl) {
        console.log('Access logs elements not found, retrying...');
        setTimeout(initializeAccessLogsPage, 100);
        return;
    }

    const today = new Date().toISOString().split('T')[0];

    // Set default dates
    dateFromEl.value = today;
    dateToEl.value = today;

    // Load access logs for today
    loadAccessLogs();
}

// Hàm lọc điểm danh
function filterAttendance() {
    const dateFrom = document.getElementById('date-from').value;
    const dateTo = document.getElementById('date-to').value;
    const searchTerm = document.getElementById('attendance-search').value.trim();

    loadAccessLogs(dateFrom, dateTo, searchTerm);
}

// Hàm hiển thị modal báo cáo thống kê
function showStatisticsReport() {
    const modal = document.getElementById('statisticsModal');
    const today = new Date().toISOString().split('T')[0];

    // Set default dates
    document.getElementById('stats-date-from').value = today;
    document.getElementById('stats-date-to').value = today;

    modal.style.display = 'flex';

    // Tự động tạo báo cáo cho ngày hiện tại
    generateStatistics();
}

// Hàm đóng modal thống kê
function closeStatisticsModal() {
    document.getElementById('statisticsModal').style.display = 'none';
}

// Hàm đóng modal chi tiết lớp
function closeClassDetailModal() {
    const modal = document.getElementById('classDetailModal');
    if (modal) {
        modal.style.display = 'none';
    }
}

// Hàm tạo báo cáo thống kê
async function generateStatistics() {
    const dateFrom = document.getElementById('stats-date-from').value;
    const dateTo = document.getElementById('stats-date-to').value;
    const contentDiv = document.getElementById('statisticsContent');

    if (!dateFrom || !dateTo) {
        showStatus('Vui lòng chọn khoảng thời gian', 'error');
        return;
    }

    // Validation: từ ngày phải <= đến ngày
    if (new Date(dateFrom) > new Date(dateTo)) {
        showStatus('Từ ngày phải nhỏ hơn hoặc bằng đến ngày', 'error');
        return;
    }

    contentDiv.innerHTML = `
        <div class="loading-message" style="text-align: center; padding: 40px;">
            <i class="fas fa-spinner fa-spin"></i> Đang tạo báo cáo thống kê...
        </div>
    `;

    try {
        const response = await fetch(`${API_BASE_URL}/api/attendance/statistics?date_from=${dateFrom}&date_to=${dateTo}`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                displayStatistics(result.data, dateFrom, dateTo);
            } else {
                throw new Error(result.message || 'API returned error');
            }
        } else {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
    } catch (error) {
        console.error('Error generating statistics:', error);
        contentDiv.innerHTML = `
            <div style="text-align: center; padding: 40px; color: #dc3545;">
                <i class="fas fa-exclamation-triangle"></i> Lỗi tạo báo cáo: ${error.message}
            </div>
        `;
    }
}

// Hàm hiển thị báo cáo thống kê
function displayStatistics(data, dateFrom, dateTo) {
    const contentDiv = document.getElementById('statisticsContent');
    const dateRange = dateFrom === dateTo ?
        `ngày ${formatDate(dateFrom)}` :
        `từ ${formatDate(dateFrom)} đến ${formatDate(dateTo)}`;

    let html = `
        <div style="margin-bottom: 20px;">
            <h4><i class="fas fa-calendar-alt"></i> Báo cáo thống kê điểm danh ${dateRange}</h4>
        </div>

        <div class="table-wrapper">
            <table class="data-table" id="statistics-table">
                <thead>
                    <tr>
                        <th>STT</th>
                        <th>Lớp</th>
                        <th>Tổng số SV</th>
                        <th>Đã điểm danh</th>
                        <th>Chưa điểm danh</th>
                        <th>Tỉ lệ điểm danh</th>
                        <th>Chi tiết</th>
                    </tr>
                </thead>
                <tbody>
    `;

    if (data && data.length > 0) {
        data.forEach((item, index) => {
            const attendanceRate = item.total_students > 0 ?
                ((item.attended_students / item.total_students) * 100).toFixed(1) : '0.0';

            html += `
                <tr>
                    <td>${index + 1}</td>
                    <td>${item.class_name}</td>
                    <td>${item.total_students}</td>
                    <td>${item.attended_students}</td>
                    <td>${item.total_students - item.attended_students}</td>
                    <td>${attendanceRate}%</td>
                    <td>
                        <button class="btn btn-sm btn-info" onclick="showClassDetail('${item.class_name}', '${dateFrom}', '${dateTo}')">
                            <i class="fas fa-list"></i> Danh sách sinh viên
                        </button>
                    </td>
                </tr>
            `;
        });
    } else {
        html += `
            <tr>
                <td colspan="7" style="text-align: center; padding: 20px; color: #666;">
                    <i class="fas fa-info-circle"></i> Không có dữ liệu trong khoảng thời gian này
                </td>
            </tr>
        `;
    }

    html += `
                </tbody>
            </table>
        </div>
    `;

    contentDiv.innerHTML = html;
}

// Hàm đóng modal chi tiết lớp học
function closeClassDetailModal() {
    document.getElementById('classDetailModal').style.display = 'none';
}

// Hàm xuất Excel báo cáo thống kê (từ modal)
function exportStatisticsToExcel() {
    const table = document.getElementById('statistics-table');
    if (!table) {
        showStatus('Không có dữ liệu để xuất', 'error');
        return;
    }

    const dateFrom = document.getElementById('stats-date-from').value;
    const dateTo = document.getElementById('stats-date-to').value;
    const filename = `bao-cao-thong-ke-${dateFrom}-${dateTo}.xlsx`;

    // Tạo bảng mới không có cột Chi tiết
    const exportTable = createTableWithoutDetailColumn(table);
    exportTableToExcel(exportTable, filename, 'Báo cáo thống kê điểm danh');
}

// Hàm xuất Excel báo cáo thống kê (từ trang chính)
function exportStatisticsMainToExcel() {
    const table = document.getElementById('statistics-main-table');
    if (!table) {
        showStatus('Không có dữ liệu để xuất', 'error');
        return;
    }

    const dateFrom = document.getElementById('stats-date-from-main').value;
    const dateTo = document.getElementById('stats-date-to-main').value;
    const filename = `bao-cao-thong-ke-${dateFrom}-${dateTo}.xlsx`;

    exportTableToExcel(table, filename, 'Báo cáo thống kê điểm danh');
}

// Hàm tạo bảng mới không có cột Chi tiết
function createTableWithoutDetailColumn(originalTable) {
    const newTable = originalTable.cloneNode(true);

    // Tìm và xóa cột Chi tiết (thường là cột cuối cùng)
    const headerRow = newTable.querySelector('thead tr');
    const bodyRows = newTable.querySelectorAll('tbody tr');

    if (headerRow) {
        const headers = headerRow.querySelectorAll('th');
        headers.forEach((header, index) => {
            if (header.textContent.trim().toLowerCase().includes('chi tiết')) {
                // Xóa header
                header.remove();

                // Xóa cell tương ứng trong tất cả các row
                bodyRows.forEach(row => {
                    const cells = row.querySelectorAll('td');
                    if (cells[index]) {
                        cells[index].remove();
                    }
                });
            }
        });
    }

    return newTable;
}

// Hàm xuất Excel chi tiết lớp học
function exportClassDetailToExcel() {
    const table = document.getElementById('class-detail-table');
    if (!table) {
        showStatus('Không có dữ liệu để xuất', 'error');
        return;
    }

    const className = document.getElementById('classDetailTitle').textContent;
    const filename = `chi-tiet-lop-${className.replace(/\s+/g, '-')}.xlsx`;

    exportTableToExcel(table, filename, `Chi tiết điểm danh lớp ${className}`);
}

// Hàm in báo cáo thống kê (từ modal)
function printStatistics() {
    const table = document.getElementById('statistics-table');
    if (!table) {
        showStatus('Không có dữ liệu để in', 'error');
        return;
    }

    const dateFrom = document.getElementById('stats-date-from').value;
    const dateTo = document.getElementById('stats-date-to').value;
    const title = `Báo cáo thống kê điểm danh từ ${formatDate(dateFrom)} đến ${formatDate(dateTo)}`;

    // Tạo bảng mới không có cột Chi tiết
    const printTable = createTableWithoutDetailColumn(table);
    printTableContent(printTable, title);
}

// Hàm in báo cáo thống kê (từ trang chính)
function printStatisticsMain() {
    const table = document.getElementById('statistics-main-table');
    if (!table) {
        showStatus('Không có dữ liệu để in', 'error');
        return;
    }

    const dateFrom = document.getElementById('stats-date-from-main').value;
    const dateTo = document.getElementById('stats-date-to-main').value;
    const title = `Báo cáo thống kê điểm danh từ ${formatDate(dateFrom)} đến ${formatDate(dateTo)}`;

    printTableContent(table, title);
}

// Hàm in chi tiết lớp học
function printClassDetail() {
    const table = document.getElementById('class-detail-table');
    if (!table) {
        showStatus('Không có dữ liệu để in', 'error');
        return;
    }

    const className = document.getElementById('classDetailTitle').textContent;
    const title = `Chi tiết điểm danh lớp ${className}`;

    printTableContent(table, title);
}

// Hàm helper format ngày
function formatDate(dateString) {
    const date = new Date(dateString);
    return date.toLocaleDateString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });
}

// Hàm xuất bảng ra Excel
function exportTableToExcel(table, filename, sheetName = 'Sheet1') {
    try {
        // Kiểm tra thư viện XLSX
        if (typeof XLSX === 'undefined') {
            throw new Error('Thư viện XLSX chưa được tải. Vui lòng tải lại trang.');
        }

        // Giới hạn độ dài tên sheet (Excel yêu cầu <= 31 ký tự)
        if (sheetName.length > 31) {
            sheetName = sheetName.substring(0, 28) + '...';
        }

        // Tạo workbook và worksheet
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.table_to_sheet(table);

        // Thêm worksheet vào workbook
        XLSX.utils.book_append_sheet(wb, ws, sheetName);

        // Xuất file
        XLSX.writeFile(wb, filename);

        showStatus('Xuất Excel thành công', 'success');
    } catch (error) {
        console.error('Error exporting to Excel:', error);
        showStatus('Lỗi xuất Excel: ' + error.message, 'error');
    }
}

// Hàm in bảng
function printTableContent(table, title = '') {
    try {
        const printWindow = window.open('', '_blank');
        const tableHtml = table.outerHTML;

        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>${title}</title>
                <meta charset="utf-8">
                <style>
                    body {
                        font-family: Arial, sans-serif;
                        margin: 20px;
                        font-size: 12px;
                    }
                    h1 {
                        text-align: center;
                        color: #333;
                        margin-bottom: 20px;
                    }
                    table {
                        width: 100%;
                        border-collapse: collapse;
                        margin-top: 10px;
                    }
                    th, td {
                        border: 1px solid #ddd;
                        padding: 8px;
                        text-align: left;
                    }
                    th {
                        background-color: #f2f2f2;
                        font-weight: bold;
                    }
                    .badge {
                        padding: 2px 6px;
                        border-radius: 3px;
                        font-size: 10px;
                    }
                    .badge-success {
                        background-color: #d4edda;
                        color: #155724;
                    }
                    .badge-danger {
                        background-color: #f8d7da;
                        color: #721c24;
                    }
                    @media print {
                        body { margin: 0; }
                        .no-print { display: none; }
                    }
                </style>
            </head>
            <body>
                ${title ? `<h1>${title}</h1>` : ''}
                ${tableHtml}
                <script>
                    window.onload = function() {
                        window.print();
                        window.onafterprint = function() {
                            window.close();
                        };
                    };
                </script>
            </body>
            </html>
        `;

        printWindow.document.write(html);
        printWindow.document.close();

    } catch (error) {
        console.error('Error printing table:', error);
        showStatus('Lỗi in ấn: ' + error.message, 'error');
    }
}

function openStudentManagement() {
    openStudentModal();
}

function openFaceRecognition() {
    // Implement face recognition functionality
    showStatus('Chức năng nhận diện khuôn mặt đang được phát triển', 'info');
}

function searchByMSSV() {
    const mssv = document.getElementById('mssv-input').value.trim();
    if (!mssv) {
        showStatus('Vui lòng nhập mã số sinh viên', 'warning');
        return;
    }

    // Implement MSSV search
    showStatus(`Đang tìm kiếm sinh viên: ${mssv}`, 'info');
}

function searchStudents() {
    const query = document.getElementById('student-search').value.trim();
    // Implement student search
}

async function editStudent(id) {
    // Mở modal sửa thông tin
    await openStudentModal(id);

    // Chờ một chút để modal được render
    await new Promise(resolve => setTimeout(resolve, 300));

    // Luôn hiển thị phần quản lý ảnh khi sửa
    const existingImagesSection = document.getElementById('existingImagesSection');
    if (existingImagesSection) {
        existingImagesSection.style.display = 'block';

        // Load danh sách ảnh sử dụng currentImageStudentCode được set bởi loadStudentData()
        if (currentImageStudentCode) {
            console.log('Loading images for student:', currentImageStudentCode);
            await loadStudentImages(currentImageStudentCode);
        }
    }
}

async function deleteStudent(id) {
    // Confirm deletion with option for hard delete
    const hardDelete = confirm('Bạn có muốn xóa vĩnh viễn sinh viên này khỏi database?\n\nChọn "OK" để xóa vĩnh viễn (không thể khôi phục)\nChọn "Cancel" để chỉ ẩn sinh viên (có thể khôi phục)');

    if (hardDelete || confirm('Bạn có chắc chắn muốn ẩn sinh viên này?')) {
        try {
            const url = hardDelete
                ? `${API_BASE_URL}/api/students/${id}?hard_delete=true`
                : `${API_BASE_URL}/api/students/${id}`;

            const response = await fetch(url, {
                method: 'DELETE',
                credentials: 'include'
            });

            const result = await response.json();

            if (result.success) {
                const message = hardDelete
                    ? 'Xóa vĩnh viễn sinh viên thành công'
                    : 'Ẩn sinh viên thành công';
                showStatus(message, 'success');

                // Clear image status cache for this student
                const row = document.querySelector(`tr[data-student-id="${id}"]`);
                const studentCode = row ? row.getAttribute('data-student-code') : null;
                if (studentCode) {
                    clearImageStatusCache(studentCode);
                }

                // Reload student list if we're on student section
                if (currentSection === 'student') {
                    loadStudents();
                }

                // Reload dashboard stats
                loadStatistics();
            } else {
                showStatus('Lỗi: ' + result.message, 'error');
            }
        } catch (error) {
            showStatus('Lỗi kết nối server', 'error');
        }
    }
}

// Image Management Variables
let currentImageStudentCode = null;
let currentImageStudentId = null;

async function loadStudentInfoForImages(studentCode) {
    const container = document.getElementById('imageStudentInfo');
    if (!container) {
        console.error('Container imageStudentInfo not found');
        return;
    }

    try {
        // Tìm thông tin sinh viên từ bảng
        const row = document.querySelector(`tr[data-student-code="${studentCode}"]`);
        if (row) {
            const cells = row.querySelectorAll('td');
            const fullName = cells[1].textContent;
            const className = cells[2].textContent;

            container.innerHTML = `
                <h4><i class="fas fa-user"></i> ${fullName}</h4>
                <p><i class="fas fa-id-card"></i> ${studentCode} | <i class="fas fa-graduation-cap"></i> ${className}</p>
            `;
        }
    } catch (error) {
        console.error('Error loading student info:', error);
    }
}

async function loadStudentImages(studentCode) {
    const grid = document.getElementById('imageGrid');
    if (!grid) {
        console.error('Grid imageGrid not found');
        return;
    }

    try {
        const response = await fetch(`${API_BASE_URL}/api/students/${studentCode}/check-images`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();

            if (result.new_image_files && result.new_image_files.length > 0) {
                grid.innerHTML = result.new_image_files.map(filename => `
                    <div class="image-item" data-filename="${filename}">
                        <img src="/datasets/new_persons/${studentCode}/${filename}" alt="${filename}">
                        <button class="image-delete-btn" onclick="deleteImage('${studentCode}', '${filename}')">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                `).join('');
            } else {
                grid.innerHTML = `
                    <div class="empty-message" style="grid-column: 1/-1;">
                        <i class="fas fa-images"></i>
                        <p>Không có ảnh nào</p>
                    </div>
                `;
            }
        }
    } catch (error) {
        console.error('Error loading images:', error);
        grid.innerHTML = `
            <div class="empty-message" style="grid-column: 1/-1;">
                <i class="fas fa-exclamation-triangle"></i>
                <p>Lỗi tải ảnh</p>
            </div>
        `;
    }
}

async function deleteImage(studentCode, filename) {
    if (!confirm(`Bạn có chắc chắn muốn xóa ảnh "${filename}"?`)) {
        return;
    }

    try {
        const response = await fetch(`${API_BASE_URL}/api/students/${studentCode}/images/${filename}`, {
            method: 'DELETE',
            credentials: 'include'
        });

        const result = await response.json();

        if (result.success) {
            showStatus('Đã xóa ảnh thành công', 'success');

            // Clear image status cache for this student
            clearImageStatusCache(studentCode);

            // Reload danh sách ảnh
            await loadStudentImages(studentCode);
        } else {
            showStatus('Lỗi: ' + result.message, 'error');
        }
    } catch (error) {
        showStatus('Lỗi kết nối server', 'error');
    }
}

// Select images for Image Management Modal
function selectImagesForManagement() {
    console.log('selectImagesForManagement called');
    const fileInput = document.getElementById('imageManagementFileInput');
    console.log('fileInput:', fileInput);
    if (!fileInput) {
        console.error('File input not found');
        showStatus('Lỗi: File input không tồn tại', 'error');
        return;
    }
    fileInput.click();
}

// Handle selected image files in Image Management Modal
async function handleImageManagementFiles(event) {
    const files = event.target.files;

    if (files.length === 0) {
        return;
    }

    if (!currentImageStudentCode) {
        showStatus('Lỗi: Không tìm thấy mã sinh viên', 'error');
        return;
    }

    let successCount = 0;
    let errorCount = 0;

    showStatus('Đang tải ảnh lên...', 'info');

    for (let i = 0; i < files.length; i++) {
        const file = files[i];

        // Validate file type
        if (!file.type.startsWith('image/')) {
            errorCount++;
            continue;
        }

        // Validate file size (max 5MB)
        if (file.size > 5 * 1024 * 1024) {
            showStatus(`Ảnh "${file.name}" quá lớn (tối đa 5MB)`, 'warning');
            errorCount++;
            continue;
        }

        try {
            // Read file as base64
            const imageData = await readFileAsBase64(file);

            // Upload image to server
            const response = await fetch(`${API_BASE_URL}/api/students/${currentImageStudentCode}/upload-image`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify({
                    image_base64: imageData,
                    filename: file.name
                })
            });

            const result = await response.json();

            if (result.success) {
                successCount++;
            } else {
                errorCount++;
            }
        } catch (error) {
            console.error('Error uploading file:', error);
            errorCount++;
        }
    }

    // Show status message
    if (successCount > 0) {
        showStatus(`Đã thêm ${successCount} ảnh thành công`, 'success');

        // Clear image status cache for this student
        clearImageStatusCache(currentImageStudentCode);

        // Reload images
        await loadStudentImages(currentImageStudentCode);
        // Reload student list to update status
        if (currentSection === 'student') {
            loadStudents();
        }
    }
    if (errorCount > 0) {
        showStatus(`Có ${errorCount} ảnh không thể thêm`, 'warning');
    }

    // Reset file input
    event.target.value = '';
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
                // Clear localStorage
                localStorage.removeItem('dormitory_token');
                localStorage.removeItem('dormitory_user');
                localStorage.removeItem('menuCache');

                // Redirect to login page
                window.location.href = '/login';
            } else {
                showStatus('Lỗi đăng xuất: ' + data.message, 'error');
            }
        })
        .catch(error => {
            // Force redirect even if API fails
            localStorage.removeItem('dormitory_token');
            localStorage.removeItem('dormitory_user');
            localStorage.removeItem('menuCache');
            window.location.href = '/';
        });
    }
}

// Modal functions
async function openStudentModal(studentId = null) {
    const modal = document.getElementById('studentModal');
    const modalTitle = document.getElementById('modalTitle');
    const form = document.getElementById('studentForm');
    const existingImagesSection = document.getElementById('existingImagesSection');

    // Reset form
    form.reset();
    document.getElementById('studentId').value = '';

    // Re-enable student code field (in case it was disabled from edit mode)
    document.getElementById('studentCode').disabled = false;

    // Ẩn phần quản lý ảnh mặc định
    if (existingImagesSection) {
        existingImagesSection.style.display = 'none';
    }

    // Load danh sách lớp học
    await loadClassOptions();

    if (studentId) {
        // Edit mode
        modalTitle.textContent = 'Sửa thông tin sinh viên';
        await loadStudentData(studentId);
    } else {
        // Add mode
        modalTitle.textContent = 'Thêm sinh viên mới';
    }

    // Show modal
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

async function loadClassOptions() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/classes?limit=1000`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                const classSelect = document.getElementById('className');
                classSelect.innerHTML = '<option value="">Chọn lớp học</option>';

                result.data.classes.forEach(classItem => {
                    const option = document.createElement('option');
                    option.value = classItem.class_code;
                    option.textContent = `${classItem.class_code} - ${classItem.class_name}`;
                    classSelect.appendChild(option);
                });
            }
        }
    } catch (error) {
        console.error('Error loading classes:', error);
    }
}

async function loadStudentData(studentId) {
    try {
        const response = await fetch(`${API_BASE_URL}/api/students/${studentId}`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                const student = result.data;

                // Fill form with student data
                document.getElementById('studentId').value = student.id;
                document.getElementById('studentCode').value = student.student_code || '';
                document.getElementById('fullName').value = student.full_name || '';
                document.getElementById('className').value = student.class_name || '';

                // Set current image student code for image management
                currentImageStudentCode = student.student_code;
                currentImageStudentId = student.id;

                // Disable student code field in edit mode
                document.getElementById('studentCode').disabled = true;
            }
        }
    } catch (error) {
        showStatus('Lỗi tải thông tin sinh viên', 'error');
    }
}

async function saveStudent() {
    const form = document.getElementById('studentForm');
    const formData = new FormData(form);
    const studentId = document.getElementById('studentId').value;

    // Validate required fields
    const studentCode = document.getElementById('studentCode').value.trim();
    const fullName = document.getElementById('fullName').value.trim();

    if (!studentCode || !fullName) {
        showStatus('Vui lòng nhập đầy đủ mã sinh viên và họ tên', 'warning');
        return;
    }

    // Prepare data
    const data = {
        student_code: studentCode,
        full_name: fullName,
        class_name: formData.get('class_name') || ''
    };

    // Add captured images if any
    if (capturedImages.length > 0) {
        data.images_base64 = capturedImages;
    }

    try {
        const url = studentId ?
            `${API_BASE_URL}/api/students/${studentId}` :
            `${API_BASE_URL}/api/students`;

        const method = studentId ? 'PUT' : 'POST';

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
            showStatus(studentId ? 'Cập nhật sinh viên thành công' : 'Thêm sinh viên thành công', 'success');
            closeStudentModal();

            // Clear image status cache for this student
            clearImageStatusCache(data.student_code);

            // Luôn reload student list
            await loadStudents();

            // Reload dashboard stats
            loadStatistics();
        } else {
            showStatus('Lỗi: ' + result.message, 'error');
        }
    } catch (error) {
        showStatus('Lỗi kết nối server', 'error');
    }
}

// Form submit handler
document.addEventListener('DOMContentLoaded', function() {
    const studentForm = document.getElementById('studentForm');
    if (studentForm) {
        studentForm.addEventListener('submit', function(e) {
            e.preventDefault();
            saveStudent();
        });
    }
});

// Close modal when clicking outside
document.addEventListener('click', function(e) {
    const modal = document.getElementById('studentModal');
    if (e.target === modal) {
        closeStudentModal();
    }
});

// Close modal with Escape key
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
        closeStudentModal();
    }
});

// Camera functionality
let cameraStream = null;
let capturedImages = [];

async function startCamera() {
    try {
        const video = document.getElementById('cameraVideo');
        const startBtn = document.getElementById('startCameraBtn');
        const captureBtn = document.getElementById('captureBtn');
        const stopBtn = document.getElementById('stopCameraBtn');

        // Request camera access
        cameraStream = await navigator.mediaDevices.getUserMedia({
            video: { width: 640, height: 480 }
        });

        video.srcObject = cameraStream;
        video.style.display = 'block';

        // Update button visibility
        startBtn.style.display = 'none';
        captureBtn.style.display = 'inline-flex';
        stopBtn.style.display = 'inline-flex';

        showStatus('Camera đã được bật', 'success');
    } catch (error) {
        showStatus('Không thể truy cập camera. Vui lòng kiểm tra quyền truy cập.', 'error');
    }
}

function captureImage() {
    const video = document.getElementById('cameraVideo');
    const canvas = document.getElementById('captureCanvas');
    const ctx = canvas.getContext('2d');

    // Set canvas size to match video
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    // Draw video frame to canvas
    ctx.drawImage(video, 0, 0);

    // Convert to base64
    const imageData = canvas.toDataURL('image/jpeg', 0.8);

    // Add to captured images array
    capturedImages.push(imageData);

    // Display captured image
    displayCapturedImages();

    showStatus(`Đã chụp ảnh ${capturedImages.length}`, 'success');
}

function displayCapturedImages() {
    const container = document.getElementById('capturedImages');

    const html = capturedImages.map((imageData, index) => `
        <div class="captured-image">
            <img src="${imageData}" alt="Captured ${index + 1}">
            <button class="remove-btn" onclick="removeCapturedImage(${index})">
                <i class="fas fa-times"></i>
            </button>
        </div>
    `).join('');

    container.innerHTML = html;
}

function removeCapturedImage(index) {
    capturedImages.splice(index, 1);
    displayCapturedImages();
    showStatus('Đã xóa ảnh', 'info');
}

function stopCamera() {
    const video = document.getElementById('cameraVideo');
    const startBtn = document.getElementById('startCameraBtn');
    const captureBtn = document.getElementById('captureBtn');
    const stopBtn = document.getElementById('stopCameraBtn');

    if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
        cameraStream = null;
    }

    // Check if elements exist before accessing them
    if (video) {
        video.style.display = 'none';
        video.srcObject = null;
    }

    // Update button visibility
    if (startBtn) startBtn.style.display = 'inline-flex';
    if (captureBtn) captureBtn.style.display = 'none';
    if (stopBtn) stopBtn.style.display = 'none';

    showStatus('Camera đã được tắt', 'info');
}

// Select images from computer
function selectImages() {
    const fileInput = document.getElementById('imageFileInput');
    if (fileInput) {
        fileInput.click();
    } else {
        showStatus('Lỗi: Không tìm thấy input file', 'error');
    }
}

// Handle selected image files
async function handleImageFiles(event) {
    const files = event.target.files;

    if (files.length === 0) {
        return;
    }

    let successCount = 0;
    let errorCount = 0;

    for (let i = 0; i < files.length; i++) {
        const file = files[i];

        // Validate file type
        if (!file.type.startsWith('image/')) {
            errorCount++;
            continue;
        }

        // Validate file size (max 5MB)
        if (file.size > 5 * 1024 * 1024) {
            showStatus(`Ảnh "${file.name}" quá lớn (tối đa 5MB)`, 'warning');
            errorCount++;
            continue;
        }

        try {
            // Read file as base64
            const imageData = await readFileAsBase64(file);

            // Add to captured images array
            capturedImages.push(imageData);
            successCount++;
        } catch (error) {
            console.error('Error reading file:', error);
            errorCount++;
        }
    }

    // Display all captured images
    displayCapturedImages();

    // Show status message
    if (successCount > 0) {
        showStatus(`Đã thêm ${successCount} ảnh`, 'success');
    }
    if (errorCount > 0) {
        showStatus(`Có ${errorCount} ảnh không thể thêm`, 'warning');
    }

    // Reset file input
    event.target.value = '';
}

// Helper function to read file as base64
function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = function(e) {
            resolve(e.target.result);
        };

        reader.onerror = function(error) {
            reject(error);
        };

        reader.readAsDataURL(file);
    });
}

// Reset camera when modal closes
function closeStudentModal() {
    const modal = document.getElementById('studentModal');
    if (modal) {
        modal.classList.remove('active');
        document.body.style.overflow = 'auto';
    }

    // Ẩn phần quản lý ảnh
    const existingImagesSection = document.getElementById('existingImagesSection');
    if (existingImagesSection) {
        existingImagesSection.style.display = 'none';
    }

    // Stop camera and reset after a short delay to avoid message overlap
    // Only stop camera if it's actually running
    setTimeout(() => {
        if (cameraStream) {
            stopCamera();
        }
        capturedImages = [];
        const capturedImagesContainer = document.getElementById('capturedImages');
        if (capturedImagesContainer) {
            capturedImagesContainer.innerHTML = '';
        }
    }, 100);
}

// Face Recognition System
let recognitionStream = null;
let recognitionInterval = null;
let isRecognizing = false;
let isProcessingRequest = false; // Flag để kiểm soát request
let lastRecognitionTime = 0;
const RECOGNITION_COOLDOWN = 1000; // 1 second between recognitions để tránh spam

async function startFaceRecognition() {
    try {
        const video = document.getElementById('recognitionVideo');
        const canvas = document.getElementById('recognitionCanvas');
        const placeholder = document.getElementById('cameraPlaceholder');
        const startBtn = document.getElementById('startRecognitionBtn');
        const stopBtn = document.getElementById('stopRecognitionBtn');
        const statusIndicator = document.querySelector('#recognitionStatus .status-indicator');

        // Request camera access
        recognitionStream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 640 },
                height: { ideal: 480 },
                facingMode: 'user'
            }
        });

        video.srcObject = recognitionStream;

        // Show video, hide placeholder
        video.style.display = 'block';
        canvas.style.display = 'block';
        placeholder.style.display = 'none';

        // Update buttons
        const restartBtn = document.getElementById('restartRecognitionBtn');
        startBtn.style.display = 'none';
        stopBtn.style.display = 'inline-flex';
        restartBtn.style.display = 'none';

        // Update status
        statusIndicator.className = 'status-indicator recognizing';
        statusIndicator.innerHTML = '<i class="fas fa-eye"></i> Đang nhận diện...';

        isRecognizing = true;
        isProcessingRequest = false; // Reset flag khi bắt đầu

        // Start recognition loop
        video.addEventListener('loadedmetadata', () => {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;

            recognitionInterval = setInterval(processRecognition, 1000); // Process every 1 second để tránh spam request
        });

        showStatus('Camera nhận diện đã được bật', 'success');

    } catch (error) {
        showStatus('Không thể truy cập camera. Vui lòng kiểm tra quyền truy cập.', 'error');

        const statusIndicator = document.querySelector('#recognitionStatus .status-indicator');
        statusIndicator.className = 'status-indicator error';
        statusIndicator.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Lỗi camera';
    }
}

async function processRecognition() {
    // **CHỈ XỬ LÝ KHI KHÔNG CÓ REQUEST ĐANG CHẠY**
    if (!isRecognizing || isProcessingRequest) return;

    const now = Date.now();
    if (now - lastRecognitionTime < RECOGNITION_COOLDOWN) return;

    try {
        // **SET FLAG ĐỂ NGĂN REQUEST KHÁC**
        isProcessingRequest = true;

        const video = document.getElementById('recognitionVideo');
        const canvas = document.getElementById('recognitionCanvas');
        const ctx = canvas.getContext('2d');

        // Draw current frame to canvas
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        // Convert to base64
        const frameData = canvas.toDataURL('image/jpeg', 0.8);

        // Get selected access type
        const accessType = document.querySelector('input[name="accessType"]:checked').value;

        // Send to recognition API
        const response = await fetch(`${API_BASE_URL}/api/recognize`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                frame: frameData,
                auto_log_access: true,
                access_type: parseInt(accessType),
                gate_location: 'Cổng chính',
                device_id: 'FACE_RECOGNITION_CAM',
                device_name: 'Camera nhận diện khuôn mặt'
            })
        });

        const result = await response.json();

        if (result.success) {
            if (result.results && result.results.length > 0) {
                // Nhận diện thành công
                const student = result.results[0];

                // Display student info
                displayRecognizedStudent(student);

                // Draw bounding box on canvas
                drawBoundingBox(ctx, student.bbox, student.name, student.score);

                // Show success message and auto-hide after 3 seconds
                showAccessSuccess(accessType, student);

                // **DỪNG HOÀN TOÀN SAU KHI THÀNH CÔNG NHƯNG GIỮ ẢNH**

                // Hiển thị kết quả trong 3s rồi dừng hoàn toàn nhưng giữ ảnh
                setTimeout(() => {
                    stopFaceRecognitionKeepImage(true, student.name);
                }, 3000);

                lastRecognitionTime = now;
            } else {
                // Không nhận diện được - hiển thị thông báo
                displayRecognitionFailure(result);

                // Clear canvas overlay
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

                // **RESET FLAG ĐỂ CHO PHÉP REQUEST TIẾP THEO**
                isProcessingRequest = false;
            }
        } else {
            // Lỗi API
            displayRecognitionError(result.error || 'Lỗi không xác định');

            // Clear canvas overlay
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

            // **RESET FLAG ĐỂ CHO PHÉP REQUEST TIẾP THEO**
            isProcessingRequest = false;
        }

    } catch (error) {
        // **RESET FLAG KHI CÓ LỖI**
        isProcessingRequest = false;
    }
}



function drawBoundingBox(ctx, bbox, name, score) {
    const [x1, y1, x2, y2] = bbox;

    // Draw bounding box
    ctx.strokeStyle = '#00ff00';
    ctx.lineWidth = 3;
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

    // Draw label background
    const label = `${name} (${(score * 100).toFixed(1)}%)`;
    ctx.font = '16px Arial';
    const textWidth = ctx.measureText(label).width;

    ctx.fillStyle = 'rgba(0, 255, 0, 0.8)';
    ctx.fillRect(x1, y1 - 25, textWidth + 10, 25);

    // Draw label text
    ctx.fillStyle = 'white';
    ctx.fillText(label, x1 + 5, y1 - 8);
}

function displayRecognitionFailure(result) {
    const container = document.getElementById('student-info-display');
    const statusIndicator = document.querySelector('#recognitionStatus .status-indicator');

    // Update status indicator
    statusIndicator.className = 'status-indicator error';

    if (result.faces_detected === 0) {
        // Không phát hiện khuôn mặt
        statusIndicator.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Không phát hiện khuôn mặt';

        container.innerHTML = `
            <div class="recognition-failure-card">
                <div class="failure-icon">
                    <i class="fas fa-user-times"></i>
                </div>
                <h4>Không phát hiện khuôn mặt</h4>
                <p>${result.message}</p>
                <div class="failure-tips">
                    <small>
                        <i class="fas fa-lightbulb"></i>
                        Đảm bảo khuôn mặt rõ ràng và đủ sáng
                    </small>
                </div>
            </div>
        `;
    } else if (result.recognized_faces === 0 && result.faces_detected > 0) {
        // Phát hiện khuôn mặt nhưng không nhận diện được
        statusIndicator.innerHTML = '<i class="fas fa-question-circle"></i> Không nhận diện được';

        container.innerHTML = `
            <div class="recognition-failure-card">
                <div class="failure-icon">
                    <i class="fas fa-user-question"></i>
                </div>
                <h4>Khuôn mặt không được nhận diện</h4>
                <p>${result.message}</p>
                <div class="failure-details">
                    <small>Phát hiện ${result.faces_detected} khuôn mặt</small>
                </div>
                <div class="failure-tips">
                    <small>
                        <i class="fas fa-info-circle"></i>
                        Khuôn mặt không có trong database hoặc độ chính xác thấp
                    </small>
                </div>
            </div>
        `;
    }

    // Show notification
    showStatus(result.message, 'warning');
}

function displayRecognitionError(errorMessage) {
    const container = document.getElementById('student-info-display');
    const statusIndicator = document.querySelector('#recognitionStatus .status-indicator');

    // Update status indicator
    statusIndicator.className = 'status-indicator error';
    statusIndicator.innerHTML = '<i class="fas fa-exclamation-circle"></i> Lỗi nhận diện';

    container.innerHTML = `
        <div class="recognition-failure-card">
            <div class="failure-icon">
                <i class="fas fa-exclamation-triangle"></i>
            </div>
            <h4>Lỗi hệ thống</h4>
            <p>${errorMessage}</p>
            <div class="failure-tips">
                <small>
                    <i class="fas fa-redo"></i>
                    Vui lòng thử lại sau
                </small>
            </div>
        </div>
    `;

    // Show notification
    showStatus('Lỗi nhận diện: ' + errorMessage, 'error');
}

function displayRecognizedStudent(student) {
    const container = document.getElementById('student-info-display');
    const statusIndicator = document.querySelector('#recognitionStatus .status-indicator');

    // Kiểm tra xem sinh viên có trong database không
    const foundInDb = student.found_in_db !== false; // Default true nếu không có field này

    // Update status dựa trên kết quả tìm kiếm
    if (foundInDb) {
        statusIndicator.className = 'status-indicator success';
        statusIndicator.innerHTML = '<i class="fas fa-check-circle"></i> Nhận diện thành công';
    } else {
        statusIndicator.className = 'status-indicator warning';
        statusIndicator.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Nhận diện nhưng chưa có thông tin';
    }

    // **THÔNG TIN VÀO/RA TỪ API**
    const smartAccessType = student.access_type || 1; // Default vào
    const actionText = student.action_text || 'vào';
    const isEntry = smartAccessType === 1;
    const accessIcon = isEntry ? 'fa-sign-in-alt' : 'fa-sign-out-alt';
    const accessColor = isEntry ? '#28a745' : '#dc3545';
    const accessText = isEntry ? 'VÀO KTX' : 'RA KHỎI KTX';

    // Tạo card thông tin sinh viên với trạng thái database
    const studentCard = `
        <div class="student-info-card ${!foundInDb ? 'unknown-student' : ''}">
            ${!foundInDb ? `
                <div class="database-status-banner" style="background-color: #ffc107; color: #212529;">
                    <i class="fas fa-database"></i>
                    <span>CHƯA CÓ THÔNG TIN TRONG DATABASE</span>
                </div>
            ` : ''}

            ${student.access_logged ? `
                <div class="access-status-banner" style="background-color: ${accessColor};">
                    <i class="fas ${accessIcon}"></i>
                    <span>${accessText}</span>
                </div>
            ` : ''}

            <div class="student-info-header">
                <div class="student-avatar ${!foundInDb ? 'unknown-avatar' : ''}">
                    ${foundInDb ? student.student_code.substring(0, 2) : '?'}
                </div>
                <div class="student-basic-info">
                    <h4>${student.name}</h4>
                    <div class="student-code">${student.student_code}</div>
                    ${!foundInDb ? `
                        <div class="recognition-score">
                            <i class="fas fa-percentage"></i>
                            Độ chính xác: ${(student.score * 100).toFixed(1)}%
                        </div>
                    ` : ''}
                </div>
            </div>
            <div class="student-details">
                <div class="detail-item ${!foundInDb ? 'missing-info' : ''}">
                    <i class="fas fa-home"></i>
                    <span>Phòng: ${student.room_number || 'Chưa có thông tin'}</span>
                </div>
                <div class="detail-item ${!foundInDb ? 'missing-info' : ''}">
                    <i class="fas fa-graduation-cap"></i>
                    <span>Lớp: ${student.class_name || 'Chưa có thông tin'}</span>
                </div>
                <div class="detail-item ${!foundInDb ? 'missing-info' : ''}">
                    <i class="fas fa-birthday-cake"></i>
                    <span>Sinh: ${student.birth_date || 'Chưa có thông tin'}</span>
                </div>
                <div class="detail-item">
                    <i class="fas fa-robot"></i>
                    <span>Nhận diện khuôn mặt</span>
                </div>
                ${student.access_logged ? `
                    <div class="detail-item access-logged">
                        <i class="fas fa-check-circle" style="color: ${accessColor};"></i>
                        <span>Đã ghi nhận ${actionText} KTX</span>
                    </div>
                ` : ''}
                ${!foundInDb ? `
                    <div class="detail-item missing-info">
                        <i class="fas fa-info-circle"></i>
                        <span>Vui lòng cập nhật thông tin sinh viên trong hệ thống</span>
                    </div>
                ` : ''}
            </div>
        </div>
    `;

    container.innerHTML = studentCard;
}

function showAccessSuccess(accessType, student) {
    const message = document.getElementById('accessSuccessMessage');
    const text = document.getElementById('accessSuccessText');

    // **SỬ DỤNG THÔNG TIN TỪ API RESPONSE**
    const smartAccessType = student.access_type || accessType; // Ưu tiên từ API
    const actionText = student.action_text || (smartAccessType === 1 ? 'vào KTX' : 'ra khỏi KTX'); // Từ API hoặc fallback

    text.textContent = `${student.name} đã ${actionText} thành công!`;

    message.style.display = 'block';

    // Auto hide after 3 seconds
    setTimeout(() => {
        message.style.display = 'none';
    }, 3000);
}

function stopFaceRecognition(isAutoStop = false, studentName = '') {
    const video = document.getElementById('recognitionVideo');
    const canvas = document.getElementById('recognitionCanvas');
    const placeholder = document.getElementById('cameraPlaceholder');
    const startBtn = document.getElementById('startRecognitionBtn');
    const stopBtn = document.getElementById('stopRecognitionBtn');
    const restartBtn = document.getElementById('restartRecognitionBtn');
    const statusIndicator = document.querySelector('#recognitionStatus .status-indicator');

    isRecognizing = false;
    isProcessingRequest = false; // Reset flag khi dừng

    // Stop recognition interval
    if (recognitionInterval) {
        clearInterval(recognitionInterval);
        recognitionInterval = null;
    }

    // **DỪNG HOÀN TOÀN - TẮT CAMERA VÀ RESET VỀ TRẠNG THÁI BAN ĐẦU**

    // Stop camera stream
    if (recognitionStream) {
        recognitionStream.getTracks().forEach(track => track.stop());
        recognitionStream = null;
    }

    // Hide video, show placeholder
    video.style.display = 'none';
    canvas.style.display = 'none';
    placeholder.style.display = 'flex';
    video.srcObject = null;

    // Update buttons - chỉ hiển thị nút "Bắt đầu nhận diện"
    startBtn.style.display = 'inline-flex';
    stopBtn.style.display = 'none';
    restartBtn.style.display = 'none';

    // Update status
    if (isAutoStop && studentName) {
        statusIndicator.className = 'status-indicator success';
        statusIndicator.innerHTML = '<i class="fas fa-check-circle"></i> Hoàn thành nhận diện';
        showStatus(`Nhận diện thành công cho ${studentName}. Bấm "Bắt đầu nhận diện" để tiếp tục.`, 'success');

        // Giữ thông tin sinh viên hiển thị
    } else {
        statusIndicator.className = 'status-indicator waiting';
        statusIndicator.innerHTML = '<i class="fas fa-clock"></i> Chờ nhận diện';
        showStatus('Đã dừng nhận diện khuôn mặt', 'info');

        // Clear student info cho manual stop
        const container = document.getElementById('student-info-display');
        container.innerHTML = `
            <div class="empty-message">
                <i class="fas fa-user-slash"></i>
                <p>Chưa có thông tin sinh viên</p>
                <small>Vui lòng bắt đầu nhận diện khuôn mặt</small>
            </div>
        `;
    }
}

function stopFaceRecognitionKeepImage(isAutoStop = false, studentName = '') {
    const video = document.getElementById('recognitionVideo');
    const canvas = document.getElementById('recognitionCanvas');
    const placeholder = document.getElementById('cameraPlaceholder');
    const startBtn = document.getElementById('startRecognitionBtn');
    const stopBtn = document.getElementById('stopRecognitionBtn');
    const restartBtn = document.getElementById('restartRecognitionBtn');
    const statusIndicator = document.querySelector('#recognitionStatus .status-indicator');

    isRecognizing = false;
    isProcessingRequest = false; // Reset flag khi dừng

    // Stop recognition interval
    if (recognitionInterval) {
        clearInterval(recognitionInterval);
        recognitionInterval = null;
    }

    // **DỪNG NHƯNG GIỮ ẢNH CUỐI CÙNG**

    // Stop camera stream
    if (recognitionStream) {
        recognitionStream.getTracks().forEach(track => track.stop());
        recognitionStream = null;
    }

    // Giữ video và canvas hiển thị (không ẩn)
    video.style.display = 'block';
    canvas.style.display = 'block';
    placeholder.style.display = 'none';
    video.srcObject = null;

    // Update buttons - hiển thị nút "Bắt đầu nhận diện" để có thể nhận diện tiếp
    startBtn.style.display = 'inline-flex';
    stopBtn.style.display = 'none';
    restartBtn.style.display = 'none';

    // Update status
    if (isAutoStop && studentName) {
        statusIndicator.className = 'status-indicator success';
        statusIndicator.innerHTML = '<i class="fas fa-check-circle"></i> Hoàn thành nhận diện';
        showStatus(`Nhận diện thành công cho ${studentName}. Ảnh đã được giữ lại.`, 'success');

        // Giữ thông tin sinh viên hiển thị
    } else {
        statusIndicator.className = 'status-indicator waiting';
        statusIndicator.innerHTML = '<i class="fas fa-clock"></i> Chờ nhận diện';
        showStatus('Đã dừng nhận diện khuôn mặt', 'info');
    }
}

function restartFaceRecognition() {
    // Bắt đầu lại từ đầu - giống như bấm "Bắt đầu nhận diện"
    startFaceRecognition();
}

async function searchByMSSV() {
    const input = document.getElementById('mssv-input');
    const studentCode = input.value.trim();

    if (!studentCode) {
        showStatus('Vui lòng nhập mã sinh viên', 'error');
        return;
    }

    try {
        // Search for student by code
        const response = await fetch(`${API_BASE_URL}/api/students?search=${studentCode}`, {
            credentials: 'include'
        });

        const result = await response.json();

        if (result.success && result.data && result.data.length > 0) {
            const student = result.data.find(s => s.student_code === studentCode);

            if (student) {
                // Display student info
                displayManualStudent(student);

                // Create access log
                const accessType = document.querySelector('input[name="accessType"]:checked').value;
                await createManualAccessLog(student.student_code, accessType);

                // Show success message
                showAccessSuccess(accessType, { name: student.full_name, student_code: student.student_code });

                // Clear input
                input.value = '';
            } else {
                showStatus('Không tìm thấy sinh viên với mã này', 'error');
            }
        } else {
            showStatus('Không tìm thấy sinh viên với mã này', 'error');
        }

    } catch (error) {
        console.error('Error searching student:', error);
        showStatus('Lỗi kết nối server', 'error');
    }
}

function displayManualStudent(student) {
    const container = document.getElementById('student-info-display');
    const statusIndicator = document.querySelector('#recognitionStatus .status-indicator');

    // Update status
    statusIndicator.className = 'status-indicator success';
    statusIndicator.innerHTML = '<i class="fas fa-check-circle"></i> Tìm thấy sinh viên';

    // Create student info card
    const studentCard = `
        <div class="student-info-card">
            <div class="student-info-header">
                <div class="student-avatar">
                    ${student.student_code.substring(0, 2)}
                </div>
                <div class="student-basic-info">
                    <h4>${student.full_name}</h4>
                    <div class="student-code">${student.student_code}</div>
                </div>
            </div>
            <div class="student-details">
                <div class="detail-item">
                    <i class="fas fa-home"></i>
                    <span>Phòng: ${student.room_number || 'Chưa có'}</span>
                </div>
                <div class="detail-item">
                    <i class="fas fa-graduation-cap"></i>
                    <span>Lớp: ${student.class_name || 'Chưa có'}</span>
                </div>
                <div class="detail-item">
                    <i class="fas fa-birthday-cake"></i>
                    <span>Sinh: ${student.birth_date || 'Chưa có'}</span>
                </div>
                <div class="detail-item">
                    <i class="fas fa-keyboard"></i>
                    <span>Nhập thủ công</span>
                </div>
            </div>
        </div>
    `;

    container.innerHTML = studentCard;
}

async function createManualAccessLog(studentCode, accessType) {
    try {
        const response = await fetch(`${API_BASE_URL}/api/access-logs`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
                student_code: studentCode,
                access_type: parseInt(accessType),
                gate_location: 'Cổng chính',
                verification_method: 'Nhập thủ công',
                notes: 'Nhập mã sinh viên thủ công'
            })
        });

        const result = await response.json();

        if (result.success) {
            console.log('Access log created successfully');

            // Reload access logs if we're on that section
            if (currentSection === 'access-logs') {
                loadAccessLogs();
            }

            // Reload dashboard stats
            loadStatistics();
        }

    } catch (error) {
        console.error('Error creating access log:', error);
    }
}

// Auto-stop recognition when switching sections
function showSection(sectionName) {
    // Stop face recognition when leaving checkin section
    if (currentSection === 'checkin' && sectionName !== 'checkin') {
        stopFaceRecognition();
    }

    // Hide all sections
    document.querySelectorAll('.dashboard-section').forEach(section => {
        section.style.display = 'none';
    });

    // Show selected section
    document.getElementById(`${sectionName}-section`).style.display = 'block';

    // Update active nav item
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.remove('active');
    });
    document.querySelector(`[onclick="showSection('${sectionName}')"]`).classList.add('active');

    currentSection = sectionName;

    // Load section-specific data
    switch (sectionName) {
        case 'dashboard':
            loadStatistics();
            loadRecentActivity();
            break;
        case 'student':
            loadStudents();
            break;
        case 'access-logs':
            loadAccessLogs();
            break;
        case 'checkin':
            // Reset recognition status when entering checkin section
            const statusIndicator = document.querySelector('#recognitionStatus .status-indicator');
            if (statusIndicator) {
                statusIndicator.className = 'status-indicator waiting';
                statusIndicator.innerHTML = '<i class="fas fa-clock"></i> Chờ nhận diện';
            }
            break;
    }
}

// Training Functions
function openTrainingModal() {
    console.log('openTrainingModal called');
    const trainingModal = document.getElementById('trainingModal');
    console.log('trainingModal:', trainingModal);
    if (trainingModal) {
        trainingModal.classList.add('active');

        // Reset modal state
        const trainingStatus = document.getElementById('trainingStatus');
        const confirmBtn = document.getElementById('confirmTrainingBtn');
        const cancelBtn = document.getElementById('cancelTrainingBtn');

        if (trainingStatus) trainingStatus.style.display = 'none';
        if (confirmBtn) {
            confirmBtn.style.display = 'inline-flex';
            confirmBtn.disabled = false;
        }
        if (cancelBtn) cancelBtn.style.display = 'inline-flex';
    } else {
        console.error('Training modal not found');
    }
}

function closeTrainingModal() {
    const trainingModal = document.getElementById('trainingModal');
    if (trainingModal) {
        trainingModal.classList.remove('active');
    }
}

// Individual Training Modal
let currentTrainingStudentCode = null;
let currentTrainingStudentName = null;

function openIndividualTrainingModal(studentCode, studentName) {
    currentTrainingStudentCode = studentCode;
    currentTrainingStudentName = studentName;

    const modal = document.getElementById('individualTrainingModal');
    const infoDiv = document.getElementById('individualTrainingInfo');

    if (infoDiv) {
        infoDiv.innerHTML = `
            <p><strong>Bạn có chắc chắn muốn training dữ liệu khuôn mặt cho sinh viên này?</strong></p>
            <div style="background: #f8f9fa; padding: 15px; border-radius: 8px; margin: 10px 0;">
                <h4><i class="fas fa-user"></i> ${studentName}</h4>
                <p><i class="fas fa-id-card"></i> Mã sinh viên: ${studentCode}</p>
            </div>
        `;
    }

    if (modal) {
        modal.classList.add('active');
    }
}

function closeIndividualTrainingModal() {
    const modal = document.getElementById('individualTrainingModal');
    if (modal) {
        modal.classList.remove('active');
    }

    // Reset status
    const statusDiv = document.getElementById('individualTrainingStatus');
    if (statusDiv) {
        statusDiv.style.display = 'none';
    }

    // Reset buttons
    const confirmBtn = document.getElementById('confirmIndividualTrainingBtn');
    const cancelBtn = document.getElementById('cancelIndividualTrainingBtn');
    if (confirmBtn) {
        confirmBtn.style.display = 'inline-flex';
        confirmBtn.disabled = false;
    }
    if (cancelBtn) {
        cancelBtn.innerHTML = '<i class="fas fa-times"></i> Hủy';
    }

    currentTrainingStudentCode = null;
    currentTrainingStudentName = null;
}

async function confirmIndividualTraining() {
    if (!currentTrainingStudentCode) {
        showStatus('Lỗi: Không tìm thấy mã sinh viên', 'error');
        return;
    }

    try {
        const trainingStatus = document.getElementById('individualTrainingStatus');
        const confirmBtn = document.getElementById('confirmIndividualTrainingBtn');
        const cancelBtn = document.getElementById('cancelIndividualTrainingBtn');

        // Show loading state
        if (trainingStatus) {
            trainingStatus.style.display = 'block';
            trainingStatus.innerHTML = `
                <i class="fas fa-spinner fa-spin" style="color: #1976d2; font-size: 1.5em;"></i>
                <div style="margin-top: 10px; color: #1976d2; font-weight: 600;">
                    <span>Đang training sinh viên ${currentTrainingStudentName}...</span>
                </div>
                <div style="margin-top: 5px; color: #666; font-size: 0.9em;">
                    Vui lòng chờ trong giây lát...
                </div>
            `;
        }

        // Hide confirm button, change cancel to close
        if (confirmBtn) confirmBtn.style.display = 'none';
        if (cancelBtn) cancelBtn.innerHTML = '<i class="fas fa-times"></i> Đóng';

        // Call API
        const response = await fetch(`${API_BASE_URL}/api/students/${currentTrainingStudentCode}/training`, {
            method: 'POST',
            credentials: 'include'
        });

        const result = await response.json();

        if (result.success) {
            // Success
            if (trainingStatus) {
                trainingStatus.innerHTML = `
                    <i class="fas fa-check-circle" style="color: #28a745; font-size: 1.5em;"></i>
                    <div style="margin-top: 10px; color: #28a745; font-weight: 600;">
                        Training thành công!
                    </div>
                    <div style="margin-top: 5px; color: #666; font-size: 0.9em;">
                        ${result.message}
                    </div>
                `;
            }

            showStatus(`Training thành công cho sinh viên ${currentTrainingStudentName}`, 'success');

            // Clear image status cache for this student
            clearImageStatusCache(currentTrainingStudentCode);

            // Reload student list to update status
            if (currentSection === 'student') {
                setTimeout(() => {
                    loadStudents();
                }, 1000);
            }

        } else {
            // Error
            if (trainingStatus) {
                trainingStatus.innerHTML = `
                    <i class="fas fa-exclamation-triangle" style="color: #dc3545; font-size: 1.5em;"></i>
                    <div style="margin-top: 10px; color: #dc3545; font-weight: 600;">
                        Training thất bại!
                    </div>
                    <div style="margin-top: 5px; color: #666; font-size: 0.9em;">
                        ${result.message}
                    </div>
                `;
            }

            showStatus(`Training thất bại: ${result.message}`, 'error');
        }

    } catch (error) {
        console.error('Error during individual training:', error);

        const trainingStatus = document.getElementById('individualTrainingStatus');
        if (trainingStatus) {
            trainingStatus.innerHTML = `
                <i class="fas fa-exclamation-triangle" style="color: #dc3545; font-size: 1.5em;"></i>
                <div style="margin-top: 10px; color: #dc3545; font-weight: 600;">
                    Lỗi kết nối!
                </div>
                <div style="margin-top: 5px; color: #666; font-size: 0.9em;">
                    Không thể kết nối đến server
                </div>
            `;
        }

        showStatus('Lỗi kết nối server', 'error');
    }
}

async function confirmTraining() {
    try {
        const trainingStatus = document.getElementById('trainingStatus');
        const trainingStatusText = document.getElementById('trainingStatusText');
        const confirmBtn = document.getElementById('confirmTrainingBtn');
        const cancelBtn = document.getElementById('cancelTrainingBtn');
        const trainingMenu = document.querySelector('.training-menu');

        // Show loading state with progress bar
        if (trainingStatus) {
            trainingStatus.style.display = 'block';
            // Thêm progress bar vào status
            trainingStatus.innerHTML = `
                <i class="fas fa-spinner fa-spin" style="color: #1976d2; font-size: 1.5em;"></i>
                <div style="margin-top: 10px; color: #1976d2; font-weight: 600;">
                    <span id="trainingStatusText">Đang khởi tạo training...</span>
                </div>
                <div style="margin-top: 15px; width: 100%;">
                    <div style="background: #e0e0e0; border-radius: 10px; height: 20px; overflow: hidden;">
                        <div id="trainingProgressBar" style="background: linear-gradient(90deg, #1976d2, #42a5f5); height: 100%; width: 0%; transition: width 0.3s ease;"></div>
                    </div>
                    <div id="trainingProgressText" style="margin-top: 5px; color: #666; font-size: 0.9em; text-align: center;">0%</div>
                </div>
                <div id="trainingTimeText" style="margin-top: 5px; color: #999; font-size: 0.85em; text-align: center;">Thời gian: 0s</div>
            `;
        }
        if (confirmBtn) confirmBtn.style.display = 'none';
        if (cancelBtn) cancelBtn.style.display = 'none';

        // Disable training menu
        if (trainingMenu) {
            trainingMenu.style.opacity = '0.6';
            trainingMenu.style.pointerEvents = 'none';
        }

        // Bắt đầu đếm thời gian
        const startTime = Date.now();
        const timeInterval = setInterval(() => {
            const elapsed = Math.floor((Date.now() - startTime) / 1000);
            const timeText = document.getElementById('trainingTimeText');
            if (timeText) {
                timeText.textContent = `Thời gian: ${elapsed}s`;
            }
        }, 1000);

        // Call training API (fallback - không dùng EventSource vì có thể không hoạt động tốt)
        const response = await fetch(`${API_BASE_URL}/api/training`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            credentials: 'include'
        });

        const result = await response.json();
        clearInterval(timeInterval);
        const elapsed = Math.floor((Date.now() - startTime) / 1000);

        // Cập nhật progress bar lên 100%
        const progressBar = document.getElementById('trainingProgressBar');
        const progressText = document.getElementById('trainingProgressText');
        const statusText = document.getElementById('trainingStatusText');
        const timeText = document.getElementById('trainingTimeText');

        if (result.success) {
            if (progressBar) progressBar.style.width = '100%';
            if (progressText) progressText.textContent = '100%';
            if (statusText) statusText.textContent = 'Training hoàn thành thành công!';
            if (timeText) timeText.textContent = `Hoàn thành trong ${elapsed}s`;

            // Show success message
            showStatus('✅ Training hoàn thành thành công! Hệ thống đã cập nhật dữ liệu nhận diện khuôn mặt', 'success');

            // Close modal after 2 seconds
            setTimeout(() => {
                closeTrainingModal();
                // Reload page to refresh data
                window.location.reload();
            }, 2000);

        } else {
            if (statusText) {
                statusText.textContent = `Training thất bại: ${result.error || result.message}`;
            }

            showStatus(`❌ Training thất bại: ${result.error || result.message}`, 'error');

            // Show buttons again after 3 seconds
            setTimeout(() => {
                if (confirmBtn) confirmBtn.style.display = 'inline-flex';
                if (cancelBtn) cancelBtn.style.display = 'inline-flex';
            }, 3000);
        }

    } catch (error) {
        console.error('Error during training:', error);

        const trainingStatusText = document.getElementById('trainingStatusText');
        const confirmBtn = document.getElementById('confirmTrainingBtn');
        const cancelBtn = document.getElementById('cancelTrainingBtn');

        if (trainingStatusText) {
            trainingStatusText.textContent = 'Lỗi kết nối server';
        }

        showStatus('❌ Lỗi kết nối server trong quá trình training', 'error');

        // Show buttons again after 3 seconds
        setTimeout(() => {
            if (confirmBtn) confirmBtn.style.display = 'inline-flex';
            if (cancelBtn) cancelBtn.style.display = 'inline-flex';
        }, 3000);

    } finally {
        // Restore training menu
        const trainingMenu = document.querySelector('.training-menu');
        if (trainingMenu) {
            trainingMenu.style.opacity = '1';
            trainingMenu.style.pointerEvents = 'auto';
        }
    }
}

// =====================================================
// CLEANUP KHI ĐÓNG TRANG
// =====================================================

// Dừng camera khi đóng tab hoặc reload trang
window.addEventListener('beforeunload', () => {
    if (typeof stopAutoAttendance === 'function') {
        stopAutoAttendance();
    }
});

// Dừng camera khi ẩn trang (chuyển tab)
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        // Trang bị ẩn - tạm dừng camera để tiết kiệm tài nguyên
        if (typeof stopAutoAttendance === 'function' && currentSection === 'checkin') {
            console.log('⏸️ Trang bị ẩn - tạm dừng camera');
            stopAutoAttendance();
        }
    } else {
        // Trang được hiển thị lại - khởi động lại camera nếu đang ở trang checkin
        if (typeof initAutoAttendance === 'function' && currentSection === 'checkin') {
            console.log('▶️ Trang hiển thị lại - khởi động camera');
            setTimeout(() => {
                initAutoAttendance();
            }, 500);
        }
    }
});

// ===== STATISTICS PAGE FUNCTIONS =====

// Khởi tạo trang thống kê
let initializeStatisticsPageRetries = 0;
function initializeStatisticsPage() {
    console.log('Initializing statistics page... (attempt ' + (initializeStatisticsPageRetries + 1) + ')');

    // Check if elements exist, if not wait a bit
    const dateFromEl = document.getElementById('stats-date-from-main');
    const dateToEl = document.getElementById('stats-date-to-main');

    if (!dateFromEl || !dateToEl) {
        initializeStatisticsPageRetries++;
        if (initializeStatisticsPageRetries < 20) {
            console.log('Elements not found, retrying... (attempt ' + (initializeStatisticsPageRetries + 1) + ')');
            setTimeout(initializeStatisticsPage, 300);
        } else {
            console.error('Failed to initialize statistics page after 20 attempts');
        }
        return;
    }

    console.log('Elements found, setting default dates...');

    // Set default dates - today only
    const today = new Date().toISOString().split('T')[0];
    dateFromEl.value = today;
    dateToEl.value = today;

    console.log('Calling generateStatisticsMain()...');

    // Auto-generate statistics for today
    setTimeout(() => {
        if (typeof generateStatisticsMain === 'function') {
            generateStatisticsMain();
        }
    }, 200);
}

// Tạo báo cáo thống kê chính
async function generateStatisticsMain() {
    const dateFrom = document.getElementById('stats-date-from-main').value;
    const dateTo = document.getElementById('stats-date-to-main').value;
    const contentDiv = document.getElementById('statisticsMainContent');

    if (!dateFrom || !dateTo) {
        showStatus('Vui lòng chọn khoảng thời gian', 'error');
        return;
    }

    // Validation: từ ngày phải <= đến ngày
    if (new Date(dateFrom) > new Date(dateTo)) {
        showStatus('Từ ngày phải nhỏ hơn hoặc bằng đến ngày', 'error');
        return;
    }

    // Hủy chart cũ nếu có
    if (attendanceChartInstance) {
        attendanceChartInstance.destroy();
        attendanceChartInstance = null;
    }

    contentDiv.innerHTML = `
        <div class="loading-message" style="text-align: center; padding: 40px;">
            <i class="fas fa-spinner fa-spin"></i> Đang tạo báo cáo thống kê...
        </div>
    `;

    try {
        const response = await fetch(`${API_BASE_URL}/api/attendance/statistics?date_from=${dateFrom}&date_to=${dateTo}`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                displayStatisticsMain(result.data, dateFrom, dateTo);
            } else {
                throw new Error(result.message || 'API returned error');
            }
        } else {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
    } catch (error) {
        console.error('Error generating statistics:', error);
        contentDiv.innerHTML = `
            <div style="text-align: center; padding: 40px; color: #dc3545;">
                <i class="fas fa-exclamation-triangle"></i> Lỗi tạo báo cáo: ${error.message}
            </div>
        `;
    }
}

// Hiển thị báo cáo thống kê chính
function displayStatisticsMain(data, dateFrom, dateTo) {
    const contentDiv = document.getElementById('statisticsMainContent');
    const dateRange = dateFrom === dateTo ?
        `ngày ${formatDate(dateFrom)}` :
        `từ ${formatDate(dateFrom)} đến ${formatDate(dateTo)}`;

    let html = `
        <div style="margin-bottom: 20px;">
            <h4><i class="fas fa-calendar-alt"></i> Báo cáo thống kê điểm danh ${dateRange}</h4>
        </div>

        <div class="table-wrapper">
            <table class="data-table" id="statistics-main-table">
                <thead>
                    <tr>
                        <th>STT</th>
                        <th>Lớp</th>
                        <th>Tổng số SV</th>
                        <th>Đã điểm danh</th>
                        <th>Chưa điểm danh</th>
                        <th>Tỉ lệ điểm danh</th>
                        <th>Chi tiết</th>
                    </tr>
                </thead>
                <tbody>
    `;

    if (data && data.length > 0) {
        data.forEach((item, index) => {
            const notAttended = item.total_students - item.attended_students;
            const attendanceRate = item.total_students > 0 ?
                ((item.attended_students / item.total_students) * 100).toFixed(1) : '0.0';

            html += `
                <tr>
                    <td>${index + 1}</td>
                    <td>${item.class_name}</td>
                    <td>${item.total_students}</td>
                    <td>${item.attended_students}</td>
                    <td>${notAttended}</td>
                    <td>${attendanceRate}%</td>
                    <td>
                        <button class="btn btn-sm btn-info" onclick="showClassDetail('${item.class_name}', '${dateFrom}', '${dateTo}')">
                            <i class="fas fa-eye"></i> Xem chi tiết
                        </button>
                    </td>
                </tr>
            `;
        });
    } else {
        html += `
            <tr>
                <td colspan="7" style="text-align: center; padding: 20px; color: #666;">
                    <i class="fas fa-info-circle"></i> Không có dữ liệu trong khoảng thời gian này
                </td>
            </tr>
        `;
    }

    html += `
                </tbody>
            </table>
        </div>

        <!-- Chart Section -->
        <div style="margin-top: 30px;">
            <div class="card">
                <div class="card-header">
                    <h4><i class="fas fa-chart-bar"></i> Biểu đồ tỷ lệ điểm danh theo lớp</h4>
                </div>
                <div class="card-body">
                    <div style="position: relative; height: 400px;">
                        <canvas id="attendanceChart"></canvas>
                    </div>
                    <div class="chart-legend">
                        <div class="legend-item">
                            <div class="legend-color legend-excellent"></div>
                            <span>Tốt (≥80%)</span>
                        </div>
                        <div class="legend-item">
                            <div class="legend-color legend-good"></div>
                            <span>Khá (60-79%)</span>
                        </div>
                        <div class="legend-item">
                            <div class="legend-color legend-fair"></div>
                            <span>Trung bình (40-59%)</span>
                        </div>
                        <div class="legend-item">
                            <div class="legend-color legend-poor"></div>
                            <span>Kém (<40%)</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    contentDiv.innerHTML = html;

    // Tạo biểu đồ sau khi đã render HTML
    if (data && data.length > 0) {
        createAttendanceChart(data);
    }
}

// Hàm hiển thị chi tiết điểm danh của lớp
async function showClassDetail(className, dateFrom, dateTo) {
    const modal = document.getElementById('classDetailModal');
    const modalTitle = document.getElementById('classDetailTitle');
    const modalContent = document.getElementById('classDetailContent');

    // Kiểm tra xem modal có tồn tại không
    if (!modal || !modalTitle || !modalContent) {
        console.error('Class detail modal elements not found');
        return;
    }

    // Cập nhật tiêu đề modal
    const dateRange = dateFrom === dateTo ?
        `ngày ${formatDate(dateFrom)}` :
        `từ ${formatDate(dateFrom)} đến ${formatDate(dateTo)}`;
    modalTitle.innerHTML = `<i class="fas fa-users"></i> Chi tiết điểm danh lớp ${className} ${dateRange}`;

    // Hiển thị loading
    modalContent.innerHTML = `
        <div class="loading-message" style="text-align: center; padding: 40px;">
            <i class="fas fa-spinner fa-spin"></i> Đang tải chi tiết điểm danh...
        </div>
    `;

    // Hiển thị modal
    modal.style.display = 'flex';

    try {
        const response = await fetch(`${API_BASE_URL}/api/attendance/class-detail?class_name=${encodeURIComponent(className)}&date_from=${dateFrom}&date_to=${dateTo}`, {
            credentials: 'include'
        });

        if (response.ok) {
            const result = await response.json();
            if (result.success) {
                displayClassDetailData(result.data, className, dateFrom, dateTo);
            } else {
                throw new Error(result.message || 'API returned error');
            }
        } else {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
    } catch (error) {
        console.error('Error loading class detail:', error);
        modalContent.innerHTML = `
            <div style="text-align: center; padding: 40px; color: #dc3545;">
                <i class="fas fa-exclamation-triangle"></i> Lỗi tải chi tiết: ${error.message}
            </div>
        `;
    }
}

// Hàm hiển thị dữ liệu chi tiết trong modal
function displayClassDetailData(data, className, dateFrom, dateTo) {
    const modalContent = document.getElementById('classDetailContent');

    // Kiểm tra xem element có tồn tại không
    if (!modalContent) {
        console.error('Class detail content element not found');
        return;
    }

    const dateRange = dateFrom === dateTo ?
        `ngày ${formatDate(dateFrom)}` :
        `từ ${formatDate(dateFrom)} đến ${formatDate(dateTo)}`;

    let html = `
        <div style="margin-bottom: 20px;">
            <h4><i class="fas fa-users"></i> Danh sách điểm danh lớp ${className} ${dateRange}</h4>
        </div>

        <div class="table-wrapper">
            <table class="data-table" id="class-detail-table">
                <thead>
                    <tr>
                        <th>STT</th>
                        <th>Mã SV</th>
                        <th>Họ tên</th>
                        <th>Trạng thái</th>
                        <th>Thời gian điểm danh</th>
                    </tr>
                </thead>
                <tbody>
    `;

    if (data && data.length > 0) {
        data.forEach((student, index) => {
            const statusText = student.attended ? 'Đã điểm danh' : 'Chưa điểm danh';
            const statusClass = student.attended ? 'badge-success' : 'badge-danger';
            const attendanceTime = student.attendance_time ?
                new Date(student.attendance_time * 1000).toLocaleString('vi-VN') :
                '-';

            html += `
                <tr>
                    <td>${index + 1}</td>
                    <td>${student.student_code}</td>
                    <td>${student.full_name}</td>
                    <td>
                        <span class="badge ${statusClass}">${statusText}</span>
                    </td>
                    <td>${attendanceTime}</td>
                </tr>
            `;
        });
    } else {
        html += `
            <tr>
                <td colspan="5" style="text-align: center; padding: 20px; color: #666;">
                    <i class="fas fa-info-circle"></i> Không có dữ liệu sinh viên
                </td>
            </tr>
        `;
    }

    html += `
                </tbody>
            </table>
        </div>
    `;

    modalContent.innerHTML = html;
}

// Hàm đóng modal chi tiết
function closeClassDetailModal() {
    document.getElementById('classDetailModal').style.display = 'none';
}

// Biến global để lưu instance của chart
let attendanceChartInstance = null;

// Hàm tạo biểu đồ tỷ lệ điểm danh
function createAttendanceChart(data) {
    const ctx = document.getElementById('attendanceChart');
    if (!ctx) return;

    // Hủy chart cũ nếu có
    if (attendanceChartInstance) {
        attendanceChartInstance.destroy();
    }

    // Chuẩn bị dữ liệu cho chart
    const labels = data.map(item => item.class_name);
    const attendanceRates = data.map(item => {
        return item.total_students > 0 ?
            ((item.attended_students / item.total_students) * 100).toFixed(1) : 0;
    });

    // Tạo màu sắc gradient cho các cột
    const backgroundColors = attendanceRates.map(rate => {
        if (rate >= 80) return '#28a745'; // Xanh lá - tốt
        if (rate >= 60) return '#ffc107'; // Vàng - trung bình
        if (rate >= 40) return '#fd7e14'; // Cam - kém
        return '#dc3545'; // Đỏ - rất kém
    });

    const borderColors = backgroundColors.map(color => color);

    // Cấu hình chart
    const config = {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Tỷ lệ điểm danh (%)',
                data: attendanceRates,
                backgroundColor: backgroundColors,
                borderColor: borderColors,
                borderWidth: 2,
                borderRadius: 8,
                borderSkipped: false,
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                title: {
                    display: true,
                    text: 'Tỷ lệ điểm danh theo lớp học',
                    font: {
                        size: 16,
                        weight: 'bold'
                    },
                    padding: 20
                },
                legend: {
                    display: false
                },
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            const dataIndex = context.dataIndex;
                            const classData = data[dataIndex];
                            return [
                                `Tỷ lệ điểm danh: ${context.parsed.y}%`,
                                `Đã điểm danh: ${classData.attended_students}/${classData.total_students} sinh viên`
                            ];
                        }
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    max: 100,
                    ticks: {
                        callback: function(value) {
                            return value + '%';
                        }
                    },
                    title: {
                        display: true,
                        text: 'Tỷ lệ điểm danh (%)',
                        font: {
                            size: 14,
                            weight: 'bold'
                        }
                    }
                },
                x: {
                    title: {
                        display: true,
                        text: 'Lớp học',
                        font: {
                            size: 14,
                            weight: 'bold'
                        }
                    },
                    ticks: {
                        maxRotation: 45,
                        minRotation: 0
                    }
                }
            },
            animation: {
                duration: 1000,
                easing: 'easeInOutQuart'
            }
        }
    };

    // Tạo chart mới
    attendanceChartInstance = new Chart(ctx, config);
}

// Làm mới thống kê
function refreshStatistics() {
    generateStatisticsMain();
    showStatus('Đã làm mới báo cáo thống kê', 'success');
}
