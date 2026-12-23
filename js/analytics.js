/*====================================================
        CIVICLENS ANALYTICS
        analytics.js (Flask SQLite API Connected)
====================================================*/

document.addEventListener("DOMContentLoaded", async () => {
    const session = CivicLens.requireAuth("officer");
    if (!session) return;

    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    const categoryFilter = document.getElementById("categoryFilter");
    const areaFilter = document.getElementById("areaFilter");
    const yearFilter = document.getElementById("yearFilter");

    let trendChart = null;
    let categoryChart = null;
    let departmentChart = null;

    function initCharts() {
        if (typeof Chart === "undefined") return;

        const trendCtx = document.getElementById("trendChart").getContext("2d");
        trendChart = new Chart(trendCtx, {
            type: "line",
            data: {
                labels: MONTHS,
                datasets: [{
                    label: "Complaints",
                    data: new Array(12).fill(0),
                    borderColor: "#2563EB",
                    backgroundColor: "rgba(37,99,235,.15)",
                    borderWidth: 3,
                    pointRadius: 5,
                    pointHoverRadius: 7,
                    fill: true,
                    tension: 0.35
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }
            }
        });

        const categoryCtx = document.getElementById("categoryChart").getContext("2d");
        categoryChart = new Chart(categoryCtx, {
            type: "doughnut",
            data: {
                labels: [],
                datasets: [{
                    data: [],
                    backgroundColor: [
                        "#2563EB", "#42A5F5", "#26C6DA", "#66BB6A",
                        "#FFA726", "#AB47BC", "#EF5350", "#78909C"
                    ],
                    borderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: "bottom" } }
            }
        });

        const departmentCtx = document.getElementById("departmentChart").getContext("2d");
        departmentChart = new Chart(departmentCtx, {
            type: "bar",
            data: {
                labels: [],
                datasets: [{
                    label: "Resolution Rate (%)",
                    data: [],
                    backgroundColor: [
                        "#2563EB", "#42A5F5", "#26C6DA", "#66BB6A", "#FFA726", "#AB47BC"
                    ],
                    borderRadius: 10
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true, max: 100 } }
            }
        });
    }

    async function applyAnalyticsFilters(showToastMsg = false) {
        const category = categoryFilter.value;
        const area = areaFilter.value;
        const year = yearFilter.value;

        const params = new URLSearchParams();
        if (category && category !== "All") params.set("category", category);
        if (area && area !== "Entire City") params.set("area", area);
        if (year) params.set("year", year);

        try {
            const qs = params.toString();
            const data = await CivicLens.apiFetch(`/api/analytics${qs ? `?${qs}` : ""}`);

            const total = data.totalComplaints || 0;
            const resolved = data.resolvedCases || 0;
            const pending = data.pendingCases || 0;
            const resolutionPct = total > 0 ? Math.round((resolved / total) * 100) : 0;

            document.getElementById("totalComplaints").textContent = total.toLocaleString("en-IN");
            document.getElementById("resolvedCases").textContent = resolved.toLocaleString("en-IN");
            document.getElementById("pendingCases").textContent = pending.toLocaleString("en-IN");
            document.getElementById("aiAccuracy").textContent = total > 0 ? `${resolutionPct}%` : "0%";

            const catBreakdown = data.categoryBreakdown || {};
            const catLabels = Object.keys(catBreakdown);
            const catValues = Object.values(catBreakdown);

            const deptPerf = data.departmentPerformance || {};
            const deptLabels = Object.keys(deptPerf).map(d =>
                d.replace("Roads & Infrastructure", "Roads").replace("Traffic Management", "Traffic")
            );
            const deptRates = Object.values(deptPerf);

            if (trendChart) {
                trendChart.data.labels = MONTHS;
                trendChart.data.datasets[0].data = data.monthlyCounts || new Array(12).fill(0);
                trendChart.update();
            }
            if (categoryChart) {
                categoryChart.data.labels = catLabels;
                categoryChart.data.datasets[0].data = catValues;
                categoryChart.update();
            }
            if (departmentChart) {
                departmentChart.data.labels = deptLabels;
                departmentChart.data.datasets[0].data = deptRates;
                departmentChart.update();
            }

            const topAreas = data.topAreas || [];
            const areaTable = document.getElementById("areaTable");
            if (topAreas.length === 0) {
                areaTable.innerHTML = `<tr><td colspan="3" style="text-align:center;padding:24px;">No complaints recorded in database for selected filters.</td></tr>`;
            } else {
                areaTable.innerHTML = topAreas.map(item => `
                    <tr>
                        <td>${CivicLens.escapeHtml(item.area)}</td>
                        <td>${item.complaints}</td>
                        <td><span class="priority ${item.priority.toLowerCase()}">${CivicLens.escapeHtml(item.priority)}</span></td>
                    </tr>
                `).join("");
            }

            const sortedCats = Object.entries(catBreakdown).sort((a, b) => b[1] - a[1]);
            const topCat = sortedCats[0];
            const topArea = topAreas[0];

            const predEl = document.getElementById("predictionContent");
            if (predEl) {
                predEl.innerHTML = total === 0
                    ? `<div class="prediction-item"><h4>No Database Records</h4><p>No complaints exist in SQLite for ${CivicLens.escapeHtml(year)} under current filters.</p></div>`
                    : `
                        <div class="prediction-item">
                            <h4>${CivicLens.escapeHtml(topCat[0])} Volume (Heuristic Outlook)</h4>
                            <p>Database shows <strong>${topCat[1]}</strong> ${CivicLens.escapeHtml(topCat[0])} ticket(s) in ${CivicLens.escapeHtml(year)} — highest among active categories.</p>
                        </div>
                        <div class="prediction-item">
                            <h4>Focus Area: ${CivicLens.escapeHtml(topArea ? topArea.area : area)}</h4>
                            <p>Highest density observed in <strong>${CivicLens.escapeHtml(topArea ? topArea.area : area)}</strong> (${topArea ? topArea.complaints : total} report(s)).</p>
                        </div>
                        <div class="prediction-item">
                            <h4>Resolution Outlook</h4>
                            <p>Current database completion rate is <strong>${resolutionPct}%</strong> across ${total} matching record(s). <em>(Rule-based summary — no live ML model)</em></p>
                        </div>
                    `;
            }

            const summaryEl = document.getElementById("aiSummaryList");
            if (summaryEl) {
                summaryEl.innerHTML = `
                    <li><i class="fa-solid fa-circle-check"></i><span><strong>${resolutionPct}%</strong> of ${total} database complaint(s) in ${CivicLens.escapeHtml(year)} are resolved.</span></li>
                    <li><i class="fa-solid fa-circle-check"></i><span>${topCat ? `${CivicLens.escapeHtml(topCat[0])} is the top category (${topCat[1]} reports).` : "No dominant category in selection."}</span></li>
                    <li><i class="fa-solid fa-circle-check"></i><span>${topArea ? `${CivicLens.escapeHtml(topArea.area)} leads volume with ${topArea.complaints} complaint(s).` : "No area hotspot detected."}</span></li>
                    <li><i class="fa-solid fa-database" style="color:#2563EB;"></i><span>All metrics above are queried live from SQLite (<code>civiclens.db</code>).</span></li>
                `;
            }

            const recEl = document.getElementById("recommendedActionsList");
            if (recEl) {
                const focusAreaText = topArea ? topArea.area : "priority wards";
                const focusCatText = topCat ? topCat[0] : "civic maintenance";
                recEl.innerHTML = `
                    <div class="recommendation-item">
                        <i class="fa-solid fa-road"></i>
                        <div>
                            <h4>Target ${CivicLens.escapeHtml(focusCatText)}</h4>
                            <p>Allocate field teams to handle ${CivicLens.escapeHtml(focusCatText)} tickets in ${CivicLens.escapeHtml(focusAreaText)}.</p>
                        </div>
                    </div>
                    <div class="recommendation-item">
                        <i class="fa-solid fa-clock"></i>
                        <div>
                            <h4>Clear ${pending} Pending Tickets</h4>
                            <p>Review open tickets in ${CivicLens.escapeHtml(year)} filter scope to raise resolution rate above ${resolutionPct}%.</p>
                        </div>
                    </div>
                    <div class="recommendation-item">
                        <i class="fa-solid fa-map-location-dot"></i>
                        <div>
                            <h4>Cross-Check Hotspot Map</h4>
                            <p>Inspect spatial clusters around ${CivicLens.escapeHtml(focusAreaText)} on the <a href="heatmap.html" style="color:#2563EB;font-weight:600;">Heatmap Dashboard</a>.</p>
                        </div>
                    </div>
                `;
            }

            if (showToastMsg) {
                CivicLens.showToast(`Analytics refreshed from SQLite (${year} • ${category} • ${area}).`, "info");
            }
        } catch (err) {
            CivicLens.showToast(err.message || "Failed to load analytics data.", "error");
        }
    }

    document.getElementById("applyAnalytics").addEventListener("click", () => applyAnalyticsFilters(true));
    categoryFilter.addEventListener("change", () => applyAnalyticsFilters(false));
    areaFilter.addEventListener("change", () => applyAnalyticsFilters(false));
    yearFilter.addEventListener("change", () => applyAnalyticsFilters(false));

    window.addEventListener("resize", () => {
        if (trendChart) trendChart.resize();
        if (categoryChart) categoryChart.resize();
        if (departmentChart) departmentChart.resize();
    });

    initCharts();
    await applyAnalyticsFilters(false);
});
