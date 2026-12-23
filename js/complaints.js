/*====================================================
        CIVICLENS COMPLAINTS MANAGEMENT
        complaints.js (Flask API Connected)
====================================================*/

document.addEventListener("DOMContentLoaded", async () => {
    const session = CivicLens.requireAuth("officer");
    if (!session) return;

    const PAGE_SIZE = 5;

    let complaints = [];
    let filteredComplaints = [];
    let currentPage = 1;

    const complaintContainer = document.getElementById("complaintsContainer");
    const searchInput = document.getElementById("searchComplaint");
    const categoryFilter = document.getElementById("categoryFilter");
    const locationFilter = document.getElementById("locationFilter");
    const priorityFilter = document.getElementById("priorityFilter");
    const statusFilter = document.getElementById("statusFilter");
    const paginationNumbers = document.getElementById("paginationNumbers");
    const prevBtn = document.getElementById("previousPage");
    const nextBtn = document.getElementById("nextPage");

    function populateLocationFilter(data) {
        const currentVal = locationFilter.value;
        const areaSet = new Set(Object.keys(CivicLens.HYDERABAD_AREAS));
        data.forEach(c => { if (c.area) areaSet.add(c.area); });

        locationFilter.innerHTML = `<option value="all">All Locations</option>`;
        Array.from(areaSet).sort().forEach(area => {
            const opt = document.createElement("option");
            opt.value = area;
            opt.textContent = area;
            locationFilter.appendChild(opt);
        });
        if (currentVal && Array.from(areaSet).includes(currentVal)) {
            locationFilter.value = currentVal;
        }
    }

    async function loadComplaints(showNotice = false) {
        try {
            complaints = await CivicLens.getComplaints();
            populateLocationFilter(complaints);
            applyFilters(false);
            updateStatistics();
            if (showNotice) {
                CivicLens.showToast("Complaints list refreshed from database.", "info");
            }
        } catch (err) {
            CivicLens.showToast(err.message || "Failed to load complaints.", "error");
        }
    }

    function updateStatistics() {
        const stats = CivicLens.calculateStats(complaints);
        document.getElementById("totalComplaints").textContent = stats.total;
        document.getElementById("pendingComplaints").textContent = stats.pending;
        document.getElementById("inProgressComplaints").textContent = stats.inProgress;
        document.getElementById("resolvedComplaints").textContent = stats.resolved;
        document.getElementById("highPriorityComplaints").textContent = stats.highPriority;
        document.getElementById("duplicateReports").textContent = stats.duplicates;
    }

    function applyFilters(resetPage = true) {
        if (resetPage) currentPage = 1;
        filteredComplaints = CivicLens.filterComplaints({
            keyword: searchInput.value,
            category: categoryFilter.value,
            location: locationFilter.value,
            priority: priorityFilter.value,
            status: statusFilter.value
        }, complaints);

        renderComplaints();
        renderPagination();
    }

    function renderComplaints() {
        complaintContainer.innerHTML = "";

        if (filteredComplaints.length === 0) {
            complaintContainer.innerHTML = `
                <div class="empty-message">
                    No complaints match the current search or filters.
                </div>
            `;
            return;
        }

        const totalPages = Math.max(1, Math.ceil(filteredComplaints.length / PAGE_SIZE));
        if (currentPage > totalPages) currentPage = totalPages;

        const startIdx = (currentPage - 1) * PAGE_SIZE;
        const pageItems = filteredComplaints.slice(startIdx, startIdx + PAGE_SIZE);

        complaintContainer.innerHTML = pageItems.map(item => {
            const statusClass = item.status.toLowerCase().replace(/\s+/g, "");
            const priorityClass = item.priority.toLowerCase();
            const imgUrl = CivicLens.getComplaintImageUrl(item);
            return `
                <div class="complaint-card" data-id="${CivicLens.escapeHtml(item.id)}">
                    <div class="complaint-icon ${CivicLens.escapeHtml(item.color)}">
                        <i class="fa-solid ${CivicLens.escapeHtml(item.icon)}"></i>
                    </div>

                    <div class="complaint-content">
                        <div class="complaint-top">
                            <div>
                                <h3>${CivicLens.escapeHtml(item.title)}</h3>
                                <span class="complaint-id">
                                    Complaint ID : ${CivicLens.escapeHtml(item.id)}
                                </span>
                                ${item.isDuplicate ? `<span class="duplicate-pill"><i class="fa-solid fa-copy"></i> ${item.duplicateOf ? "Duplicate of " + CivicLens.escapeHtml(item.duplicateOf) : "Duplicate"}</span>` : ""}
                            </div>
                            <span class="priority ${priorityClass}">
                                ${CivicLens.escapeHtml(item.priority)}
                            </span>
                        </div>

                        <p class="description">${CivicLens.escapeHtml(item.description)}</p>

                        ${imgUrl ? `<div class="mb-10"><img class="complaint-media-thumb" src="${imgUrl}" alt="Uploaded evidence"></div>` : ""}

                        <div class="complaint-info">
                            <span><i class="fa-solid fa-user"></i> ${CivicLens.escapeHtml(item.citizenName)}</span>
                            <span><i class="fa-solid fa-layer-group"></i> ${CivicLens.escapeHtml(item.category)}</span>
                            <span><i class="fa-solid fa-location-dot"></i> ${CivicLens.escapeHtml(item.area)} &bull; ${CivicLens.escapeHtml(item.landmark)}</span>
                            <span><i class="fa-solid fa-calendar"></i> ${CivicLens.escapeHtml(item.date)}</span>
                            <span><i class="fa-solid fa-building"></i> ${CivicLens.escapeHtml(item.department)}</span>
                        </div>

                        <div class="complaint-footer">
                            <span class="status ${statusClass}">
                                ${CivicLens.escapeHtml(item.status)}
                            </span>

                            <div class="action-buttons">
                                <button type="button" class="map-btn" data-id="${CivicLens.escapeHtml(item.id)}">
                                    <i class="fa-solid fa-map-location-dot"></i> View Map
                                </button>
                                <button type="button" class="details-btn" data-id="${CivicLens.escapeHtml(item.id)}">
                                    <i class="fa-solid fa-eye"></i> Details
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }).join("");
    }

    function renderPagination() {
        const totalPages = Math.max(1, Math.ceil(filteredComplaints.length / PAGE_SIZE));
        paginationNumbers.innerHTML = "";

        for (let i = 1; i <= totalPages; i++) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `page-number ${i === currentPage ? "active" : ""}`;
            btn.textContent = i;
            btn.addEventListener("click", () => {
                currentPage = i;
                renderComplaints();
                renderPagination();
                window.scrollTo({ top: 0, behavior: "smooth" });
            });
            paginationNumbers.appendChild(btn);
        }

        prevBtn.disabled = currentPage <= 1;
        nextBtn.disabled = currentPage >= totalPages;
    }

    prevBtn.addEventListener("click", () => {
        if (currentPage > 1) {
            currentPage--;
            renderComplaints();
            renderPagination();
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    });

    nextBtn.addEventListener("click", () => {
        const totalPages = Math.max(1, Math.ceil(filteredComplaints.length / PAGE_SIZE));
        if (currentPage < totalPages) {
            currentPage++;
            renderComplaints();
            renderPagination();
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    });

    async function openComplaintModal(id) {
        let item;
        try {
            item = await CivicLens.getComplaintById(id);
        } catch (err) {
            CivicLens.showToast(err.message || "Unable to fetch complaint details.", "error");
            return;
        }

        let overlay = document.getElementById("officerComplaintModal");
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.id = "officerComplaintModal";
            overlay.className = "cl-modal-overlay";
            document.body.appendChild(overlay);
        }

        const imgUrl = CivicLens.getComplaintImageUrl(item);
        const deptOptions = CivicLens.DEPARTMENTS.map(
            d => `<option value="${CivicLens.escapeHtml(d)}" ${d === item.department ? "selected" : ""}>${CivicLens.escapeHtml(d)}</option>`
        ).join("");
        const priorityOptions = ["High", "Medium", "Low"].map(
            p => `<option value="${p}" ${p === item.priority ? "selected" : ""}>${p}</option>`
        ).join("");
        const statusOptions = ["Pending", "In Progress", "Resolved", "Rejected"].map(
            s => `<option value="${s}" ${s === item.status ? "selected" : ""}>${s}</option>`
        ).join("");

        const historyHtml = (item.statusHistory || []).map(h => `
            <div style="padding:8px 12px;border-left:3px solid #2563EB;margin-bottom:8px;background:rgba(37,99,235,.05);border-radius:0 8px 8px 0;">
                <strong style="font-size:13px;color:var(--primary);">${CivicLens.escapeHtml(h.status)}</strong>
                <div style="font-size:12px;color:var(--text-light);">${CivicLens.escapeHtml(h.note)}</div>
                <small style="font-size:11px;color:#94A3B8;">${CivicLens.escapeHtml(h.timestamp)}</small>
            </div>
        `).join("");

        overlay.innerHTML = `
            <div class="cl-modal" role="dialog" aria-modal="true">
                <div class="cl-modal-header">
                    <h3><i class="fa-solid fa-folder-open"></i> ${CivicLens.escapeHtml(item.id)} &mdash; Manage Complaint</h3>
                    <button type="button" class="cl-modal-close" id="ocModalClose"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="officerManageForm">
                    <div class="cl-modal-body">
                        ${imgUrl ? `
                            <div style="margin-bottom:16px;text-align:center;background:#f8fafc;border-radius:14px;padding:10px;border:1px solid #e2e8f0;">
                                <img src="${imgUrl}" alt="Submitted complaint evidence" style="max-width:100%;max-height:260px;border-radius:10px;object-fit:contain;">
                            </div>
                        ` : ""}

                        <h4 style="color:var(--primary);font-size:18px;margin-bottom:8px;">${CivicLens.escapeHtml(item.title)}</h4>
                        <p style="color:var(--text-light);font-size:14px;line-height:1.6;margin-bottom:16px;">${CivicLens.escapeHtml(item.description)}</p>

                        <div class="officer-modal-grid">
                            <div class="officer-detail-box"><label>Citizen Name</label><p>${CivicLens.escapeHtml(item.citizenName)}</p></div>
                            <div class="officer-detail-box"><label>Category</label><p>${CivicLens.escapeHtml(item.category)}</p></div>
                            <div class="officer-detail-box"><label>Location / Area</label><p>${CivicLens.escapeHtml(item.area)}</p></div>
                            <div class="officer-detail-box"><label>Landmark</label><p>${CivicLens.escapeHtml(item.landmark)}</p></div>
                            <div class="officer-detail-box"><label>Submission Date</label><p>${CivicLens.escapeHtml(item.date)}</p></div>
                            <div class="officer-detail-box"><label>Duplicate Status</label><p>${item.isDuplicate ? "Marked as Duplicate" : "Unique Report"}</p></div>
                            <div class="officer-detail-box"><label>Coordinates (${CivicLens.escapeHtml(CivicLens.formatCoordSource(item.coordSource))})</label><p>${item.latitude != null ? `${Number(item.latitude).toFixed(5)}, ${Number(item.longitude).toFixed(5)}` : "N/A"}</p></div>
                        </div>

                        <div class="officer-action-panel">
                            <h4><i class="fa-solid fa-sliders"></i> Officer Actions</h4>
                            <div class="officer-action-grid">
                                <div class="filter-group">
                                    <label for="modalDept">Assign Department</label>
                                    <select id="modalDept">${deptOptions}</select>
                                </div>
                                <div class="filter-group">
                                    <label for="modalPriority">Change Priority</label>
                                    <select id="modalPriority">${priorityOptions}</select>
                                </div>
                                <div class="filter-group">
                                    <label for="modalStatus">Update Status</label>
                                    <select id="modalStatus">${statusOptions}</select>
                                </div>
                            </div>

                            <div class="filter-group mb-10">
                                <label for="modalRemarks">Officer Remarks</label>
                                <textarea id="modalRemarks" rows="3" placeholder="Enter inspection notes or resolution remarks...">${CivicLens.escapeHtml(item.officerRemarks)}</textarea>
                            </div>

                            <label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
                                <input type="checkbox" id="modalDuplicate" style="width:auto;" ${item.isDuplicate ? "checked" : ""}>
                                Mark as Duplicate Complaint
                            </label>
                        </div>

                        <div class="mt-20">
                            <h4 style="color:var(--primary);font-size:15px;margin-bottom:10px;">Status Timeline</h4>
                            ${historyHtml || '<p style="font-size:13px;color:var(--text-light);">No history entries yet.</p>'}
                        </div>
                    </div>

                    <div class="cl-modal-footer">
                        <button type="button" class="cl-btn cl-btn-warning" id="ocMarkDupBtn">
                            <i class="fa-solid fa-copy"></i> ${item.isDuplicate ? "Unmark Duplicate" : "Mark as Duplicate"}
                        </button>
                        <button type="button" class="cl-btn cl-btn-secondary" id="ocModalCancel">Cancel</button>
                        <button type="submit" class="cl-btn cl-btn-primary">
                            <i class="fa-solid fa-floppy-disk"></i> Save Changes
                        </button>
                    </div>
                </form>
            </div>
        `;

        const close = () => overlay.classList.remove("show");
        document.getElementById("ocModalClose").onclick = close;
        document.getElementById("ocModalCancel").onclick = close;
        overlay.onclick = (e) => { if (e.target === overlay) close(); };

        document.getElementById("ocMarkDupBtn").onclick = async () => {
            try {
                const nextDup = !item.isDuplicate;
                await CivicLens.markDuplicate(item.id, nextDup);
                await loadComplaints(false);
                close();
                CivicLens.showToast(nextDup ? `${item.id} marked as duplicate.` : `Duplicate flag cleared on ${item.id}.`, "warning");
            } catch (err) {
                CivicLens.showToast(err.message || "Update failed.", "error");
            }
        };

        document.getElementById("officerManageForm").onsubmit = async (e) => {
            e.preventDefault();
            try {
                const department = document.getElementById("modalDept").value;
                const priority = document.getElementById("modalPriority").value;
                const status = document.getElementById("modalStatus").value;
                const officerRemarks = document.getElementById("modalRemarks").value.trim();
                const isDuplicate = document.getElementById("modalDuplicate").checked;

                await CivicLens.updateComplaint(item.id, {
                    department,
                    priority,
                    status,
                    officerRemarks,
                    isDuplicate
                });

                await loadComplaints(false);
                close();
                CivicLens.showToast(`Complaint ${item.id} updated (${status}).`, "success");
            } catch (err) {
                CivicLens.showToast(err.message || "Failed to update complaint.", "error");
            }
        };

        overlay.classList.add("show");
    }

    searchInput.addEventListener("input", () => applyFilters(true));
    categoryFilter.addEventListener("change", () => applyFilters(true));
    locationFilter.addEventListener("change", () => applyFilters(true));
    priorityFilter.addEventListener("change", () => applyFilters(true));
    statusFilter.addEventListener("change", () => applyFilters(true));

    document.getElementById("resetFilters").addEventListener("click", () => {
        searchInput.value = "";
        categoryFilter.selectedIndex = 0;
        locationFilter.selectedIndex = 0;
        priorityFilter.selectedIndex = 0;
        statusFilter.selectedIndex = 0;
        applyFilters(true);
        CivicLens.showToast("Filters reset.", "info");
    });

    document.getElementById("refreshBtn").addEventListener("click", () => loadComplaints(true));
    document.getElementById("exportCSV").addEventListener("click", () => CivicLens.exportComplaintsCSV(filteredComplaints));
    document.getElementById("exportPDF").addEventListener("click", () => CivicLens.exportComplaintsPDF(filteredComplaints));
    document.getElementById("printPage").addEventListener("click", () => window.print());

    document.addEventListener("click", (e) => {
        const detailsBtn = e.target.closest(".details-btn");
        if (detailsBtn) {
            openComplaintModal(detailsBtn.dataset.id);
            return;
        }
        const mapBtn = e.target.closest(".map-btn");
        if (mapBtn) {
            localStorage.setItem(CivicLens.KEYS.SELECTED_COMPLAINT, mapBtn.dataset.id);
            window.location.href = "heatmap.html";
        }
    });

    await loadComplaints(false);

    const preselectedId = localStorage.getItem(CivicLens.KEYS.SELECTED_COMPLAINT);
    if (preselectedId) {
        localStorage.removeItem(CivicLens.KEYS.SELECTED_COMPLAINT);
        openComplaintModal(preselectedId);
    }
});
