/*====================================================
            CIVICLENS CITIZEN MY COMPLAINTS
            my-complaints.js (Flask API Connected)
====================================================*/

document.addEventListener("DOMContentLoaded", () => {
    const session = CivicLens.requireAuth("citizen");
    if (!session) return;

    const listContainer = document.getElementById("citizenComplaintsList");
    const searchEl = document.getElementById("citizenSearch");
    const categoryEl = document.getElementById("citizenCategoryFilter");
    const statusEl = document.getElementById("citizenStatusFilter");

    let cachedComplaints = [];

    CivicLens.CATEGORIES.forEach(cat => {
        const opt = document.createElement("option");
        opt.value = cat;
        opt.textContent = cat;
        categoryEl.appendChild(opt);
    });

    async function loadAndRender() {
        try {
            cachedComplaints = await CivicLens.getComplaints();
            renderList();
        } catch (err) {
            listContainer.innerHTML = `<div class="dashboard-card empty-message">${CivicLens.escapeHtml(err.message)}</div>`;
        }
    }

    function renderList() {
        const filtered = CivicLens.filterComplaints({
            keyword: searchEl.value,
            category: categoryEl.value,
            status: statusEl.value
        }, cachedComplaints);

        if (filtered.length === 0) {
            listContainer.innerHTML = `
                <div class="dashboard-card empty-message">
                    <i class="fa-solid fa-folder-open" style="font-size:32px;color:var(--primary-light);margin-bottom:10px;display:block;"></i>
                    No complaints matched your filters.
                    <div class="mt-20">
                        <a href="submit-complaint.html" class="cl-btn cl-btn-primary"><i class="fa-solid fa-plus"></i> Submit a Complaint</a>
                    </div>
                </div>
            `;
            return;
        }

        listContainer.innerHTML = filtered.map(c => {
            const statusClass = c.status.toLowerCase().replace(/\s+/g, "");
            const meta = CivicLens.getCategoryMeta(c.category);
            const imgUrl = CivicLens.getComplaintImageUrl(c);
            return `
                <article class="citizen-complaint-card" data-id="${CivicLens.escapeHtml(c.id)}">
                    <div class="citizen-thumb">
                        ${imgUrl ? `<img src="${imgUrl}" alt="Uploaded complaint photo">` : `<i class="fa-solid ${meta.icon}"></i>`}
                    </div>
                    <div class="citizen-complaint-body">
                        <div class="citizen-complaint-head">
                            <div>
                                <h3>${CivicLens.escapeHtml(c.title)}</h3>
                                <span style="font-size:13px;color:var(--text-light);">Complaint ID: <strong>${CivicLens.escapeHtml(c.id)}</strong></span>
                            </div>
                            <span class="status ${statusClass}">${CivicLens.escapeHtml(c.status)}</span>
                        </div>
                        <p style="color:var(--text-light);font-size:14px;line-height:1.6;">${CivicLens.escapeHtml(c.description)}</p>
                        <div class="citizen-complaint-meta">
                            <span><i class="fa-solid fa-layer-group"></i> ${CivicLens.escapeHtml(c.category)}</span>
                            <span><i class="fa-solid fa-location-dot"></i> ${CivicLens.escapeHtml(c.area)} (${CivicLens.escapeHtml(c.landmark)})</span>
                            <span><i class="fa-solid fa-calendar"></i> ${CivicLens.escapeHtml(c.date)}</span>
                            <span><i class="fa-solid fa-building"></i> ${CivicLens.escapeHtml(c.department)}</span>
                        </div>
                        <div class="remarks-banner">
                            <strong>Officer Remarks:</strong> ${CivicLens.escapeHtml(c.officerRemarks || "Awaiting officer review.")}
                        </div>
                        <div class="citizen-card-footer">
                            <span style="font-size:12px;color:var(--text-light);">
                                <i class="fa-solid fa-clock-rotate-left"></i> ${(c.statusHistory || []).length} tracking update(s)
                            </span>
                            <button type="button" class="cl-btn cl-btn-primary view-citizen-detail" data-id="${CivicLens.escapeHtml(c.id)}">
                                <i class="fa-solid fa-eye"></i> View Details &amp; Track
                            </button>
                        </div>
                    </div>
                </article>
            `;
        }).join("");
    }

    async function openDetailModal(id) {
        let item;
        try {
            item = await CivicLens.getComplaintById(id);
        } catch (err) {
            CivicLens.showToast(err.message || "Unable to load complaint details.", "error");
            return;
        }

        let overlay = document.getElementById("myComplaintDetailModal");
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.id = "myComplaintDetailModal";
            overlay.className = "cl-modal-overlay";
            overlay.innerHTML = `
                <div class="cl-modal" role="dialog" aria-modal="true">
                    <div class="cl-modal-header">
                        <h3><i class="fa-solid fa-clipboard-list"></i> <span id="mcModalTitle">Complaint Tracking</span></h3>
                        <button type="button" class="cl-modal-close" id="mcModalClose"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                    <div class="cl-modal-body" id="mcModalBody"></div>
                    <div class="cl-modal-footer">
                        <button type="button" class="cl-btn cl-btn-secondary" id="mcModalDone">Close</button>
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);
            document.getElementById("mcModalClose").onclick = () => overlay.classList.remove("show");
            document.getElementById("mcModalDone").onclick = () => overlay.classList.remove("show");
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

        document.getElementById("mcModalTitle").textContent = `${item.id} — ${item.title}`;
        document.getElementById("mcModalBody").innerHTML = `
            ${imgUrl ? `<div class="detail-image-box"><img src="${imgUrl}" alt="Submitted complaint image"></div>` : ""}
            <div class="detail-grid">
                <div class="detail-box"><label>Complaint ID</label><p>${CivicLens.escapeHtml(item.id)}</p></div>
                <div class="detail-box"><label>Current Status</label><p><span class="status ${statusClass}">${CivicLens.escapeHtml(item.status)}</span></p></div>
                <div class="detail-box"><label>Category</label><p>${CivicLens.escapeHtml(item.category)}</p></div>
                <div class="detail-box"><label>Priority</label><p>${CivicLens.escapeHtml(item.priority)}</p></div>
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
                <strong>Officer Remarks:</strong> ${CivicLens.escapeHtml(item.officerRemarks || "No remarks added yet.")}
            </div>
            <h4 class="mt-20" style="color:var(--primary);">Status Tracking Timeline</h4>
            <div class="tracking-timeline">${historyHtml || "<p>No status changes recorded yet.</p>"}</div>
        `;
        overlay.classList.add("show");
    }

    listContainer.addEventListener("click", (e) => {
        const btn = e.target.closest(".view-citizen-detail");
        if (!btn) return;
        openDetailModal(btn.dataset.id);
    });

    searchEl.addEventListener("input", renderList);
    categoryEl.addEventListener("change", renderList);
    statusEl.addEventListener("change", renderList);

    loadAndRender();
});
