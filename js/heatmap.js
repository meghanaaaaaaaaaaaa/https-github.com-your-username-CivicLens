/*=====================================================
        CIVICLENS HEATMAP
        heatmap.js (Flask API Connected)
=====================================================*/

document.addEventListener("DOMContentLoaded", async () => {
    const session = CivicLens.requireAuth("officer");
    if (!session) return;

    let map = null;
    let heatLayer = null;
    let markerLayer = null;
    const markersById = {};
    let areasInitialized = false;

    const categoryFilter = document.getElementById("categoryFilter");
    const priorityFilter = document.getElementById("priorityFilter");
    const areaFilter = document.getElementById("areaFilter");
    const dateFilter = document.getElementById("dateFilter");

    function initMap() {
        if (typeof L === "undefined") {
            const mapEl = document.getElementById("heatmap");
            if (mapEl) {
                mapEl.innerHTML = `<div class="empty-message" style="padding:80px 20px;">Leaflet map library could not be loaded. Check network connection.</div>`;
            }
            return;
        }

        map = L.map("heatmap", { zoomControl: true }).setView([17.4250, 78.4400], 11);

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: "&copy; OpenStreetMap contributors",
            maxZoom: 19
        }).addTo(map);

        markerLayer = L.layerGroup().addTo(map);
    }

    function populateFilterOptions(points) {
        if (!areasInitialized) {
            categoryFilter.innerHTML = `<option value="all">All Categories</option>`;
            CivicLens.CATEGORIES.forEach(cat => {
                const opt = document.createElement("option");
                opt.value = cat;
                opt.textContent = cat;
                categoryFilter.appendChild(opt);
            });

            const areas = new Set(Object.keys(CivicLens.HYDERABAD_AREAS));
            points.forEach(p => { if (p.area) areas.add(p.area); });
            areaFilter.innerHTML = `<option value="all">Entire City</option>`;
            Array.from(areas).sort().forEach(area => {
                const opt = document.createElement("option");
                opt.value = area;
                opt.textContent = area;
                areaFilter.appendChild(opt);
            });
            areasInitialized = true;
        }
    }

    function getWeight(priority) {
        switch (priority) {
            case "High": return 1.0;
            case "Medium": return 0.7;
            case "Low": return 0.4;
            default: return 0.5;
        }
    }

    function getColor(priority) {
        switch (priority) {
            case "High": return "#ef4444";
            case "Medium": return "#f59e0b";
            case "Low": return "#22c55e";
            default: return "#1976d2";
        }
    }

    function renderHeatmap(data) {
        if (!map || !markerLayer) return;

        if (heatLayer) {
            map.removeLayer(heatLayer);
            heatLayer = null;
        }
        markerLayer.clearLayers();
        Object.keys(markersById).forEach(k => delete markersById[k]);

        if (data.length === 0) return;

        const heatPoints = [];

        data.forEach(item => {
            heatPoints.push([item.latitude, item.longitude, getWeight(item.priority)]);

            const marker = L.circleMarker([item.latitude, item.longitude], {
                radius: item.priority === "High" ? 10 : 8,
                color: "#ffffff",
                weight: 2,
                fillColor: getColor(item.priority),
                fillOpacity: 0.95
            });

            const imgUrl = CivicLens.getComplaintImageUrl(item);
            const coordLabel = CivicLens.formatCoordSource(item.coordSource);
            marker.bindPopup(`
                <div style="min-width:230px;max-width:270px;font-family:'Poppins',sans-serif;line-height:1.5;">
                    <div style="font-weight:700;color:#0F4C81;font-size:14px;margin-bottom:4px;">${CivicLens.escapeHtml(item.id)}</div>
                    <div style="font-weight:600;margin-bottom:6px;">${CivicLens.escapeHtml(item.title)}</div>
                    ${imgUrl ? `<img src="${imgUrl}" alt="Complaint photo" style="width:100%;max-height:130px;object-fit:cover;border-radius:8px;margin-bottom:8px;border:1px solid #e2e8f0;">` : ""}
                    <div><b>Category:</b> ${CivicLens.escapeHtml(item.category)}</div>
                    <div><b>Location:</b> ${CivicLens.escapeHtml(item.area)} (${CivicLens.escapeHtml(item.landmark)})</div>
                    <div><b>Coordinates:</b> ${Number(item.latitude).toFixed(4)}, ${Number(item.longitude).toFixed(4)} <small style="color:#64748B;">(${CivicLens.escapeHtml(coordLabel)})</small></div>
                    <div><b>Priority:</b> ${CivicLens.escapeHtml(item.priority)}</div>
                    <div><b>Status:</b> ${CivicLens.escapeHtml(item.status)}</div>
                    <div style="margin-top:6px;color:#475569;font-size:12px;">${CivicLens.escapeHtml(item.description)}</div>
                    <div style="margin-top:8px;">
                        <a href="complaints.html" onclick="localStorage.setItem('${CivicLens.KEYS.SELECTED_COMPLAINT}','${CivicLens.escapeHtml(item.id)}')" style="color:#2563EB;font-weight:600;font-size:12px;">Manage Complaint &rarr;</a>
                    </div>
                </div>
            `);

            markerLayer.addLayer(marker);
            markersById[item.id] = marker;
        });

        if (typeof L.heatLayer === "function") {
            heatLayer = L.heatLayer(heatPoints, {
                radius: 34,
                blur: 24,
                maxZoom: 17,
                minOpacity: 0.45,
                gradient: { 0.3: "#30c94d", 0.65: "#ff7a00", 1.0: "#ff0000" }
            }).addTo(map);
        }
    }

    function fitToMarkers(data) {
        if (!map || data.length === 0) return;
        const bounds = data.map(item => [item.latitude, item.longitude]);
        map.fitBounds(bounds, { padding: [45, 45], maxZoom: 14 });
    }

    function updateStatistics(data) {
        const today = CivicLens.getTodayISO();
        const uniqueAreas = new Set(data.map(item => item.area));
        const highCount = data.filter(item => item.priority === "High").length;
        const todayReports = data.filter(item => item.date === today).length;
        const resolved = data.filter(item => item.status === "Resolved").length;
        const rate = data.length === 0 ? 0 : Math.round((resolved / data.length) * 100);

        document.getElementById("hotspotsCount").textContent = uniqueAreas.size;
        document.getElementById("criticalZones").textContent = highCount;
        document.getElementById("reportsToday").textContent = todayReports;
        document.getElementById("resolvedToday").textContent = resolved;

        document.getElementById("summaryTotal").textContent = data.length;
        document.getElementById("summaryResolved").textContent = rate + "%";
        document.getElementById("summaryHotspots").textContent = new Set(
            data.filter(d => d.priority === "High").map(d => d.area)
        ).size;
        document.getElementById("summaryPrediction").textContent = rate + "%";
    }

    function updateHotspotTable(hotspots) {
        const table = document.getElementById("hotspotTable");
        if (!table) return;

        if (!hotspots || hotspots.length === 0) {
            table.innerHTML = `
                <tr>
                    <td colspan="4" style="text-align:center;padding:30px;">No complaint data available for selected filters.</td>
                </tr>
            `;
            return;
        }

        table.innerHTML = hotspots.map(row => `
            <tr style="cursor:pointer;" data-area="${CivicLens.escapeHtml(row.area)}" title="Filter map to ${CivicLens.escapeHtml(row.area)}">
                <td><strong>${CivicLens.escapeHtml(row.area)}</strong></td>
                <td>${CivicLens.escapeHtml(row.topCategory)}</td>
                <td>${row.count}</td>
                <td>
                    <span class="priority ${row.priority.toLowerCase()}">
                        ${CivicLens.escapeHtml(row.priority)}
                    </span>
                </td>
            </tr>
        `).join("");

        table.querySelectorAll("tr[data-area]").forEach(tr => {
            tr.addEventListener("click", () => {
                areaFilter.value = tr.dataset.area;
                fetchAndRenderHeatmap();
            });
        });
    }

    function updateInsightsAndRecommendations(data, hotspots) {
        const insightEl = document.getElementById("aiInsightContainer");
        const recEl = document.getElementById("recommendationList");

        if (data.length === 0) {
            if (insightEl) {
                insightEl.innerHTML = `<div class="prediction-box"><h4>No Matching Data</h4><p>Adjust or reset filters to inspect Hyderabad hotspots.</p></div>`;
            }
            if (recEl) {
                recEl.innerHTML = `<li><i class="fa-solid fa-circle-info"></i><span>No recommendations for empty filter selection.</span></li>`;
            }
            return;
        }

        const topHotspot = hotspots[0] || { area: data[0].area, count: 1, topCategory: data[0].category };
        const catCounts = {};
        data.forEach(item => { catCounts[item.category] = (catCounts[item.category] || 0) + 1; });
        const topCat = Object.entries(catCounts).sort((a, b) => b[1] - a[1])[0];
        const openHigh = data.filter(d => d.priority === "High" && d.status !== "Resolved").length;

        if (insightEl) {
            insightEl.innerHTML = `
                <div class="insight-card high">
                    <i class="fa-solid fa-fire"></i>
                    <div>
                        <h4>Primary Hotspot: ${CivicLens.escapeHtml(topHotspot.area)}</h4>
                        <p>${topHotspot.count} complaint(s) recorded in ${CivicLens.escapeHtml(topHotspot.area)}.</p>
                    </div>
                </div>
                <div class="insight-card warning">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                    <div>
                        <h4>Open High-Priority Zones</h4>
                        <p>${openHigh} high-priority report(s) currently require immediate action.</p>
                    </div>
                </div>
                <div class="insight-card success">
                    <i class="fa-solid fa-layer-group"></i>
                    <div>
                        <h4>Dominant Category</h4>
                        <p>${CivicLens.escapeHtml(topCat[0])} accounts for ${topCat[1]} report(s) in this view.</p>
                    </div>
                </div>
                <div class="prediction-box">
                    <h4>Operational Hotspot Summary</h4>
                    <p>Live SQLite spatial analysis shows highest cluster density in <strong>${CivicLens.escapeHtml(topHotspot.area)}</strong> (${CivicLens.escapeHtml(topHotspot.topCategory)}).</p>
                </div>
            `;
        }

        if (recEl) {
            recEl.innerHTML = `
                <li>
                    <i class="fa-solid fa-circle-check"></i>
                    <span>Dispatch mobile inspection crew to <strong>${CivicLens.escapeHtml(topHotspot.area)}</strong> for ${CivicLens.escapeHtml(topCat[0])} resolution.</span>
                </li>
                <li>
                    <i class="fa-solid fa-circle-check"></i>
                    <span>Prioritize ${openHigh} high-severity pin(s) marked in red on the Hyderabad map.</span>
                </li>
                <li>
                    <i class="fa-solid fa-circle-check"></i>
                    <span>Cross-verify nearby submissions in ${CivicLens.escapeHtml(topHotspot.area)} for duplicate consolidation.</span>
                </li>
            `;
        }
    }

    async function fetchAndRenderHeatmap(showToastMsg = false) {
        const params = new URLSearchParams();
        if (categoryFilter.value && categoryFilter.value !== "all") params.set("category", categoryFilter.value);
        if (priorityFilter.value && priorityFilter.value !== "all") params.set("priority", priorityFilter.value);
        if (areaFilter.value && areaFilter.value !== "all") params.set("area", areaFilter.value);
        if (dateFilter.value) params.set("date", dateFilter.value);

        try {
            const qs = params.toString();
            const res = await CivicLens.apiFetch(`/api/heatmap${qs ? `?${qs}` : ""}`);
            const points = res.points || [];
            const hotspots = res.hotspots || [];

            populateFilterOptions(points);
            renderHeatmap(points);
            updateStatistics(points);
            updateHotspotTable(hotspots);
            updateInsightsAndRecommendations(points, hotspots);
            fitToMarkers(points);

            const selectedId = localStorage.getItem(CivicLens.KEYS.SELECTED_COMPLAINT);
            if (selectedId && markersById[selectedId] && map) {
                localStorage.removeItem(CivicLens.KEYS.SELECTED_COMPLAINT);
                const marker = markersById[selectedId];
                map.setView(marker.getLatLng(), 15);
                marker.openPopup();
            }

            if (showToastMsg) {
                CivicLens.showToast("Heatmap updated from database.", "info");
            }
        } catch (err) {
            CivicLens.showToast(err.message || "Failed to load heatmap data.", "error");
        }
    }

    document.getElementById("applyFilters").addEventListener("click", () => fetchAndRenderHeatmap(true));
    document.getElementById("resetFilters").addEventListener("click", () => {
        categoryFilter.value = "all";
        priorityFilter.value = "all";
        areaFilter.value = "all";
        dateFilter.value = "";
        fetchAndRenderHeatmap(true);
    });
    categoryFilter.addEventListener("change", () => fetchAndRenderHeatmap(false));
    priorityFilter.addEventListener("change", () => fetchAndRenderHeatmap(false));
    areaFilter.addEventListener("change", () => fetchAndRenderHeatmap(false));
    dateFilter.addEventListener("change", () => fetchAndRenderHeatmap(false));

    const fullscreenBtn = document.getElementById("fullscreenMap");
    if (fullscreenBtn) {
        fullscreenBtn.addEventListener("click", () => {
            const container = document.querySelector(".map-card");
            if (!document.fullscreenElement) {
                container.requestFullscreen?.();
            } else {
                document.exitFullscreen?.();
            }
        });
    }

    document.addEventListener("fullscreenchange", () => {
        setTimeout(() => { if (map) map.invalidateSize(); }, 300);
    });

    window.addEventListener("resize", () => {
        if (map) map.invalidateSize();
    });

    initMap();
    await fetchAndRenderHeatmap(false);
});
