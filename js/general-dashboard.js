/*====================================================
        CIVICLENS GENERAL PROJECT DASHBOARD
        general-dashboard.js (Live SQLite API)
====================================================*/

document.addEventListener("DOMContentLoaded", async () => {
    const CATEGORY_META = [
        {
            key: "Road Damage",
            label: "Potholes & Damaged Roads",
            matches: ["Road Damage"],
            icon: "fa-solid fa-road",
            sub: "Roads & Infrastructure"
        },
        {
            key: "Garbage",
            label: "Garbage Management",
            matches: ["Garbage"],
            icon: "fa-solid fa-trash-can",
            sub: "Sanitation"
        },
        {
            key: "Drainage",
            label: "Drainage Issues",
            matches: ["Drainage", "Sewage"],
            icon: "fa-solid fa-water",
            sub: "Stormwater & Sewage"
        },
        {
            key: "Water Supply",
            label: "Water Leakage",
            matches: ["Water Supply"],
            icon: "fa-solid fa-faucet-drip",
            sub: "Water Supply"
        },
        {
            key: "Street Light",
            label: "Broken Streetlights",
            matches: ["Street Light", "Electricity"],
            icon: "fa-solid fa-lightbulb",
            sub: "Electricity & Lighting"
        }
    ];

    let overviewData = null;
    let selectedCategory = null;
    let showMarkers = true;
    let showHeatmap = false;
    let map = null;
    let markersLayer = null;
    let heatLayer = null;
    const charts = {};

    // Update header portal button if user is already logged in
    const session = typeof CivicLens.getSession === "function" ? CivicLens.getSession() : null;
    const portalBtn = document.getElementById("portalActionBtn");
    if (portalBtn && session && session.user) {
        const isOfficer = session.user.role === "officer";
        portalBtn.href = isOfficer ? "dashboard.html" : "user-dashboard.html";
        portalBtn.innerHTML = `<i class="fa-solid fa-gauge"></i><span>${isOfficer ? "Officer Portal" : "Citizen Portal"}</span>`;
    }

    function initMap() {
        if (map || typeof L === "undefined") return;
        map = L.map("overviewMap").setView([17.415, 78.445], 11.5);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: "&copy; OpenStreetMap contributors",
            maxZoom: 19
        }).addTo(map);
        markersLayer = L.layerGroup().addTo(map);
    }

    function getFilteredPoints() {
        if (!overviewData) return [];
        const points = overviewData.points || [];
        if (!selectedCategory) return points;
        const meta = CATEGORY_META.find(c => c.key === selectedCategory);
        const allowed = meta ? meta.matches : [selectedCategory];
        return points.filter(p => allowed.includes(p.category));
    }

    function renderStats(stats) {
        document.getElementById("statTotal").textContent = stats.totalComplaints ?? 0;
        document.getElementById("statPending").textContent = stats.pendingComplaints ?? 0;
        document.getElementById("statInProgress").textContent = stats.inProgressComplaints ?? 0;
        document.getElementById("statResolved").textContent = stats.resolvedComplaints ?? 0;
        document.getElementById("statResolutionPct").textContent = `${stats.resolutionPercentage ?? 0}%`;
    }

    function renderCategories(breakdown) {
        const grid = document.getElementById("categoriesGrid");
        const clearBtn = document.getElementById("clearCategoryFilterBtn");
        const badge = document.getElementById("activeFilterBadge");

        grid.innerHTML = CATEGORY_META.map(cat => {
            const count = cat.matches.reduce((sum, key) => sum + (breakdown[key] || 0), 0);
            const activeClass = selectedCategory === cat.key ? "active" : "";
            return `
                <div class="gd-cat-card ${activeClass}" data-cat="${CivicLens.escapeHtml(cat.key)}">
                    <div class="gd-cat-top">
                        <div class="gd-cat-icon"><i class="${cat.icon}"></i></div>
                        <span class="gd-cat-count">${count}</span>
                    </div>
                    <h3>${CivicLens.escapeHtml(cat.label)}</h3>
                    <small>${CivicLens.escapeHtml(cat.sub)}</small>
                </div>
            `;
        }).join("");

        grid.querySelectorAll(".gd-cat-card").forEach(card => {
            card.addEventListener("click", () => {
                const key = card.dataset.cat;
                selectedCategory = selectedCategory === key ? null : key;
                renderCategories(overviewData.categoryBreakdown || {});
                renderMapLayers();
                renderRecentComplaints();
            });
        });

        if (selectedCategory) {
            const meta = CATEGORY_META.find(c => c.key === selectedCategory);
            clearBtn.classList.remove("hidden");
            badge.classList.remove("hidden");
            badge.textContent = `Filtered: ${meta ? meta.label : selectedCategory}`;
        } else {
            clearBtn.classList.add("hidden");
            badge.classList.add("hidden");
        }
    }

    function markerColor(point) {
        if (point.status === "Resolved") return "#16A34A";
        if (point.priority === "High") return "#DC2626";
        if (point.priority === "Medium") return "#F59E0B";
        return "#2563EB";
    }

    function showMarkerDetail(point) {
        const body = document.getElementById("markerDetailBody");
        if (!body) return;
        const statusClass = (point.status || "Pending").toLowerCase().replace(/\s+/g, "");
        const prioClass = (point.priority || "Medium").toLowerCase();
        const photoHtml = point.images && point.images.length > 0
            ? `<img class="gd-marker-photo" src="${CivicLens.escapeHtml(point.images[0].url)}" alt="Complaint photo">`
            : "";

        body.className = "gd-marker-detail";
        body.innerHTML = `
            <h4>${CivicLens.escapeHtml(point.id)} &mdash; ${CivicLens.escapeHtml(point.title)}</h4>
            <div class="gd-marker-meta">
                <span class="status ${statusClass}">${CivicLens.escapeHtml(point.status)}</span>
                <span class="priority ${prioClass}">${CivicLens.escapeHtml(point.priority)}</span>
            </div>
            <p><strong>Category:</strong> ${CivicLens.escapeHtml(point.category)}</p>
            <p><strong>Location:</strong> ${CivicLens.escapeHtml(point.area)} (${CivicLens.escapeHtml(point.landmark)})</p>
            <p><strong>Coordinates:</strong> ${Number(point.latitude).toFixed(4)}, ${Number(point.longitude).toFixed(4)} <small>(${CivicLens.escapeHtml(CivicLens.formatCoordSource(point.coordSource))})</small></p>
            <p><strong>Department:</strong> ${CivicLens.escapeHtml(point.department)}</p>
            <p><strong>Remarks:</strong> ${CivicLens.escapeHtml(point.officerRemarks || "Pending review")}</p>
            ${photoHtml}
        `;
    }

    function renderMapLayers() {
        if (!map || !markersLayer) return;
        markersLayer.clearLayers();
        if (heatLayer) {
            map.removeLayer(heatLayer);
            heatLayer = null;
        }

        const points = getFilteredPoints().filter(p => p.latitude != null && p.longitude != null);

        if (showMarkers) {
            points.forEach(p => {
                const color = markerColor(p);
                const marker = L.circleMarker([p.latitude, p.longitude], {
                    radius: 8,
                    fillColor: color,
                    color: "#ffffff",
                    weight: 2,
                    opacity: 1,
                    fillOpacity: 0.9
                });
                marker.bindPopup(
                    `<strong>${CivicLens.escapeHtml(p.id)}</strong><br>` +
                    `${CivicLens.escapeHtml(p.title)}<br>` +
                    `<small>${CivicLens.escapeHtml(p.area)} &bull; ${CivicLens.escapeHtml(p.status)}</small>`
                );
                marker.on("click", () => showMarkerDetail(p));
                marker.addTo(markersLayer);
            });
        }

        if (showHeatmap && typeof L.heatLayer === "function" && points.length > 0) {
            const heatPoints = points.map(p => [
                p.latitude,
                p.longitude,
                p.priority === "High" ? 1.0 : (p.priority === "Medium" ? 0.65 : 0.4)
            ]);
            heatLayer = L.heatLayer(heatPoints, { radius: 28, blur: 20, maxZoom: 15 }).addTo(map);
        }
    }

    function renderHotspots(hotspots) {
        const list = document.getElementById("hotspotsList");
        if (!list) return;
        if (!hotspots || hotspots.length === 0) {
            list.innerHTML = `<p class="gd-section-sub">No hotspot areas recorded yet.</p>`;
            return;
        }
        list.innerHTML = hotspots.slice(0, 6).map(h => `
            <div class="gd-hotspot-item" data-lat="${h.latitude}" data-lng="${h.longitude}">
                <div>
                    <strong>${CivicLens.escapeHtml(h.area)}</strong>
                    <small>Top: ${CivicLens.escapeHtml(h.topCategory)} &bull; ${CivicLens.escapeHtml(h.priority)} priority</small>
                </div>
                <span class="gd-hotspot-count">${h.count} issues</span>
            </div>
        `).join("");

        list.querySelectorAll(".gd-hotspot-item").forEach(item => {
            item.addEventListener("click", () => {
                const lat = Number(item.dataset.lat);
                const lng = Number(item.dataset.lng);
                if (map && !Number.isNaN(lat) && !Number.isNaN(lng)) {
                    map.setView([lat, lng], 14);
                }
            });
        });
    }

    function renderRecentComplaints() {
        const tbody = document.getElementById("recentComplaintsBody");
        const points = getFilteredPoints().slice(0, 12);
        if (points.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center">No complaints found for the selected filter.</td></tr>`;
            return;
        }
        tbody.innerHTML = points.map(c => {
            const statusClass = (c.status || "Pending").toLowerCase().replace(/\s+/g, "");
            const prioClass = (c.priority || "Medium").toLowerCase();
            const photoChip = c.images && c.images.length > 0
                ? `<span class="gd-photo-chip"><i class="fa-solid fa-camera"></i> Photo</span>`
                : "";
            return `
                <tr data-id="${CivicLens.escapeHtml(c.id)}">
                    <td><strong>${CivicLens.escapeHtml(c.id)}</strong>${photoChip}</td>
                    <td>${CivicLens.escapeHtml(c.category)}</td>
                    <td>${CivicLens.escapeHtml(c.area)} &mdash; ${CivicLens.escapeHtml(c.landmark)}</td>
                    <td>${CivicLens.escapeHtml(c.date)}</td>
                    <td><span class="priority ${prioClass}">${CivicLens.escapeHtml(c.priority)}</span></td>
                    <td><span class="status ${statusClass}">${CivicLens.escapeHtml(c.status)}</span></td>
                </tr>
            `;
        }).join("");

        tbody.querySelectorAll("tr[data-id]").forEach(row => {
            row.addEventListener("click", () => {
                const item = (overviewData.points || []).find(p => p.id === row.dataset.id);
                if (item) openDetailModal(item);
            });
        });
    }

    function openDetailModal(item) {
        const overlay = document.getElementById("gdDetailModal");
        document.getElementById("gdModalTitle").textContent = `${item.id} — ${item.title}`;
        const statusClass = (item.status || "Pending").toLowerCase().replace(/\s+/g, "");
        const photosHtml = item.images && item.images.length > 0
            ? `<div style="margin-top:12px;"><strong>Uploaded Photograph:</strong><br><img src="${CivicLens.escapeHtml(item.images[0].url)}" alt="Complaint photograph" style="max-width:100%;max-height:240px;border-radius:10px;margin-top:6px;border:1px solid var(--border);"></div>`
            : "";

        document.getElementById("gdModalBody").innerHTML = `
            <p><strong>Category:</strong> ${CivicLens.escapeHtml(item.category)}</p>
            <p><strong>Department:</strong> ${CivicLens.escapeHtml(item.department)}</p>
            <p><strong>Location:</strong> ${CivicLens.escapeHtml(item.area)} (${CivicLens.escapeHtml(item.landmark)})</p>
            <p><strong>Coordinates:</strong> ${Number(item.latitude).toFixed(5)}, ${Number(item.longitude).toFixed(5)} <small>(${CivicLens.escapeHtml(CivicLens.formatCoordSource(item.coordSource))})</small></p>
            <p><strong>Submitted On:</strong> ${CivicLens.escapeHtml(item.date)}</p>
            <p><strong>Priority:</strong> ${CivicLens.escapeHtml(item.priority)} &nbsp;|&nbsp; <strong>Status:</strong> <span class="status ${statusClass}">${CivicLens.escapeHtml(item.status)}</span></p>
            <p style="margin-top:8px;"><strong>Description:</strong> ${CivicLens.escapeHtml(item.description)}</p>
            <p style="margin-top:6px;"><strong>Officer Remarks:</strong> ${CivicLens.escapeHtml(item.officerRemarks || "None")}</p>
            ${photosHtml}
        `;
        overlay.classList.add("show");
    }

    function renderCharts(data) {
        if (typeof Chart === "undefined") return;
        Object.values(charts).forEach(ch => ch && ch.destroy());

        const catLabels = Object.keys(data.categoryBreakdown || {});
        const catValues = Object.values(data.categoryBreakdown || {});
        charts.category = new Chart(document.getElementById("categoryChart"), {
            type: "doughnut",
            data: {
                labels: catLabels,
                datasets: [{
                    data: catValues,
                    backgroundColor: ["#0F4C81", "#2563EB", "#16A34A", "#F59E0B", "#DC2626", "#7C3AED", "#0EA5E9"]
                }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
        });

        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        charts.monthly = new Chart(document.getElementById("monthlyChart"), {
            type: "line",
            data: {
                labels: months,
                datasets: [{
                    label: "Complaints",
                    data: data.monthlyCounts || new Array(12).fill(0),
                    borderColor: "#2563EB",
                    backgroundColor: "rgba(37, 99, 235, 0.14)",
                    fill: true,
                    tension: 0.35
                }]
            },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
        });

        const st = data.stats || {};
        charts.status = new Chart(document.getElementById("statusChart"), {
            type: "bar",
            data: {
                labels: ["Pending", "In Progress", "Resolved"],
                datasets: [{
                    label: "Complaints",
                    data: [st.pendingComplaints || 0, st.inProgressComplaints || 0, st.resolvedComplaints || 0],
                    backgroundColor: ["#F59E0B", "#2563EB", "#16A34A"],
                    borderRadius: 8
                }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
        });

        const deptLabels = Object.keys(data.departmentPerformance || {});
        const deptRates = Object.values(data.departmentPerformance || {});
        charts.dept = new Chart(document.getElementById("deptChart"), {
            type: "bar",
            data: {
                labels: deptLabels,
                datasets: [{
                    label: "Resolution Rate (%)",
                    data: deptRates,
                    backgroundColor: "#0F4C81",
                    borderRadius: 8
                }]
            },
            options: {
                indexAxis: "y",
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { x: { beginAtZero: true, max: 100 } }
            }
        });
    }

    function renderDepartments(departments) {
        const grid = document.getElementById("departmentsGrid");
        if (!departments || departments.length === 0) {
            grid.innerHTML = `<p class="gd-section-sub">No departments configured.</p>`;
            return;
        }
        grid.innerHTML = departments.map(d => `
            <div class="gd-dept-card">
                <div class="gd-dept-head">
                    <div class="gd-dept-icon"><i class="${CivicLens.escapeHtml(d.icon || "fa-solid fa-building")}"></i></div>
                    <div>
                        <h3>${CivicLens.escapeHtml(d.name)}</h3>
                        <small>Lead: ${CivicLens.escapeHtml(d.headOfficer || "Municipal Officer")}</small>
                    </div>
                </div>
                <p class="gd-dept-desc">${CivicLens.escapeHtml(d.description || "")}</p>
                <div class="gd-dept-metrics">
                    <div><strong>${d.assigned}</strong><span>Assigned</span></div>
                    <div><strong>${d.inProgress}</strong><span>In Progress</span></div>
                    <div><strong>${d.completed}</strong><span>Resolved</span></div>
                </div>
                <div class="gd-progress-wrap">
                    <div class="gd-progress-label">
                        <span>Resolution Progress</span>
                        <strong>${d.resolutionRate}%</strong>
                    </div>
                    <div class="gd-progress-bar">
                        <div class="gd-progress-fill" style="width:${d.resolutionRate}%"></div>
                    </div>
                </div>
            </div>
        `).join("");
    }

    async function loadOverview() {
        try {
            const resp = await fetch("/api/overview");
            const data = await resp.json();
            if (!resp.ok || !data.ok) {
                throw new Error(data.error || "Unable to load project overview.");
            }
            overviewData = data;
            renderStats(data.stats || {});
            renderCategories(data.categoryBreakdown || {});
            renderMapLayers();
            renderHotspots(data.hotspots || []);
            renderRecentComplaints();
            renderCharts(data);
            renderDepartments(data.departments || []);

            const now = new Date();
            document.getElementById("lastUpdatedLabel").textContent = `Last synced: ${now.toLocaleTimeString()}`;
        } catch (err) {
            if (typeof CivicLens.showToast === "function") {
                CivicLens.showToast(err.message || "Failed to load overview.", "error");
            }
        }
    }

    // Wire UI controls
    document.getElementById("clearCategoryFilterBtn").addEventListener("click", () => {
        selectedCategory = null;
        renderCategories(overviewData ? overviewData.categoryBreakdown || {} : {});
        renderMapLayers();
        renderRecentComplaints();
    });

    const markersBtn = document.getElementById("toggleMarkersBtn");
    const heatBtn = document.getElementById("toggleHeatmapBtn");
    markersBtn.addEventListener("click", () => {
        showMarkers = !showMarkers;
        markersBtn.classList.toggle("active", showMarkers);
        renderMapLayers();
    });
    heatBtn.addEventListener("click", () => {
        showHeatmap = !showHeatmap;
        heatBtn.classList.toggle("active", showHeatmap);
        renderMapLayers();
    });

    document.getElementById("refreshOverviewBtn").addEventListener("click", loadOverview);

    const modalOverlay = document.getElementById("gdDetailModal");
    document.getElementById("gdModalClose").onclick = () => modalOverlay.classList.remove("show");
    document.getElementById("gdModalDone").onclick = () => modalOverlay.classList.remove("show");
    modalOverlay.onclick = (e) => { if (e.target === modalOverlay) modalOverlay.classList.remove("show"); };

    initMap();
    await loadOverview();
});
