/*====================================================
            CIVICLENS CITIZEN PROFILE
            citizen-profile.js (Flask API Connected)
====================================================*/

document.addEventListener("DOMContentLoaded", async () => {
    const session = CivicLens.requireAuth("citizen");
    if (!session) return;

    let currentProfile = session.user;

    async function renderProfile() {
        try {
            const [profile, complaints] = await Promise.all([
                CivicLens.getProfile("citizen"),
                CivicLens.getComplaints()
            ]);
            currentProfile = profile;

            document.getElementById("citName").textContent = profile.name || "-";
            document.getElementById("citEmail").textContent = profile.email || "-";
            document.getElementById("citPhone").textContent = profile.phone || "-";
            document.getElementById("citArea").textContent = profile.area || "-";
            document.getElementById("citCity").textContent = profile.city || "Hyderabad";
            document.getElementById("citAddress").textContent = profile.address || "-";

            const emailPref = document.getElementById("citEmailNotifications");
            if (emailPref) emailPref.checked = profile.emailNotifications !== false;

            const stats = CivicLens.calculateStats(complaints);
            document.getElementById("citTotal").textContent = stats.total;
            document.getElementById("citPending").textContent = stats.pending;
            document.getElementById("citInProgress").textContent = stats.inProgress;
            document.getElementById("citResolved").textContent = stats.resolved;

            const headerName = document.querySelector("#profileBtn h4");
            if (headerName) headerName.textContent = profile.name;
        } catch (err) {
            CivicLens.showToast(err.message || "Failed to load citizen profile.", "error");
        }
    }

    function openEditModal() {
        const profile = currentProfile || {};
        const areaOptions = Object.keys(CivicLens.HYDERABAD_AREAS)
            .map(a => `<option value="${CivicLens.escapeHtml(a)}" ${a === profile.area ? "selected" : ""}>${CivicLens.escapeHtml(a)}</option>`)
            .join("");

        let overlay = document.getElementById("citEditModal");
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.id = "citEditModal";
            overlay.className = "cl-modal-overlay";
            document.body.appendChild(overlay);
        }
        overlay.innerHTML = `
            <div class="cl-modal" style="max-width:540px;" role="dialog" aria-modal="true">
                <div class="cl-modal-header">
                    <h3><i class="fa-solid fa-pen"></i> Edit Citizen Profile</h3>
                    <button type="button" class="cl-modal-close" id="citEditClose"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="citEditForm">
                    <div class="cl-modal-body" style="display:flex;flex-direction:column;gap:14px;">
                        <div class="filter-group"><label>Full Name</label><input type="text" id="editCitName" value="${CivicLens.escapeHtml(profile.name)}" required></div>
                        <div class="filter-group"><label>Email</label><input type="email" id="editCitEmail" value="${CivicLens.escapeHtml(profile.email)}" required></div>
                        <div class="filter-group"><label>Phone Number</label><input type="text" id="editCitPhone" value="${CivicLens.escapeHtml(profile.phone)}" required></div>
                        <div class="filter-group"><label>Locality / Area</label><select id="editCitArea">${areaOptions}</select></div>
                        <div class="filter-group"><label>Address</label><input type="text" id="editCitAddress" value="${CivicLens.escapeHtml(profile.address || "")}"></div>
                    </div>
                    <div class="cl-modal-footer">
                        <button type="button" class="cl-btn cl-btn-secondary" id="citEditCancel">Cancel</button>
                        <button type="submit" class="cl-btn cl-btn-primary"><i class="fa-solid fa-floppy-disk"></i> Save Changes</button>
                    </div>
                </form>
            </div>
        `;
        const close = () => overlay.classList.remove("show");
        document.getElementById("citEditClose").onclick = close;
        document.getElementById("citEditCancel").onclick = close;
        overlay.onclick = (e) => { if (e.target === overlay) close(); };

        document.getElementById("citEditForm").onsubmit = async (e) => {
            e.preventDefault();
            const name = document.getElementById("editCitName").value.trim();
            const email = document.getElementById("editCitEmail").value.trim();
            const phone = document.getElementById("editCitPhone").value.trim();
            const area = document.getElementById("editCitArea").value;
            const address = document.getElementById("editCitAddress").value.trim();

            if (!name || !email.includes("@") || !phone) {
                CivicLens.showToast("Please enter valid name, email, and phone number.", "error");
                return;
            }
            try {
                await CivicLens.saveProfile("citizen", { name, email, phone, area, address });
                await renderProfile();
                close();
                CivicLens.showToast("Citizen profile updated successfully!", "success");
            } catch (err) {
                CivicLens.showToast(err.message || "Unable to update profile.", "error");
            }
        };

        overlay.classList.add("show");
    }

    function openPasswordModal() {
        let overlay = document.getElementById("citPwdModal");
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.id = "citPwdModal";
            overlay.className = "cl-modal-overlay";
            document.body.appendChild(overlay);
        }
        overlay.innerHTML = `
            <div class="cl-modal" style="max-width:460px;" role="dialog" aria-modal="true">
                <div class="cl-modal-header">
                    <h3><i class="fa-solid fa-key"></i> Change Password</h3>
                    <button type="button" class="cl-modal-close" id="citPwdClose"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="citPwdForm">
                    <div class="cl-modal-body" style="display:flex;flex-direction:column;gap:14px;">
                        <div class="filter-group"><label>Current Password</label><input type="password" id="citCurPwd" required></div>
                        <div class="filter-group"><label>New Password</label><input type="password" id="citNewPwd" required></div>
                        <div class="filter-group"><label>Confirm New Password</label><input type="password" id="citConPwd" required></div>
                    </div>
                    <div class="cl-modal-footer">
                        <button type="button" class="cl-btn cl-btn-secondary" id="citPwdCancel">Cancel</button>
                        <button type="submit" class="cl-btn cl-btn-primary">Update Password</button>
                    </div>
                </form>
            </div>
        `;
        const close = () => overlay.classList.remove("show");
        document.getElementById("citPwdClose").onclick = close;
        document.getElementById("citPwdCancel").onclick = close;
        overlay.onclick = (e) => { if (e.target === overlay) close(); };

        document.getElementById("citPwdForm").onsubmit = async (e) => {
            e.preventDefault();
            const cur = document.getElementById("citCurPwd").value;
            const nxt = document.getElementById("citNewPwd").value;
            const con = document.getElementById("citConPwd").value;
            if (nxt !== con) {
                CivicLens.showToast("New passwords do not match.", "error");
                return;
            }
            const res = await CivicLens.changePassword("citizen", cur, nxt);
            if (!res.ok) {
                CivicLens.showToast(res.message, "error");
                return;
            }
            close();
            CivicLens.showToast(res.message, "success");
        };
        overlay.classList.add("show");
    }

    document.getElementById("editCitizenBtn").addEventListener("click", openEditModal);
    document.getElementById("passwordCitizenBtn").addEventListener("click", openPasswordModal);
    document.getElementById("logoutCitizenBtn").addEventListener("click", () => {
        CivicLens.showConfirm("Confirm Logout", "Are you sure you want to logout?", () => CivicLens.logoutUser(), "Logout");
    });

    const emailPrefEl = document.getElementById("citEmailNotifications");
    if (emailPrefEl) {
        emailPrefEl.addEventListener("change", async () => {
            const nextValue = emailPrefEl.checked;
            try {
                const updated = await CivicLens.saveProfile("citizen", { emailNotifications: nextValue });
                currentProfile = updated;
                CivicLens.showToast("Email notification preference saved.", "success");
            } catch (err) {
                emailPrefEl.checked = !nextValue;
                CivicLens.showToast(err.message || "Unable to update email preference.", "error");
            }
        });
    }

    await renderProfile();
});
