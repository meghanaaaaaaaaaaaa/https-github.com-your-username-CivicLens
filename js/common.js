/*====================================================
                CIVICLENS
                COMMON JS & FLASK API CLIENT
====================================================*/

(function (global) {
    "use strict";

    const KEYS = {
        SETTINGS: "civiclens_settings",
        SESSION: "civiclens_session",
        SELECTED_COMPLAINT: "civiclens_selected_complaint"
    };

    const API_BASE =
        window.location.protocol === "file:" ||
        (window.location.port && window.location.port !== "5000")
            ? "http://127.0.0.1:5000"
            : "";

    const CATEGORIES = [
        "Road Damage",
        "Garbage",
        "Water Supply",
        "Drainage",
        "Street Light",
        "Electricity",
        "Traffic",
        "Sewage"
    ];

    const DEPARTMENTS = [
        "Roads & Infrastructure",
        "Sanitation",
        "Water Supply",
        "Drainage",
        "Electricity",
        "Traffic Management"
    ];

    const HYDERABAD_AREAS = {
        "Kukatpally": { lat: 17.4849, lng: 78.4138 },
        "Miyapur": { lat: 17.4968, lng: 78.3614 },
        "Ameerpet": { lat: 17.4375, lng: 78.4483 },
        "Gachibowli": { lat: 17.4401, lng: 78.3489 },
        "Secunderabad": { lat: 17.4399, lng: 78.4983 },
        "Madhapur": { lat: 17.4486, lng: 78.3908 },
        "Banjara Hills": { lat: 17.4156, lng: 78.4347 },
        "Dilsukhnagar": { lat: 17.3688, lng: 78.5247 },
        "LB Nagar": { lat: 17.3457, lng: 78.5522 },
        "Kondapur": { lat: 17.4600, lng: 78.3568 },
        "Begumpet": { lat: 17.4440, lng: 78.4622 },
        "Charminar": { lat: 17.3616, lng: 78.4747 }
    };

    const CATEGORY_META = {
        "Road Damage": { icon: "fa-road", color: "road", dept: "Roads & Infrastructure" },
        "Garbage": { icon: "fa-trash", color: "garbage", dept: "Sanitation" },
        "Water Supply": { icon: "fa-droplet", color: "water", dept: "Water Supply" },
        "Drainage": { icon: "fa-water", color: "water", dept: "Drainage" },
        "Street Light": { icon: "fa-lightbulb", color: "streetlight", dept: "Electricity" },
        "Electricity": { icon: "fa-bolt", color: "electricity", dept: "Electricity" },
        "Traffic": { icon: "fa-traffic-light", color: "traffic", dept: "Traffic Management" },
        "Sewage": { icon: "fa-pipe", color: "garbage", dept: "Drainage" }
    };

    function getTodayISO() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    function escapeHtml(str) {
        if (str === null || str === undefined) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function getCategoryMeta(category) {
        return CATEGORY_META[category] || { icon: "fa-file-circle-exclamation", color: "road", dept: "Roads & Infrastructure" };
    }

    function normalizeComplaint(c) {
        const meta = getCategoryMeta(c.category);
        return {
            ...c,
            icon: c.icon || meta.icon,
            color: c.color || meta.color,
            department: c.department || meta.dept,
            priority: c.priority || "Medium",
            status: c.status || "Pending",
            citizenName: c.citizenName || "Citizen User",
            landmark: c.landmark || "Main Road",
            coordSource: c.coordSource || "approx",
            officerRemarks: c.officerRemarks || "",
            isDuplicate: Boolean(c.isDuplicate),
            duplicateOf: c.duplicateOf || "",
            images: Array.isArray(c.images) ? c.images : [],
            statusHistory: Array.isArray(c.statusHistory) ? c.statusHistory : []
        };
    }

    /*====================================================
                SESSION & AUTHENTICATED API CLIENT
    ====================================================*/
    function getSession() {
        try {
            const raw = localStorage.getItem(KEYS.SESSION);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    function setSession(session) {
        localStorage.setItem(KEYS.SESSION, JSON.stringify(session));
    }

    function clearSession() {
        localStorage.removeItem(KEYS.SESSION);
    }

    function detectPageRole() {
        const page = (window.location.pathname.split("/").pop() || "").toLowerCase();
        if (["user-dashboard.html", "submit-complaint.html", "my-complaints.html", "citizen-profile.html"].includes(page)) {
            return "citizen";
        }
        if (["dashboard.html", "complaints.html", "heatmap.html", "analytics.html", "profile.html", "settings.html"].includes(page)) {
            return "officer";
        }
        return null;
    }

    function requireAuth(expectedRole = null) {
        const session = getSession();
        if (!session || !session.token || !session.user) {
            window.location.href = "index.html";
            return null;
        }
        if (expectedRole && session.role !== expectedRole) {
            showToast(`Access restricted to ${expectedRole} portal.`, "warning");
            window.location.href = session.role === "citizen" ? "user-dashboard.html" : "dashboard.html";
            return null;
        }
        return session;
    }

    async function apiFetch(path, options = {}) {
        const session = getSession();
        const headers = new Headers(options.headers || {});
        if (session && session.token && !headers.has("Authorization")) {
            headers.set("Authorization", `Bearer ${session.token}`);
        }

        let body = options.body;
        if (body && !(body instanceof FormData) && typeof body !== "string") {
            headers.set("Content-Type", "application/json");
            body = JSON.stringify(body);
        }

        const res = await fetch(`${API_BASE}${path}`, {
            ...options,
            headers,
            body
        });

        let data = null;
        const contentType = res.headers.get("content-type") || "";
        if (contentType.includes("application/json")) {
            data = await res.json();
        }

        if (res.status === 401 && !options.skipAuthRedirect) {
            clearSession();
            showToast((data && data.error) || "Session expired. Please sign in again.", "error");
            setTimeout(() => {
                window.location.href = "index.html";
            }, 600);
            throw new Error((data && data.error) || "Unauthorized");
        }

        if (!res.ok) {
            throw new Error((data && data.error) || `Request failed (${res.status})`);
        }

        return data;
    }

    function getComplaintImageUrl(complaint) {
        if (!complaint || !Array.isArray(complaint.images) || complaint.images.length === 0) {
            return null;
        }
        const img = complaint.images[0];
        if (!img || !img.url) return null;
        const session = getSession();
        const token = session && session.token ? encodeURIComponent(session.token) : "";
        return token ? `${API_BASE}${img.url}?token=${token}` : `${API_BASE}${img.url}`;
    }

    /*====================================================
                    API WRAPPERS
    ====================================================*/
    async function loginUser(role, email, password) {
        try {
            const data = await apiFetch("/api/auth/login", {
                method: "POST",
                body: { role, email, password },
                skipAuthRedirect: true
            });
            const session = { token: data.token, role: data.user.role, user: data.user };
            setSession(session);
            return { ok: true, session };
        } catch (err) {
            return { ok: false, message: err.message };
        }
    }

    async function registerUser(role, payload) {
        try {
            const data = await apiFetch("/api/auth/register", {
                method: "POST",
                body: { role, ...payload },
                skipAuthRedirect: true
            });
            const session = { token: data.token, role: data.user.role, user: data.user };
            setSession(session);
            return { ok: true, session };
        } catch (err) {
            return { ok: false, message: err.message };
        }
    }

    function logoutUser() {
        clearSession();
        window.location.href = "index.html";
    }

    async function getComplaints(filters = {}) {
        const params = new URLSearchParams();
        if (filters.keyword) params.set("search", filters.keyword);
        if (filters.category && !["all", "All", "All Categories"].includes(filters.category)) params.set("category", filters.category);
        if (filters.location && !["all", "All", "All Locations", "Entire City"].includes(filters.location)) params.set("area", filters.location);
        if (filters.priority && !["all", "All", "All Priority"].includes(filters.priority)) params.set("priority", filters.priority);
        if (filters.status && !["all", "All", "All Statuses"].includes(filters.status)) params.set("status", filters.status);
        if (filters.date) params.set("date", filters.date);

        const qs = params.toString();
        const data = await apiFetch(`/api/complaints${qs ? `?${qs}` : ""}`);
        return (data.complaints || []).map(normalizeComplaint);
    }

    async function getComplaintById(id) {
        const data = await apiFetch(`/api/complaints/${encodeURIComponent(id)}`);
        return normalizeComplaint(data.complaint);
    }

    async function addComplaint(payload) {
        const formData = new FormData();
        formData.append("category", payload.category);
        formData.append("title", payload.title);
        formData.append("description", payload.description);
        formData.append("area", payload.area);
        formData.append("landmark", payload.landmark);
        formData.append("date", payload.date || getTodayISO());
        if (payload.latitude != null && payload.longitude != null) {
            formData.append("latitude", String(payload.latitude));
            formData.append("longitude", String(payload.longitude));
            if (payload.coordSource) {
                formData.append("coordSource", payload.coordSource);
            }
        }
        if (payload.imageFile) {
            formData.append("image", payload.imageFile);
        }

        const data = await apiFetch("/api/complaints", {
            method: "POST",
            body: formData
        });
        return normalizeComplaint(data.complaint);
    }

    async function checkDuplicates(payload) {
        const body = {
            category: payload.category,
            title: payload.title,
            description: payload.description,
            area: payload.area,
            landmark: payload.landmark
        };
        if (payload.latitude != null && payload.longitude != null) {
            body.latitude = payload.latitude;
            body.longitude = payload.longitude;
        }
        const data = await apiFetch("/api/complaints/check-duplicates", {
            method: "POST",
            body
        });
        return data.duplicates || [];
    }

    async function updateComplaint(id, patch) {
        const data = await apiFetch(`/api/complaints/${encodeURIComponent(id)}`, {
            method: "PATCH",
            body: patch
        });
        return normalizeComplaint(data.complaint);
    }

    async function markDuplicate(id, isDup = true) {
        return updateComplaint(id, {
            isDuplicate: isDup,
            status: isDup ? "Rejected" : "Pending",
            officerRemarks: isDup ? "Marked as duplicate complaint by officer." : "Duplicate flag removed."
        });
    }

    async function getProfile(role) {
        const data = await apiFetch(`/api/profile/${encodeURIComponent(role)}`);
        const session = getSession();
        if (session && session.role === role) {
            setSession({ ...session, user: data.profile });
        }
        return data.profile;
    }

    async function saveProfile(role, updates) {
        const data = await apiFetch(`/api/profile/${encodeURIComponent(role)}`, {
            method: "PUT",
            body: updates
        });
        const session = getSession();
        if (session && session.role === role) {
            setSession({ ...session, user: data.profile });
        }
        return data.profile;
    }

    async function changePassword(role, currentPassword, newPassword) {
        try {
            const data = await apiFetch(`/api/profile/${encodeURIComponent(role)}/password`, {
                method: "POST",
                body: { currentPassword, newPassword }
            });
            return { ok: true, message: data.message };
        } catch (err) {
            return { ok: false, message: err.message };
        }
    }

    async function getNotifications() {
        const data = await apiFetch("/api/notifications");
        return data.notifications || [];
    }

    async function markAllNotificationsRead() {
        await apiFetch("/api/notifications/read", { method: "POST", body: {} });
    }

    function filterComplaints(filters = {}, sourceList = []) {
        const keyword = (filters.keyword || "").toLowerCase().trim();
        const category = filters.category || "all";
        const location = filters.location || "all";
        const priority = filters.priority || "all";
        const status = filters.status || "all";
        const date = filters.date || "";

        return sourceList.filter(item => {
            const matchKeyword = !keyword ||
                item.id.toLowerCase().includes(keyword) ||
                item.title.toLowerCase().includes(keyword) ||
                item.description.toLowerCase().includes(keyword) ||
                item.area.toLowerCase().includes(keyword) ||
                (item.citizenName && item.citizenName.toLowerCase().includes(keyword)) ||
                (item.landmark && item.landmark.toLowerCase().includes(keyword));

            const matchCategory = ["all", "All", "All Categories"].includes(category) || item.category === category;
            const matchLocation = ["all", "All", "All Locations", "Entire City"].includes(location) || item.area === location;
            const matchPriority = ["all", "All", "All Priority"].includes(priority) || item.priority === priority;
            const matchStatus = ["all", "All", "All Statuses"].includes(status) || item.status === status;
            const matchDate = !date || item.date === date;

            return matchKeyword && matchCategory && matchLocation && matchPriority && matchStatus && matchDate;
        });
    }

    function calculateStats(items = []) {
        const today = getTodayISO();
        const total = items.length;
        const pending = items.filter(c => c.status === "Pending").length;
        const inProgress = items.filter(c => c.status === "In Progress").length;
        const resolved = items.filter(c => c.status === "Resolved").length;
        const rejected = items.filter(c => c.status === "Rejected").length;
        const highPriority = items.filter(c => c.priority === "High").length;
        const duplicates = items.filter(c => c.isDuplicate).length;
        const activeDepts = new Set(items.filter(c => c.status !== "Resolved" && c.status !== "Rejected").map(c => c.department)).size;
        const todayNew = items.filter(c => c.date === today).length;
        const todayAssigned = items.filter(c => c.date === today && c.status === "In Progress").length;
        const todayResolved = items.filter(c => c.date === today && c.status === "Resolved").length;
        const todayEscalated = items.filter(c => c.date === today && c.priority === "High").length;
        const responseRate = total ? Math.round(((inProgress + resolved) / total) * 100) + "%" : "0%";

        return {
            total,
            pending,
            inProgress,
            resolved,
            rejected,
            highPriority,
            duplicates,
            activeDepartments: activeDepts,
            todayNew,
            todayAssigned,
            todayResolved,
            todayEscalated,
            responseRate
        };
    }

    /*====================================================
                UI SETTINGS (NO PASSWORDS STORED)
    ====================================================*/
    function getDefaultSettings() {
        return {
            twoFactorAuth: true,
            rememberLogin: true,
            complaintAlerts: true,
            emailNotifications: true,
            soundNotifications: false,
            language: "English",
            darkMode: false
        };
    }

    function getSettings() {
        try {
            const raw = localStorage.getItem(KEYS.SETTINGS);
            return raw ? { ...getDefaultSettings(), ...JSON.parse(raw) } : getDefaultSettings();
        } catch (e) {
            return getDefaultSettings();
        }
    }

    function saveSettings(newSettings) {
        const merged = { ...getSettings(), ...newSettings };
        localStorage.setItem(KEYS.SETTINGS, JSON.stringify(merged));
        applyTheme(merged.darkMode);
        return merged;
    }

    function resetSettings() {
        const defaults = getDefaultSettings();
        localStorage.setItem(KEYS.SETTINGS, JSON.stringify(defaults));
        applyTheme(defaults.darkMode);
        return defaults;
    }

    function applyTheme(darkModeFlag) {
        const enabled = darkModeFlag !== undefined ? Boolean(darkModeFlag) : Boolean(getSettings().darkMode);
        if (document.body) {
            document.body.classList.toggle("dark-mode", enabled);
        }
    }

    /*====================================================
                UI HELPERS (TOAST, MODAL, SIDEBAR)
    ====================================================*/
    function showToast(message, type = "success") {
        let toast = document.getElementById("toast");
        if (!toast) {
            toast = document.createElement("div");
            toast.id = "toast";
            toast.className = "toast";
            document.body.appendChild(toast);
        }
        const iconMap = {
            success: "fa-circle-check",
            error: "fa-circle-xmark",
            warning: "fa-triangle-exclamation",
            info: "fa-circle-info"
        };
        const iconClass = iconMap[type] || iconMap.info;
        toast.innerHTML = `<i class="fa-solid ${iconClass}"></i><span>${escapeHtml(message)}</span>`;
        toast.className = `toast show ${type}`;
        clearTimeout(toast._hideTimer);
        toast._hideTimer = setTimeout(() => {
            toast.className = "toast";
        }, 3400);
    }

    function showConfirm(title, message, onConfirm, confirmLabel = "Confirm") {
        let overlay = document.getElementById("clConfirmModal");
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.id = "clConfirmModal";
            overlay.className = "cl-modal-overlay";
            overlay.innerHTML = `
                <div class="cl-modal cl-confirm-box" role="dialog" aria-modal="true">
                    <div class="cl-modal-header">
                        <h3 id="clConfirmTitle"></h3>
                        <button type="button" class="cl-modal-close" id="clConfirmClose"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                    <div class="cl-modal-body">
                        <p id="clConfirmMessage"></p>
                    </div>
                    <div class="cl-modal-footer">
                        <button type="button" class="cl-btn cl-btn-secondary" id="clConfirmCancel">Cancel</button>
                        <button type="button" class="cl-btn cl-btn-danger" id="clConfirmOk"></button>
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);
        }
        document.getElementById("clConfirmTitle").textContent = title;
        document.getElementById("clConfirmMessage").textContent = message;
        const okBtn = document.getElementById("clConfirmOk");
        okBtn.textContent = confirmLabel;

        const close = () => overlay.classList.remove("show");
        document.getElementById("clConfirmClose").onclick = close;
        document.getElementById("clConfirmCancel").onclick = close;
        overlay.onclick = (e) => { if (e.target === overlay) close(); };
        okBtn.onclick = () => {
            close();
            if (typeof onConfirm === "function") onConfirm();
        };
        overlay.classList.add("show");
    }

    function initMobileSidebar() {
        const sidebar = document.querySelector(".sidebar");
        const topHeader = document.querySelector(".top-header");
        if (!sidebar || !topHeader) return;
        const headerLeft = topHeader.querySelector(".header-left");
        if (!headerLeft) return;

        if (!topHeader.querySelector(".mobile-menu-btn")) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "mobile-menu-btn";
            btn.id = "menuToggle";
            btn.setAttribute("aria-label", "Toggle Navigation Menu");
            btn.innerHTML = `<i class="fa-solid fa-bars"></i>`;
            headerLeft.prepend(btn);

            let backdrop = document.querySelector(".sidebar-backdrop");
            if (!backdrop) {
                backdrop = document.createElement("div");
                backdrop.className = "sidebar-backdrop";
                document.body.appendChild(backdrop);
            }

            const closeMenu = () => {
                sidebar.classList.remove("show");
                backdrop.classList.remove("show");
            };

            if (!sidebar.querySelector(".sidebar-close-btn")) {
                const closeSidebarBtn = document.createElement("button");
                closeSidebarBtn.type = "button";
                closeSidebarBtn.className = "sidebar-close-btn";
                closeSidebarBtn.id = "closeSidebarBtn";
                closeSidebarBtn.setAttribute("aria-label", "Close Navigation Menu");
                closeSidebarBtn.innerHTML = `<i class="fa-solid fa-xmark"></i>`;
                sidebar.prepend(closeSidebarBtn);
                closeSidebarBtn.addEventListener("click", closeMenu);
            }

            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                sidebar.classList.toggle("show");
                backdrop.classList.toggle("show");
            });

            backdrop.addEventListener("click", closeMenu);
            sidebar.querySelectorAll("a").forEach(a => a.addEventListener("click", closeMenu));
        }
    }

    function highlightCurrentPage() {
        const page = window.location.pathname.split("/").pop() || "index.html";
        document.querySelectorAll(".sidebar .menu li").forEach(li => {
            const link = li.querySelector("a");
            if (!link) return;
            const href = link.getAttribute("href");
            if (href === page) {
                li.classList.add("active");
                link.classList.add("active");
            } else {
                li.classList.remove("active");
                link.classList.remove("active");
            }
        });
    }

    function bindLogoutLinks() {
        document.querySelectorAll(".logout-item a").forEach(link => {
            link.addEventListener("click", (e) => {
                e.preventDefault();
                showConfirm("Confirm Logout", "Are you sure you want to logout of CivicLens?", () => logoutUser(), "Logout");
            });
        });
    }

    async function refreshHeaderNotifications() {
        const listEl = document.getElementById("headerNotificationList");
        const badgeEl = document.getElementById("notifBadge");
        if (!getSession()) return;

        try {
            const notifications = await getNotifications();
            const unread = notifications.filter(n => !n.read).length;

            if (badgeEl) {
                badgeEl.textContent = unread;
                badgeEl.style.display = unread > 0 ? "flex" : "none";
            }
            if (!listEl) return;

            if (notifications.length === 0) {
                listEl.innerHTML = `<div class="empty-message">No notifications available.</div>`;
                return;
            }
            listEl.innerHTML = notifications.map(n => `
                <div class="notification-item ${n.read ? "" : "unread"}">
                    <i class="fa-solid ${n.read ? "fa-bell" : "fa-circle-dot"}"></i>
                    <div>
                        <h4>${escapeHtml(n.title)}</h4>
                        <p>${escapeHtml(n.message)}</p>
                        <small>${escapeHtml(n.time)}</small>
                    </div>
                </div>
            `).join("");
        } catch (e) {
            // handled by apiFetch if 401
        }
    }

    function initHeaderAndNotifications() {
        const role = detectPageRole();
        if (!role) return;
        const session = getSession();
        if (!session || !session.user) return;

        const topHeader = document.querySelector(".top-header");
        if (!topHeader) return;

        const user = session.user;
        let headerRight = topHeader.querySelector(".header-right");
        if (!headerRight) {
            headerRight = document.createElement("div");
            headerRight.className = "header-right";
            const initials = (user.name || "U").split(" ").map(p => p[0]).join("").slice(0, 2).toUpperCase();
            const profileLink = role === "citizen" ? "citizen-profile.html" : "profile.html";
            const subRole = role === "citizen" ? (user.area || "Citizen") : (user.designation || "Officer");

            headerRight.innerHTML = `
                <button type="button" class="notification-btn" id="notificationBtn" aria-label="Notifications">
                    <i class="fa-solid fa-bell"></i>
                    <span class="badge" id="notifBadge" style="display:none;">0</span>
                </button>
                <div class="profile-dropdown">
                    <button type="button" id="profileBtn">
                        <span class="avatar-circle">${escapeHtml(initials)}</span>
                        <div class="profile-meta">
                            <h4>${escapeHtml(user.name)}</h4>
                            <small>${escapeHtml(subRole)}</small>
                        </div>
                        <i class="fa-solid fa-chevron-down"></i>
                    </button>
                    <div class="dropdown-menu" id="headerDropdownMenu">
                        <a href="${profileLink}"><i class="fa-solid fa-user"></i><span>My Profile</span></a>
                        ${role === "officer" ? '<a href="settings.html"><i class="fa-solid fa-gear"></i><span>Settings</span></a>' : '<a href="my-complaints.html"><i class="fa-solid fa-file-lines"></i><span>My Complaints</span></a>'}
                        <a href="index.html" class="header-logout-link"><i class="fa-solid fa-arrow-right-from-bracket"></i><span>Logout</span></a>
                    </div>
                </div>
            `;
            topHeader.appendChild(headerRight);
        }

        let panel = document.getElementById("notificationPanel");
        if (!panel) {
            panel = document.createElement("aside");
            panel.id = "notificationPanel";
            panel.className = "notification-panel";
            panel.innerHTML = `
                <div class="notification-header">
                    <h3><i class="fa-solid fa-bell"></i> Notifications</h3>
                    <div class="notif-header-actions">
                        <button type="button" id="markNotifsReadBtn" title="Mark all as read"><i class="fa-solid fa-check-double"></i></button>
                        <button type="button" id="closeNotification" title="Close"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </div>
                <div class="notification-list" id="headerNotificationList"></div>
            `;
            document.body.appendChild(panel);
        }

        refreshHeaderNotifications();

        const notifBtn = document.getElementById("notificationBtn");
        const closeNotif = document.getElementById("closeNotification");
        const markReadBtn = document.getElementById("markNotifsReadBtn");
        const profileBtn = document.getElementById("profileBtn");
        const dropdownMenu = document.getElementById("headerDropdownMenu") || document.querySelector(".dropdown-menu");

        if (notifBtn && !notifBtn.dataset.bound) {
            notifBtn.dataset.bound = "1";
            notifBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                refreshHeaderNotifications();
                panel.classList.toggle("show");
            });
        }
        if (closeNotif && !closeNotif.dataset.bound) {
            closeNotif.dataset.bound = "1";
            closeNotif.addEventListener("click", () => panel.classList.remove("show"));
        }
        if (markReadBtn && !markReadBtn.dataset.bound) {
            markReadBtn.dataset.bound = "1";
            markReadBtn.addEventListener("click", async () => {
                await markAllNotificationsRead();
                await refreshHeaderNotifications();
                showToast("All notifications marked as read.", "info");
            });
        }
        if (profileBtn && dropdownMenu && !profileBtn.dataset.bound) {
            profileBtn.dataset.bound = "1";
            profileBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                dropdownMenu.classList.toggle("show");
            });
        }

        document.querySelectorAll(".header-logout-link").forEach(a => {
            if (!a.dataset.bound) {
                a.dataset.bound = "1";
                a.addEventListener("click", (e) => {
                    e.preventDefault();
                    showConfirm("Confirm Logout", "Are you sure you want to logout of CivicLens?", () => logoutUser(), "Logout");
                });
            }
        });

        document.addEventListener("click", (e) => {
            if (dropdownMenu && !dropdownMenu.contains(e.target) && profileBtn && !profileBtn.contains(e.target)) {
                dropdownMenu.classList.remove("show");
            }
            if (panel && !panel.contains(e.target) && notifBtn && !notifBtn.contains(e.target)) {
                panel.classList.remove("show");
            }
        });
    }

    /*====================================================
                EXPORT HELPERS (CSV & PDF)
    ====================================================*/
    function exportComplaintsCSV(list, filename = "civiclens-complaints.csv") {
        const rows = [
            ["Complaint ID", "Title", "Category", "Citizen", "Area", "Landmark", "Priority", "Status", "Department", "Date", "Officer Remarks"]
        ];
        list.forEach(c => {
            rows.push([
                c.id, c.title, c.category, c.citizenName, c.area, c.landmark,
                c.priority, c.status, c.department, c.date, c.officerRemarks
            ].map(val => `"${String(val || "").replace(/"/g, '""')}"`));
        });
        const csvContent = rows.map(r => r.join(",")).join("\n");
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        showToast(`Exported ${list.length} complaint(s) to CSV.`, "success");
    }

    function exportComplaintsPDF(list, reportTitle = "CivicLens Complaint Management Report") {
        const stats = calculateStats(list);
        const printWin = window.open("", "_blank", "width=1000,height=750");
        if (!printWin) {
            showToast("Popup blocked. Using browser print view instead.", "warning");
            window.print();
            return;
        }
        const rowsHtml = list.map(c => `
            <tr>
                <td>${escapeHtml(c.id)}</td>
                <td>${escapeHtml(c.title)}</td>
                <td>${escapeHtml(c.category)}</td>
                <td>${escapeHtml(c.area)}</td>
                <td>${escapeHtml(c.priority)}</td>
                <td>${escapeHtml(c.status)}</td>
                <td>${escapeHtml(c.department)}</td>
                <td>${escapeHtml(c.date)}</td>
            </tr>
        `).join("");

        printWin.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>${escapeHtml(reportTitle)}</title>
                <style>
                    body { font-family: 'Poppins', Arial, sans-serif; padding: 28px; color: #1E293B; }
                    h1 { color: #0F4C81; margin-bottom: 4px; }
                    .meta { color: #64748B; font-size: 13px; margin-bottom: 20px; }
                    .stats { display: flex; gap: 16px; margin-bottom: 20px; flex-wrap: wrap; }
                    .stat-box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px 18px; min-width: 120px; }
                    .stat-box strong { display: block; font-size: 20px; color: #0F4C81; }
                    table { width: 100%; border-collapse: collapse; font-size: 12px; }
                    th { background: #0F4C81; color: #fff; text-align: left; padding: 10px; }
                    td { border-bottom: 1px solid #E2E8F0; padding: 9px 10px; }
                </style>
            </head>
            <body>
                <h1>${escapeHtml(reportTitle)}</h1>
                <div class="meta">Generated on ${escapeHtml(getCurrentDate())} at ${escapeHtml(getCurrentTime())} | City: Hyderabad</div>
                <div class="stats">
                    <div class="stat-box"><span>Total</span><strong>${stats.total}</strong></div>
                    <div class="stat-box"><span>Pending</span><strong>${stats.pending}</strong></div>
                    <div class="stat-box"><span>In Progress</span><strong>${stats.inProgress}</strong></div>
                    <div class="stat-box"><span>Resolved</span><strong>${stats.resolved}</strong></div>
                    <div class="stat-box"><span>High Priority</span><strong>${stats.highPriority}</strong></div>
                </div>
                <table>
                    <thead>
                        <tr>
                            <th>ID</th><th>Title</th><th>Category</th><th>Area</th>
                            <th>Priority</th><th>Status</th><th>Department</th><th>Date</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml || '<tr><td colspan="8">No complaints matched.</td></tr>'}</tbody>
                </table>
                <script>window.onload = function() { window.print(); };</script>
            </body>
            </html>
        `);
        printWin.document.close();
        showToast("PDF print report opened.", "success");
    }

    function animateCounter(id, endValue) {
        const element = document.getElementById(id);
        if (!element) return;
        const target = Number(endValue) || 0;
        if (target === 0) {
            element.textContent = "0";
            return;
        }
        let start = 0;
        const step = Math.max(1, Math.ceil(target / 25));
        const timer = setInterval(() => {
            start += step;
            if (start >= target) {
                start = target;
                clearInterval(timer);
            }
            element.textContent = start;
        }, 20);
    }

    function getCurrentDate() {
        return new Date().toLocaleDateString("en-IN", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric"
        });
    }

    function getCurrentTime() {
        return new Date().toLocaleTimeString("en-IN");
    }

    function getStatusColor(status) {
        switch (status) {
            case "Resolved": return "#22C55E";
            case "Pending": return "#EF4444";
            case "In Progress": return "#F59E0B";
            case "Rejected": return "#64748B";
            default: return "#3B82F6";
        }
    }

    function getPriorityColor(priority) {
        switch (priority) {
            case "Critical":
            case "High": return "#DC2626";
            case "Medium": return "#F59E0B";
            case "Low": return "#22C55E";
            default: return "#3B82F6";
        }
    }

    function openPage(page) {
        window.location.href = page;
    }

    document.addEventListener("DOMContentLoaded", () => {
        applyTheme();
        const role = detectPageRole();
        if (role) {
            const session = requireAuth(role);
            if (!session) return;
        }
        highlightCurrentPage();
        initMobileSidebar();
        initHeaderAndNotifications();
        bindLogoutLinks();
    });

    global.CivicLens = {
        KEYS,
        API_BASE,
        CATEGORIES,
        DEPARTMENTS,
        HYDERABAD_AREAS,
        getTodayISO,
        escapeHtml,
        getCategoryMeta,
        getSession,
        setSession,
        clearSession,
        requireAuth,
        apiFetch,
        getComplaintImageUrl,
        formatCoordSource(source) {
            if (source === "gps") return "Actual GPS";
            if (source === "map") return "Map Pin";
            return "Area Estimate (Approx.)";
        },
        getComplaints,
        getComplaintById,
        addComplaint,
        checkDuplicates,
        updateComplaint,
        markDuplicate,
        filterComplaints,
        calculateStats,
        getNotifications,
        markAllNotificationsRead,
        refreshHeaderNotifications,
        getProfile,
        saveProfile,
        changePassword,
        getSettings,
        saveSettings,
        resetSettings,
        applyTheme,
        loginUser,
        registerUser,
        logoutUser,
        showToast,
        showConfirm,
        exportComplaintsCSV,
        exportComplaintsPDF,
        animateCounter,
        getCurrentDate,
        getCurrentTime,
        getStatusColor,
        getPriorityColor,
        openPage
    };

    global.showToast = showToast;
    global.animateCounter = animateCounter;
    global.getCurrentDate = getCurrentDate;
    global.getCurrentTime = getCurrentTime;
    global.getStatusColor = getStatusColor;
    global.getPriorityColor = getPriorityColor;
    global.logout = logoutUser;
    global.openPage = openPage;
})(window);
