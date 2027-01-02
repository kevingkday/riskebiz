/**
 * Riskebiz.com - Interactive Features
 * Provides mobile menu drawer functionality, header scroll styling,
 * and scroll-reveal transitions.
 */

document.addEventListener('DOMContentLoaded', () => {
    initMobileMenu();
    initHeaderScroll();
    initScrollReveal();
    initMarketNotes();
    initCoverageInquiryForm();
    initGeneralContactForm();
});

/**
 * Mobile Navigation Drawer Toggle and Accessibility Controls
 */
function initMobileMenu() {
    const toggleBtn = document.querySelector('.mobile-menu-toggle');
    const drawer = document.querySelector('.mobile-nav-drawer');
    const menuIcon = toggleBtn ? toggleBtn.querySelector('.material-symbols-outlined') : null;
    
    if (!toggleBtn || !drawer) return;

    function openMenu() {
        drawer.classList.add('open');
        toggleBtn.setAttribute('aria-expanded', 'true');
        if (menuIcon) menuIcon.textContent = 'close';
        document.body.style.overflow = 'hidden'; // Prevent scrolling
        
        // Trap focus inside mobile nav drawer for accessibility
        const focusableElements = drawer.querySelectorAll('a, button');
        if (focusableElements.length > 0) {
            focusableElements[0].focus();
        }
    }

    function closeMenu() {
        drawer.classList.remove('open');
        toggleBtn.setAttribute('aria-expanded', 'false');
        if (menuIcon) menuIcon.textContent = 'menu';
        document.body.style.overflow = ''; // Re-enable scrolling
    }

    toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = drawer.classList.contains('open');
        if (isOpen) {
            closeMenu();
        } else {
            openMenu();
        }
    });

    // Close menu when clicking outside the drawer
    document.addEventListener('click', (e) => {
        if (drawer.classList.contains('open') && !drawer.contains(e.target) && !toggleBtn.contains(e.target)) {
            closeMenu();
        }
    });

    // Close menu on Escape key press
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && drawer.classList.contains('open')) {
            closeMenu();
            toggleBtn.focus();
        }
    });
}

/**
 * Add subtle drop shadow to site header when page is scrolled
 */
function initHeaderScroll() {
    const header = document.querySelector('.site-header');
    if (!header) return;

    const handleScroll = () => {
        if (window.scrollY > 50) {
            header.classList.add('shadow-sm');
        } else {
            header.classList.remove('shadow-sm');
        }
    };

    window.addEventListener('scroll', handleScroll);
    handleScroll(); // Initial check in case of page refresh
}

/**
 * Scroll Reveal Animations using IntersectionObserver
 */
function initScrollReveal() {
    const revealElements = document.querySelectorAll('.reveal');
    if (revealElements.length === 0) return;

    const observerOptions = {
        root: null,
        rootMargin: '0px',
        threshold: 0.15
    };

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('revealed');
                // Unobserve once revealed to keep layout performant
                observer.unobserve(entry.target);
            }
        });
    }, observerOptions);

    revealElements.forEach(el => {
        observer.observe(el);
    });
}

/**
 * Current week's market notes under Executive Intelligence.
 * Renders every article in news.json, newest date first.
 * Does nothing on pages that do not include the teaser.
 */
function initMarketNotes() {
    const list = document.getElementById('market-notes-list');
    if (!list) return;

    fetch('news.json')
        .then((response) => {
            if (!response.ok) throw new Error('news');
            return response.json();
        })
        .then((data) => {
            const articles = (data.articles || [])
                .slice()
                .sort((a, b) => String(b.date).localeCompare(String(a.date)));
            if (!articles.length) {
                list.innerHTML = '<li>No market notes in the current file.</li>';
                return;
            }
            list.innerHTML = articles.map((article) => {
                const external = !String(article.url).startsWith('https://riskebiz.com');
                const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
                return (
                    '<li><a href="' + escapeNote(article.url) + '"' + attrs + '>' +
                    '<span class="font-label-caps">' + escapeNote(article.source) + ' · ' + escapeNote(formatNoteDate(article.date)) + '</span>' +
                    '<strong>' + escapeNote(article.title) + '</strong>' +
                    '<span class="market-note-summary">' + escapeNote(article.summary) + '</span>' +
                    '</a></li>'
                );
            }).join('');
        })
        .catch(() => {
            list.innerHTML = '<li>Market notes could not be loaded.</li>';
        });
}

function formatNoteDate(iso) {
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const [year, month, day] = String(iso || '').split('-').map(Number);
    if (!year || !month || !day) return iso || '';
    return day + ' ' + months[month - 1] + ' ' + year;
}

function escapeNote(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[ch]));
}

/**
 * Coverage Inquiry Form (inquire.html)
 * Pre-selects coverage checkboxes from ?coverage= query param and submits via POST /api/coverage-inquiry.
 */
function initCoverageInquiryForm() {
    const form = document.getElementById('coverage-inquiry-form');
    if (!form) return;

    const statusBox = document.getElementById('inquiry-status');
    const submitBtn = form.querySelector('button[type="submit"]');

    // Pre-select coverage checkbox if ?coverage= is provided
    const params = new URLSearchParams(window.location.search);
    const requestedCoverage = params.get('coverage');
    if (requestedCoverage) {
        requestedCoverage.split(',').forEach((val) => {
            const checkbox = form.querySelector(`input[name="coverages"][value="${CSS.escape(val.trim())}"]`);
            if (checkbox) checkbox.checked = true;
        });
    }

    function showStatus(type, text) {
        if (!statusBox) return;
        statusBox.hidden = false;
        statusBox.className = 'form-status ' + (type === 'success' ? 'form-status-success' : 'form-status-error');
        statusBox.textContent = text;
        statusBox.focus();
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();

        const checkedCoverages = Array.from(form.querySelectorAll('input[name="coverages"]:checked')).map(
            (input) => input.value
        );

        if (checkedCoverages.length === 0) {
            showStatus('error', 'Please select at least one coverage of interest.');
            return;
        }

        if (!form.checkValidity()) {
            form.reportValidity();
            return;
        }

        const originalBtnText = submitBtn ? submitBtn.textContent : '';
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Sending inquiry...';
        }
        if (statusBox) {
            statusBox.hidden = true;
        }

        const payload = {
            name: form.elements.name.value.trim(),
            company: form.elements.company.value.trim(),
            email: form.elements.email.value.trim(),
            phone: form.elements.phone.value.trim(),
            provinceCountry: form.elements.provinceCountry.value.trim(),
            coverages: checkedCoverages,
            countriesBuyers: form.elements.countriesBuyers.value.trim(),
            exposureValue: form.elements.exposureValue.value.trim(),
            message: form.elements.message.value.trim(),
            website: form.elements.website ? form.elements.website.value : '',
        };

        try {
            const response = await fetch('/api/coverage-inquiry', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify(payload),
            });

            const data = await response.json().catch(() => ({}));

            if (!response.ok || !data.ok) {
                showStatus(
                    'error',
                    data.error || 'We could not send your inquiry right now. Please try again or contact Ocean Falls Insurance directly.'
                );
                return;
            }

            form.reset();
            showStatus(
                'success',
                'Thank you. Your coverage inquiry has been sent to Kevin Day at Ocean Falls Insurance Services Limited.'
            );
        } catch {
            showStatus(
                'error',
                'A network error occurred while sending your inquiry. Please try again shortly.'
            );
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = originalBtnText;
            }
        }
    });
}

/**
 * General Contact / Ask a Question Form (contact.html and index.html#contact)
 * Submits via POST /api/contact to Cloudflare Email Service.
 */
function initGeneralContactForm() {
    const form = document.getElementById('general-contact-form');
    if (!form) return;

    const statusBox = document.getElementById('contact-status');
    const submitBtn = form.querySelector('button[type="submit"]');
    const params = new URLSearchParams(window.location.search);
    const topic = params.get('risk') || '';

    function showStatus(type, text) {
        if (!statusBox) return;
        statusBox.hidden = false;
        statusBox.className = 'form-status ' + (type === 'success' ? 'form-status-success' : 'form-status-error');
        statusBox.textContent = text;
        statusBox.focus();
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();

        if (!form.checkValidity()) {
            form.reportValidity();
            return;
        }

        const originalBtnText = submitBtn ? submitBtn.textContent : '';
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Sending...';
        }
        if (statusBox) {
            statusBox.hidden = true;
        }

        const payload = {
            name: form.elements.name.value.trim(),
            company: form.elements.company.value.trim(),
            email: form.elements.email.value.trim(),
            message: form.elements.message.value.trim(),
            topic,
            pageUrl: window.location.href,
            website: form.elements.website ? form.elements.website.value : '',
        };

        try {
            const response = await fetch('/api/contact', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify(payload),
            });

            const data = await response.json().catch(() => ({}));

            if (!response.ok || !data.ok) {
                showStatus(
                    'error',
                    data.error || 'We could not send your message right now. Please try again shortly.'
                );
                return;
            }

            form.reset();
            showStatus(
                'success',
                'Thank you. Your message has been sent to Kevin Day at Ocean Falls Insurance Services Limited.'
            );
        } catch {
            showStatus(
                'error',
                'A network error occurred while sending your message. Please try again shortly.'
            );
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = originalBtnText;
            }
        }
    });
}

