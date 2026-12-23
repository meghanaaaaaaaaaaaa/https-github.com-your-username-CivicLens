/* ==========================================
   profile.js - Officer Profile (Flask API Connected)
   ========================================== */

document.addEventListener("DOMContentLoaded", async () => {
    const session = CivicLens.requireAuth("officer");
    if (!session) return;

    let currentOfficer = session.user;

    async function renderProfile() {
        try {
            const [officer, dash] = await Promise.all([
                CivicLens.getProfile("officer"),
                CivicLens.apiFetch("/api/dashboard")
            ]);
            currentOfficer = officer;

            document.getElementById("offName").textContent = officer.name || "-";
            document.getElementById("offEmail").textContent = officer.email || "-";
            document.getElementById("offPhone").textContent = officer.phone || "-";
            document.getElementById("offGender").textContent = officer.gender || "-";
            document.getElementById("offCity").textContent = officer.city || "-";
            document.getElementById("offState").textContent = officer.state || "-";

            document.getElementById("offId").textContent = officer.userCode || "CL-OF-1024";
            document.getElementById("offDept").textContent = officer.department || "-";
            document.getElementById("offDesignation").textContent = officer.designation || "-";
            document.getElementById("offOffice").textContent = officer.office || "-";
            document.getElementById("offExperience").textContent = officer.experience || "-";
            document.getElementById("offStatus").textContent = officer.status || "Active";

            document.getElementById("offResolvedCount").textContent = dash.resolvedComplaints ?? 0;
            document.getElementById("offPendingCount").textContent = dash.pendingComplaints ?? 0;
            document.getElementById("offResponseRate").textContent = dash.todaySummary?.responseRate ?? "0%";
            document.getElementById("offTotalHandled").textContent = dash.totalComplaints ?? 0;

            const headerName = document.querySelector("#profileBtn h4");
            const headerSub = document.querySelector("#profileBtn small");
            const avatarCircle = document.querySelector("#profileBtn .avatar-circle");
            if (headerName) headerName.textContent = officer.name;
            if (headerSub) headerSub.textContent = officer.designation;
            if (avatarCircle) {
                avatarCircle.textContent = (officer.name || "O").split(" ").map(p => p[0]).join("").slice(0, 2).toUpperCase();
            }
        } catch (err) {
            CivicLens.showToast(err.message || "Failed to load officer profile.", "error");
        }
    }

    function openEditProfileModal() {
        const officer = currentOfficer || {};
        const deptOptions = CivicLens.DEPARTMENTS.map(
            d => `<option value="${CivicLens.escapeHtml(d)}" ${d === officer.department ? "selected" : ""}>${CivicLens.escapeHtml(d)}</option>`
        ).join("");

        let overlay = document.getElementById("offEditModal");
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.id = "offEditModal";
            overlay.className = "cl-modal-overlay";
            document.body.appendChild(overlay);
        }

        overlay.innerHTML = `
            <div class="cl-modal" style="max-width:620px;" role="dialog" aria-modal="true">
                <div class="cl-modal-header">
                    <h3><i class="fa-solid fa-pen"></i> Edit Officer Profile</h3>
                    <button type="button" class="cl-modal-close" id="offEditClose"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="offEditForm">
                    <div class="cl-modal-body" style="display:grid;grid-template-columns:repeat(2,1fr);gap:14px;">
                        <div class="filter-group"><label>Officer Name</label><input type="text" id="editOffName" value="${CivicLens.escapeHtml(officer.name)}" required></div>
                        <div class="filter-group"><label>Email</label><input type="email" id="editOffEmail" value="${CivicLens.escapeHtml(officer.email)}" required></div>
                        <div class="filter-group"><label>Phone Number</label><input type="text" id="editOffPhone" value="${CivicLens.escapeHtml(officer.phone)}" required></div>
                        <div class="filter-group"><label>Department</label><select id="editOffDept">${deptOptions}</select></div>
                        <div class="filter-group"><label>Designation</label><input type="text" id="editOffDesignation" value="${CivicLens.escapeHtml(officer.designation)}" required></div>
                        <div class="filter-group"><label>Office</label><input type="text" id="editOffOffice" value="${CivicLens.escapeHtml(officer.office)}"></div>
                        <div class="filter-group"><label>City</label><input type="text" id="editOffCity" value="${CivicLens.escapeHtml(officer.city)}"></div>
                        <div class="filter-group"><label>State</label><input type="text" id="editOffState" value="${CivicLens.escapeHtml(officer.state)}"></div>
                    </div>
                    <div class="cl-modal-footer">
                        <button type="button" class="cl-btn cl-btn-secondary" id="offEditCancel">Cancel</button>
                        <button type="submit" class="cl-btn cl-btn-primary"><i class="fa-solid fa-floppy-disk"></i> Save Changes</button>
                    </div>
                </form>
            </div>
        `;

        const close = () => overlay.classList.remove("show");
        document.getElementById("offEditClose").onclick = close;
        document.getElementById("offEditCancel").onclick = close;
        overlay.onclick = (e) => { if (e.target === overlay) close(); };

        document.getElementById("offEditForm").onsubmit = async (e) => {
            e.preventDefault();
            const name = document.getElementById("editOffName").value.trim();
            const email = document.getElementById("editOffEmail").value.trim();
            const phone = document.getElementById("editOffPhone").value.trim();
            const department = document.getElementById("editOffDept").value;
            const designation = document.getElementById("editOffDesignation").value.trim();
            const office = document.getElementById("editOffOffice").value.trim();
            const city = document.getElementById("editOffCity").value.trim();
            const state = document.getElementById("editOffState").value.trim();

            if (!name || !email.includes("@") || !phone || !designation) {
                CivicLens.showToast("Please fill in valid name, email, phone, and designation.", "error");
                return;
            }

            try {
                await CivicLens.saveProfile("officer", {
                    name, email, phone, department, designation, office, city, state
                });
                await renderProfile();
                close();
                CivicLens.showToast("Officer profile updated successfully!", "success");
            } catch (err) {
                CivicLens.showToast(err.message || "Unable to update profile.", "error");
            }
        };

        overlay.classList.add("show");
    }

    function openChangePasswordModal() {
        let overlay = document.getElementById("offPwdModal");
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.id = "offPwdModal";
            overlay.className = "cl-modal-overlay";
            document.body.appendChild(overlay);
        }

        overlay.innerHTML = `
            <div class="cl-modal" style="max-width:460px;" role="dialog" aria-modal="true">
                <div class="cl-modal-header">
                    <h3><i class="fa-solid fa-key"></i> Change Password</h3>
                    <button type="button" class="cl-modal-close" id="offPwdClose"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="offPwdForm">
                    <div class="cl-modal-body" style="display:flex;flex-direction:column;gap:14px;">
                        <div class="filter-group"><label>Current Password</label><input type="password" id="offCurPwd" required></div>
                        <div class="filter-group"><label>New Password</label><input type="password" id="offNewPwd" placeholder="Min 6 characters" required></div>
                        <div class="filter-group"><label>Confirm New Password</label><input type="password" id="offConPwd" required></div>
                    </div>
                    <div class="cl-modal-footer">
                        <button type="button" class="cl-btn cl-btn-secondary" id="offPwdCancel">Cancel</button>
                        <button type="submit" class="cl-btn cl-btn-primary">Update Password</button>
                    </div>
                </form>
            </div>
        `;

        const close = () => overlay.classList.remove("show");
        document.getElementById("offPwdClose").onclick = close;
        document.getElementById("offPwdCancel").onclick = close;
        overlay.onclick = (e) => { if (e.target === overlay) close(); };

        document.getElementById("offPwdForm").onsubmit = async (e) => {
            e.preventDefault();
            const cur = document.getElementById("offCurPwd").value;
            const nxt = document.getElementById("offNewPwd").value;
            const con = document.getElementById("offConPwd").value;
            if (nxt !== con) {
                CivicLens.showToast("New passwords do not match.", "error");
                return;
            }
            const res = await CivicLens.changePassword("officer", cur, nxt);
            if (!res.ok) {
                CivicLens.showToast(res.message, "error");
                return;
            }
            close();
            CivicLens.showToast(res.message, "success");
        };

        overlay.classList.add("show");
    }

    document.querySelector(".edit-btn")?.addEventListener("click", openEditProfileModal);
    document.querySelector(".password-btn")?.addEventListener("click", openChangePasswordModal);
    document.querySelector(".logout-btn")?.addEventListener("click", () => {
        CivicLens.showConfirm("Confirm Logout", "Are you sure you want to logout?", () => CivicLens.logoutUser(), "Logout");
    });

    await renderProfile();
});
