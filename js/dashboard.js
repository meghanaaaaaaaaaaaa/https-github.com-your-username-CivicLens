/*====================================================
        CIVICLENS OFFICER DASHBOARD
        dashboard.js (Flask API Connected)
====================================================*/

document.addEventListener("DOMContentLoaded", async () => {
    const session = CivicLens.requireAuth("officer");
    if (!session) return;

    let cachedComplaints = [];

    async function loadDashboard() {
        try {
            const [dashResp, deptResp, complaints] = await Promise.all([
                CivicLens.apiFetch("/api/dashboard"),
                CivicLens.apiFetch("/api/departments"),
                CivicLens.getComplaints()
            ]);

            cachedComplaints = complaints;

            document.getElementById("totalComplaints").textContent = dashResp.totalComplaints ?? 0;
            document.getElementById("pendingComplaints").textContent = dashResp.pendingComplaints ?? 0;
            document.getElementById("inProgressComplaints").textContent = dashResp.inProgressComplaints ?? 0;
            document.getElementById("resolvedComplaints").textContent = dashResp.resolvedComplaints ?? 0;
            document.getElementById("highPriorityComplaints").textContent = dashResp.highPriorityComplaints ?? 0;
            document.getElementById("activeDepartments").textContent = dashResp.activeDepartments ?? 0;

            const todaySummary = dashResp.todaySummary || {};
            document.getElementById("todayNewComplaints").textContent = todaySummary.newComplaints ?? 0;
            document.getElementById("todayAssigned").textContent = todaySummary.assigned ?? 0;
            document.getElementById("todayResolved").textContent = todaySummary.resolved ?? 0;
            document.getElementById("todayEscalated").textContent = todaySummary.escalated ?? 0;
            document.getElementById("todayDepartments").textContent = todaySummary.departments ?? 0;
            document.getElementById("responseRate").textContent = todaySummary.responseRate ?? "0%";

            renderOfficerActivity(dashResp.activities || []);
            renderDepartments(deptResp.departments || []);
            renderPriorityComplaints(complaints);
            renderAIRecommendations(complaints);
        } catch (err) {
            CivicLens.showToast(err.message || "Failed to load officer dashboard.", "error");
        }
    }

    function renderOfficerActivity(activities) {
        const container = document.getElementById("activityList");
        if (!container) return;

        if (!activities || activities.length === 0) {
            container.innerHTML = `<div class="empty-message">No recent activity available.</div>`;
            return;
        }

        container.innerHTML = activities.slice(0, 6).map(activity => `
            <div class="activity-item">
                <i class="fa-solid fa-clock-rotate-left"></i>
                <div>
                    <h4>${CivicLens.escapeHtml(activity.title)}</h4>
                    <p>${CivicLens.escapeHtml(activity.description)}</p>
                    <small>${CivicLens.escapeHtml(activity.time)}</small>
                </div>
            </div>
        `).join("");
    }

    function renderDepartments(departments) {
        const container = document.getElementById("departmentGrid");
        if (!container) return;

        if (!departments || departments.length === 0) {
            container.innerHTML = `<div class="empty-message">No department data available.</div>`;
            return;
        }

        container.innerHTML = departments.map(dept => `
            <div class="department-card">
                <i class="${CivicLens.escapeHtml(dept.icon || "fa-solid fa-building")}"></i>
                <h3>${CivicLens.escapeHtml(dept.name)}</h3>
                <p>Assigned : <strong>${dept.assigned}</strong></p>
                <p>Completed : <strong>${dept.completed}</strong></p>
                <p>Pending : <strong>${dept.pending}</strong></p>
            </div>
        `).join("");
    }

    function renderPriorityComplaints(complaints) {
        const tbody = document.getElementById("priorityComplaintsTable");
        if (!tbody) return;

        const highPriority = complaints.filter(c => c.priority === "High");
        if (highPriority.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="5" class="text-center">No high priority complaints available.</td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = highPriority.slice(0, 6).map(complaint => {
            const statusClass = complaint.status.toLowerCase().replace(/\s+/g, "");
            return `
                <tr style="cursor:pointer;" data-id="${CivicLens.escapeHtml(complaint.id)}" title="Open in Complaint Management">
                    <td><strong>${CivicLens.escapeHtml(complaint.id)}</strong></td>
                    <td>${CivicLens.escapeHtml(complaint.category)}</td>
                    <td>${CivicLens.escapeHtml(complaint.area)}</td>
                    <td>${CivicLens.escapeHtml(complaint.department)}</td>
                    <td>
                        <span class="status ${statusClass}">
                            ${CivicLens.escapeHtml(complaint.status)}
                        </span>
                    </td>
                </tr>
            `;
        }).join("");

        tbody.querySelectorAll("tr[data-id]").forEach(row => {
            row.addEventListener("click", () => {
                localStorage.setItem(CivicLens.KEYS.SELECTED_COMPLAINT, row.dataset.id);
                window.location.href = "complaints.html";
            });
        });
    }

    function renderAIRecommendations(complaints) {
        const container = document.getElementById("aiRecommendations");
        if (!container) return;

        const active = complaints.filter(c => c.status !== "Resolved" && c.status !== "Rejected");
        if (active.length === 0) {
            container.innerHTML = `<div class="empty-message">All complaints resolved! No urgent recommendations.</div>`;
            return;
        }

        const areaCounts = {};
        const catCounts = {};
        active.forEach(c => {
            areaCounts[c.area] = (areaCounts[c.area] || 0) + 1;
            catCounts[c.category] = (catCounts[c.category] || 0) + 1;
        });

        const topArea = Object.entries(areaCounts).sort((a, b) => b[1] - a[1])[0];
        const topCat = Object.entries(catCounts).sort((a, b) => b[1] - a[1])[0];
        const highCount = active.filter(c => c.priority === "High").length;

        const items = [
            {
                icon: "fa-solid fa-location-crosshairs",
                title: `Focus Zone: ${topArea[0]}`,
                description: `${topArea[1]} unresolved complaint(s) detected in ${topArea[0]}. Recommend dispatching a rapid inspection unit.`
            },
            {
                icon: `fa-solid ${CivicLens.getCategoryMeta(topCat[0]).icon}`,
                title: `Top Issue: ${topCat[0]}`,
                description: `${topCat[1]} active ${topCat[0].toLowerCase()} ticket(s) pending resolution. Review crew allocation.`
            },
            {
                icon: "fa-solid fa-triangle-exclamation",
                title: "High-Priority SLA Watch",
                description: `${highCount} high-priority issue(s) remain open. Prioritize escalation to meet SLA.`
            }
        ];

        container.innerHTML = items.map(item => `
            <div class="ai-item">
                <i class="${item.icon}"></i>
                <div>
                    <h4>${CivicLens.escapeHtml(item.title)}</h4>
                    <p>${CivicLens.escapeHtml(item.description)}</p>
                </div>
            </div>
        `).join("") + `<small style="display:block;margin-top:10px;color:var(--text-light);font-size:11px;">* Automated operational insights computed from live SQLite complaint records.</small>`;
    }

    const reportBtn = document.getElementById("generateReportBtn");
    if (reportBtn) {
        reportBtn.addEventListener("click", (e) => {
            e.preventDefault();
            CivicLens.exportComplaintsPDF(cachedComplaints, "CivicLens Officer Operations Summary Report");
        });
    }

    await loadDashboard();
});
