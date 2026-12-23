/*====================================================
            CIVICLENS CITIZEN COMPLAINT SUBMISSION
            submit-complaint.js (Flask API Connected)
====================================================*/

document.addEventListener("DOMContentLoaded", () => {
    const session = CivicLens.requireAuth("citizen");
    if (!session) return;

    const form = document.getElementById("complaintForm");
    const categoryEl = document.getElementById("complaintCategory");
    const dateEl = document.getElementById("complaintDate");
    const titleEl = document.getElementById("complaintTitle");
    const locationEl = document.getElementById("complaintLocation");
    const landmarkEl = document.getElementById("complaintLandmark");
    const descEl = document.getElementById("complaintDescription");
    const dropzone = document.getElementById("uploadDropzone");
    const fileInput = document.getElementById("complaintImage");
    const previewWrap = document.getElementById("imagePreviewWrap");
    const previewImg = document.getElementById("imagePreview");
    const removeImgBtn = document.getElementById("removeImageBtn");
    const cancelBtn = document.getElementById("cancelComplaintBtn");
    const submitBtn = document.getElementById("submitComplaintBtn");

    let selectedFile = null;
    let skipDuplicateCheck = false;
    let selectedLat = null;
    let selectedLng = null;
    let coordSource = "approx";
    let submitMap = null;
    let locationMarker = null;

    const useGpsBtn = document.getElementById("useGpsBtn");
    const clearGpsBtn = document.getElementById("clearGpsBtn");
    const coordStatusBadge = document.getElementById("coordStatusBadge");
    const coordReadout = document.getElementById("coordReadout");

    function resetSubmitButton() {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `<i class="fa-solid fa-paper-plane"></i> Submit Complaint`;
    }

    function removeDuplicateWarning() {
        const old = document.getElementById("duplicateWarning");
        if (old) old.remove();
    }

    function showDuplicateWarning(matches) {
        removeDuplicateWarning();
        const box = document.createElement("div");
        box.id = "duplicateWarning";
        box.style.cssText = "background:#FFFBEB;border:1px solid var(--warning);border-radius:12px;padding:16px;margin:16px 0;";

        const heading = document.createElement("strong");
        heading.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> A similar complaint is already open`;
        box.appendChild(heading);

        const intro = document.createElement("p");
        intro.style.cssText = "margin:8px 0;color:var(--text-light);";
        intro.textContent = "Reporting the same problem again can slow down the fix. Check these first:";
        box.appendChild(intro);

        const list = document.createElement("ul");
        list.style.cssText = "margin:0 0 12px 18px;";
        matches.forEach(m => {
            const li = document.createElement("li");
            li.textContent = `${m.id} - ${m.title} (${m.status}, ${m.landmark}, ${m.date})`;
            list.appendChild(li);
        });
        box.appendChild(list);

        const anyway = document.createElement("button");
        anyway.type = "button";
        anyway.className = "cl-btn cl-btn-primary";
        anyway.textContent = "Submit anyway";
        anyway.addEventListener("click", () => {
            skipDuplicateCheck = true;
            form.requestSubmit();
        });

        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "cl-btn cl-btn-secondary";
        cancel.style.marginLeft = "8px";
        cancel.textContent = "Cancel, I'll review";
        cancel.addEventListener("click", removeDuplicateWarning);

        box.appendChild(anyway);
        box.appendChild(cancel);
        submitBtn.parentElement.insertBefore(box, submitBtn);
    }

    dateEl.value = CivicLens.getTodayISO();

    Object.keys(CivicLens.HYDERABAD_AREAS).forEach(area => {
        const opt = document.createElement("option");
        opt.value = area;
        opt.textContent = area;
        locationEl.appendChild(opt);
    });

    if (session.user && session.user.area && CivicLens.HYDERABAD_AREAS[session.user.area]) {
        locationEl.value = session.user.area;
    }

    function getAreaLatLng(areaName) {
        const entry = CivicLens.HYDERABAD_AREAS[areaName];
        if (entry && typeof entry.lat === "number" && typeof entry.lng === "number") {
            return [entry.lat, entry.lng];
        }
        return [17.3850, 78.4867];
    }

    function updateCoordUI() {
        if (!coordStatusBadge || !coordReadout) return;
        if (selectedLat != null && selectedLng != null) {
            const label = coordSource === "gps" ? "Actual GPS Coordinates" : "Selected Map Pin";
            coordStatusBadge.textContent = label;
            coordStatusBadge.style.background = coordSource === "gps" ? "rgba(22,163,74,0.12)" : "rgba(37,99,235,0.12)";
            coordStatusBadge.style.color = coordSource === "gps" ? "#15803D" : "#1D4ED8";
            coordReadout.textContent = `${selectedLat.toFixed(5)}, ${selectedLng.toFixed(5)}`;
            if (clearGpsBtn) clearGpsBtn.style.display = "inline-flex";
        } else {
            coordStatusBadge.textContent = "Approximate Area Estimate";
            coordStatusBadge.style.background = "rgba(15,76,129,0.08)";
            coordStatusBadge.style.color = "var(--primary)";
            const base = getAreaLatLng(locationEl.value);
            coordReadout.textContent = `~${base[0].toFixed(4)}, ${base[1].toFixed(4)} (${locationEl.value || "Hyderabad"})`;
            if (clearGpsBtn) clearGpsBtn.style.display = "none";
        }
    }

    function setMapPin(lat, lng, source) {
        selectedLat = Number(lat);
        selectedLng = Number(lng);
        coordSource = source;
        if (submitMap) {
            if (!locationMarker) {
                locationMarker = L.marker([selectedLat, selectedLng], { draggable: true }).addTo(submitMap);
                locationMarker.on("dragend", () => {
                    const pos = locationMarker.getLatLng();
                    setMapPin(pos.lat, pos.lng, "map");
                });
            } else {
                locationMarker.setLatLng([selectedLat, selectedLng]);
            }
            submitMap.setView([selectedLat, selectedLng], Math.max(submitMap.getZoom(), 15));
        }
        updateCoordUI();
    }

    function initSubmitMap() {
        const mapEl = document.getElementById("submitMap");
        if (!mapEl || typeof L === "undefined") return;
        const base = getAreaLatLng(locationEl.value);
        submitMap = L.map("submitMap").setView(base, 13);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: "&copy; OpenStreetMap contributors",
            maxZoom: 19
        }).addTo(submitMap);
        submitMap.on("click", (e) => {
            setMapPin(e.latlng.lat, e.latlng.lng, "map");
        });
    }

    if (useGpsBtn) {
        useGpsBtn.addEventListener("click", () => {
            if (!navigator.geolocation) {
                CivicLens.showToast("Geolocation is not supported by your browser. Click the map to place a pin.", "error");
                return;
            }
            useGpsBtn.disabled = true;
            useGpsBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Detecting GPS...`;
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    setMapPin(pos.coords.latitude, pos.coords.longitude, "gps");
                    CivicLens.showToast("Actual GPS location captured!", "success");
                    useGpsBtn.disabled = false;
                    useGpsBtn.innerHTML = `<i class="fa-solid fa-location-crosshairs"></i> Use My Current Location`;
                },
                (err) => {
                    const msg = err.code === 1
                        ? "GPS permission denied. You can click on the map or use the area fallback."
                        : "Unable to detect GPS location. Click on the map or use the area fallback.";
                    CivicLens.showToast(msg, "info");
                    useGpsBtn.disabled = false;
                    useGpsBtn.innerHTML = `<i class="fa-solid fa-location-crosshairs"></i> Use My Current Location`;
                },
                { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
            );
        });
    }

    if (clearGpsBtn) {
        clearGpsBtn.addEventListener("click", () => {
            selectedLat = null;
            selectedLng = null;
            coordSource = "approx";
            if (submitMap && locationMarker) {
                submitMap.removeLayer(locationMarker);
                locationMarker = null;
            }
            const base = getAreaLatLng(locationEl.value);
            if (submitMap) submitMap.setView(base, 13);
            updateCoordUI();
        });
    }

    locationEl.addEventListener("change", () => {
        if (selectedLat == null && submitMap) {
            const base = getAreaLatLng(locationEl.value);
            submitMap.setView(base, 13);
        }
        updateCoordUI();
    });

    initSubmitMap();
    updateCoordUI();

    function handleFile(file) {
        if (!file) return;
        const validTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
        if (!validTypes.includes(file.type)) {
            CivicLens.showToast("Invalid file type. Please upload JPG, PNG, WebP, or GIF.", "error");
            fileInput.value = "";
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            CivicLens.showToast("Image exceeds 5 MB limit. Please choose a smaller file.", "error");
            fileInput.value = "";
            return;
        }
        selectedFile = file;
        const reader = new FileReader();
        reader.onload = (e) => {
            previewImg.src = e.target.result;
            previewWrap.classList.add("show");
        };
        reader.readAsDataURL(file);
    }

    dropzone.addEventListener("click", () => fileInput.click());
    dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropzone.style.borderColor = "#2563EB";
    });
    dropzone.addEventListener("dragleave", () => {
        dropzone.style.borderColor = "";
    });
    dropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropzone.style.borderColor = "";
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            handleFile(e.dataTransfer.files[0]);
        }
    });

    fileInput.addEventListener("change", () => {
        if (fileInput.files && fileInput.files[0]) {
            handleFile(fileInput.files[0]);
        }
    });

    removeImgBtn.addEventListener("click", () => {
        selectedFile = null;
        fileInput.value = "";
        previewImg.removeAttribute("src");
        previewWrap.classList.remove("show");
    });

    cancelBtn.addEventListener("click", () => {
        window.location.href = "user-dashboard.html";
    });

    form.addEventListener("submit", async (e) => {
        e.preventDefault();

        const category = categoryEl.value.trim();
        const title = titleEl.value.trim();
        const description = descEl.value.trim();
        const area = locationEl.value.trim();
        const landmark = landmarkEl.value.trim();
        const date = dateEl.value;

        if (!category) {
            CivicLens.showToast("Please select a complaint category.", "error");
            categoryEl.focus();
            return;
        }
        if (title.length < 5) {
            CivicLens.showToast("Please enter a complaint title (at least 5 characters).", "error");
            titleEl.focus();
            return;
        }
        if (!area) {
            CivicLens.showToast("Please select a location/area.", "error");
            locationEl.focus();
            return;
        }
        if (!landmark) {
            CivicLens.showToast("Please provide a nearby landmark.", "error");
            landmarkEl.focus();
            return;
        }
        if (description.length < 10) {
            CivicLens.showToast("Please enter a detailed complaint description (at least 10 characters).", "error");
            descEl.focus();
            return;
        }
        if (!date) {
            CivicLens.showToast("Please select the complaint date.", "error");
            dateEl.focus();
            return;
        }

        submitBtn.disabled = true;
        submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Checking...`;

        // Ask the server whether a similar open complaint already exists.
        // If the check itself fails we still allow the submission.
        if (!skipDuplicateCheck) {
            try {
                const similar = await CivicLens.checkDuplicates({
                    category,
                    title,
                    description,
                    area,
                    landmark,
                    latitude: selectedLat,
                    longitude: selectedLng
                });
                if (similar.length) {
                    showDuplicateWarning(similar);
                    resetSubmitButton();
                    return;
                }
            } catch (err) {
                console.warn("Duplicate check failed, submitting anyway:", err);
            }
        }
        skipDuplicateCheck = false;
        removeDuplicateWarning();

        submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Submitting...`;

        try {
            const created = await CivicLens.addComplaint({
                category,
                title,
                description,
                area,
                landmark,
                date,
                latitude: selectedLat,
                longitude: selectedLng,
                coordSource,
                imageFile: selectedFile
            });

            CivicLens.showToast(`Complaint ${created.id} submitted successfully!`, "success");
            setTimeout(() => {
                window.location.href = "my-complaints.html";
            }, 500);
        } catch (err) {
            CivicLens.showToast(err.message || "Failed to submit complaint.", "error");
            resetSubmitButton();
        }
    });
});
