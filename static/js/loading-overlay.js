/**
 * Loading Overlay Helper
 * Provides functions to manage loading overlay for menu loading
 */

// Hide loading overlay
function hideLoadingOverlay() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
        overlay.classList.add('hidden');
    }
}

// Show loading overlay
function showLoadingOverlay() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
        overlay.classList.remove('hidden');
    }
}

// Load menu from menu.html with loading overlay
function loadMenuWithOverlay(menuContainerId = 'menu-container') {
    return fetch('/static/menu.html')
        .then(response => response.text())
        .then(html => {
            const container = document.getElementById(menuContainerId);
            if (container) {
                container.innerHTML = html;
                // Execute scripts in loaded HTML
                const scripts = container.querySelectorAll('script');
                scripts.forEach(script => {
                    const newScript = document.createElement('script');
                    newScript.textContent = script.textContent;
                    document.body.appendChild(newScript);
                });
            }
            // Hide loading overlay after menu is loaded
            hideLoadingOverlay();
        })
        .catch(error => {
            console.error('Error loading menu:', error);
            // Hide overlay even if there's an error
            hideLoadingOverlay();
        });
}

// Auto-initialize on DOM ready
document.addEventListener('DOMContentLoaded', function() {
    // Check if menu container exists
    if (document.getElementById('menu-container')) {
        loadMenuWithOverlay();
    }
});

