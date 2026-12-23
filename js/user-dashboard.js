/*====================================================
            CIVICLENS CITIZEN DASHBOARD
            user-dashboard.js (Flask API Connected)
====================================================*/

document.addEventListener("DOMContentLoaded", async () => {
    const session = CivicLens.requireAuth("citizen");
    if (!session) return;

    const bannerHeading = document.querySelector(".welcome-banner h2");
    if (bannerHeading && session.user && session.user.name) {
        bannerHeading.textContent = `Welcome to CivicLens, ${session.user.name}!`;
    }

    async function loadDashboard() {
        try {
            const [complaints, notifications] = await Promise.all([
                CivicLens.getComplaints(),
                CivicLens.getNotifications()
            ]);

            const stats = CivicLens.calculateStats(complaints);
            CivicLens.animateCounter("totalComplaints", stats.total);
            CivicLens.animateCounter("pendingComplaints", stats.pending);
            CivicLens.animateCounter("inProgressComplaints", stats.inProgress);
            CivicLens.animateCounter("resolvedComplaints", stats.resolved);

            renderRecentComplaints(complaints);
            renderNotifications(notifications);
        } catch (err) {
            CivicLens.showToast(err.message || "Failed to load citizen dashboard.", "error");
        }
    }

    function renderRecentComplaints(complaints) {
        const tbody = document.getElementById("recentComplaintsTable");
        if (!tbody) return;

        const recent = complaints.slice(0, 6);
        if (recent.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="5" class="text-center">No complaints submitted yet.</td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = recent.map(c => {
            const statusClass = c.status.toLowerCase().replace(/\s+/g, "");
            return `
                <tr class="clickable-row" data-id="${CivicLens.escapeHtml(c.id)}" title="Click to view complaint details">
                    <td><strong>${CivicLens.escapeHtml(c.id)}</strong></td>
                    <td>${CivicLens.escapeHtml(c.category)}</td>
                    <td>${CivicLens.escapeHtml(c.area)}</td>
                    <td>${CivicLens.escapeHtml(c.date)}</td>
                    <td><span class="status ${statusClass}">${CivicLens.escapeHtml(c.status)}</span></td>
                </tr>
            `;
        }).join("");

        tbody.querySelectorAll("tr.clickable-row").forEach(row => {
            row.addEventListener("click", () => openCitizenDetailModal(row.dataset.id));
        });
    }

    function renderNotifications(notifications) {
        const notifContainer = document.getElementById("notificationList");
        if (!notifContainer) return;

        if (!notifications || notifications.length === 0) {
            notifContainer.innerHTML = `<div class="empty-message">No new notifications available.</div>`;
            return;
        }

        notifContainer.innerHTML = notifications.slice(0, 5).map(n => `
            <div class="citizen-notif-item">
                <i class="fa-solid ${n.read ? "fa-bell" : "fa-circle-dot"}"></i>
                <div>
                    <h4>${CivicLens.escapeHtml(n.title)}</h4>
                    <p>${CivicLens.escapeHtml(n.message)}</p>
                    <small>${CivicLens.escapeHtml(n.time)}</small>
                </div>
            </div>
        `).join("");
    }

    async function openCitizenDetailModal(id) {
        let item;
        try {
            item = await CivicLens.getComplaintById(id);
        } catch (err) {
            CivicLens.showToast(err.message || "Unable to load complaint details.", "error");
            return;
        }

        let overlay = document.getElementById("citizenDetailModal");
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.id = "citizenDetailModal";
            overlay.className = "cl-modal-overlay";
            overlay.innerHTML = `
                <div class="cl-modal" role="dialog" aria-modal="true">
                    <div class="cl-modal-header">
                        <h3><i class="fa-solid fa-file-lines"></i> <span id="cdModalTitle">Complaint Details</span></h3>
                        <button type="button" class="cl-modal-close" id="cdModalClose"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                    <div class="cl-modal-body" id="cdModalBody"></div>
                    <div class="cl-modal-footer">
                        <a href="my-complaints.html" class="cl-btn cl-btn-primary"><i class="fa-solid fa-list"></i> Open My Complaints</a>
                        <button type="button" class="cl-btn cl-btn-secondary" id="cdModalDone">Close</button>
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);
            document.getElementById("cdModalClose").onclick = () => overlay.classList.remove("show");
            document.getElementById("cdModalDone").onclick = () => overlay.classList.remove("show");
            overlay.onclick = (e) => { if (e.target === overlay) overlay.classList.remove("show"); };
        }

        const statusClass = item.status.toLowerCase().replace(/\s+/g, "");
        const imgUrl = CivicLens.getComplaintImageUrl(item);
        const historyHtml = (item.statusHistory || []).map(step => `
            <div class="timeline-step">
                <h5>${CivicLens.escapeHtml(step.status)}</h5>
                <p>${CivicLens.escapeHtml(step.note)}</p>
                <small>${CivicLens.escapeHtml(step.timestamp)}</small>
            </div>
        `).join("");

        document.getElementById("cdModalTitle").textContent = `${item.id} — ${item.title}`;
        document.getElementById("cdModalBody").innerHTML = `
            ${imgUrl ? `<div class="detail-image-box"><img src="${imgUrl}" alt="Complaint evidence"></div>` : ""}
            <div class="detail-grid">
                <div class="detail-box"><label>Category</label><p>${CivicLens.escapeHtml(item.category)}</p></div>
                <div class="detail-box"><label>Current Status</label><p><span class="status ${statusClass}">${CivicLens.escapeHtml(item.status)}</span></p></div>
                <div class="detail-box"><label>Location / Area</label><p>${CivicLens.escapeHtml(item.area)}</p></div>
                <div class="detail-box"><label>Landmark</label><p>${CivicLens.escapeHtml(item.landmark)}</p></div>
                <div class="detail-box"><label>Submission Date</label><p>${CivicLens.escapeHtml(item.date)}</p></div>
                <div class="detail-box"><label>Assigned Department</label><p>${CivicLens.escapeHtml(item.department)}</p></div>
            </div>
            <div class="detail-box mb-20">
                <label>Description</label>
                <p style="font-weight:400;line-height:1.6;">${CivicLens.escapeHtml(item.description)}</p>
            </div>
            <div class="remarks-banner">
                <strong>Officer Remarks:</strong> ${CivicLens.escapeHtml(item.officerRemarks || "No officer remarks yet.")}
            </div>
            <h4 class="mt-20" style="color:var(--primary);">Status Tracking History</h4>
            <div class="tracking-timeline">${historyHtml || "<p>No status history recorded.</p>"}</div>
        `;
        overlay.classList.add("show");
    }

    loadDashboard();
});
