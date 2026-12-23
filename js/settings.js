/*=========================================
            SETTINGS PAGE (Flask API + UI Preferences)
=========================================*/

document.addEventListener("DOMContentLoaded", async () => {
    const session = CivicLens.requireAuth("officer");
    if (!session) return;

    const nameEl = document.getElementById("setOfficerName");
    const emailEl = document.getElementById("setEmail");
    const phoneEl = document.getElementById("setPhone");
    const deptEl = document.getElementById("setDepartment");
    const twoFactorEl = document.getElementById("setTwoFactor");
    const rememberEl = document.getElementById("setRememberLogin");
    const alertsEl = document.getElementById("setComplaintAlerts");
    const emailNotifsEl = document.getElementById("setEmailNotifs");
    const soundNotifsEl = document.getElementById("setSoundNotifs");
    const langEl = document.getElementById("setLanguage");
    const darkEl = document.getElementById("setDarkMode");

    async function populateSettingsForm() {
        const settings = CivicLens.getSettings();
        let officer = session.user || {};
        try {
            officer = await CivicLens.getProfile("officer");
        } catch (err) {
            // fallback to session user
        }

        nameEl.value = officer.name || "";
        emailEl.value = officer.email || "";
        phoneEl.value = officer.phone || "";
        deptEl.value = officer.department || "Roads & Infrastructure";

        twoFactorEl.checked = false;
        rememberEl.checked = Boolean(settings.rememberLogin);
        alertsEl.checked = Boolean(settings.complaintAlerts);
        emailNotifsEl.checked = false;
        soundNotifsEl.checked = Boolean(settings.soundNotifications);
        langEl.value = "English";
        darkEl.checked = Boolean(settings.darkMode);

        CivicLens.applyTheme(settings.darkMode);
    }

    function playNotificationChime() {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(660, ctx.currentTime);
            gain.gain.setValueAtTime(0.08, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.18);
        } catch (err) {
            // Ignore audio context restrictions
        }
    }

    soundNotifsEl.addEventListener("change", () => {
        CivicLens.saveSettings({ soundNotifications: soundNotifsEl.checked });
        if (soundNotifsEl.checked) playNotificationChime();
        CivicLens.showToast(
            soundNotifsEl.checked ? "Sound notifications enabled in browser." : "Sound notifications muted.",
            "info"
        );
    });

    alertsEl.addEventListener("change", () => {
        CivicLens.saveSettings({ complaintAlerts: alertsEl.checked });
        CivicLens.showToast(
            alertsEl.checked ? "Browser complaint alerts enabled." : "Browser complaint alerts disabled.",
            "info"
        );
    });

    rememberEl.addEventListener("change", () => {
        CivicLens.saveSettings({ rememberLogin: rememberEl.checked });
        CivicLens.showToast("Browser login preference updated.", "info");
    });

    darkEl.addEventListener("change", () => {
        CivicLens.applyTheme(darkEl.checked);
        CivicLens.saveSettings({ darkMode: darkEl.checked });
        CivicLens.showToast(darkEl.checked ? "Dark mode enabled." : "Light mode enabled.", "info");
    });

    document.querySelector(".save-btn")?.addEventListener("click", async () => {
        const name = nameEl.value.trim();
        const email = emailEl.value.trim();
        const phone = phoneEl.value.trim();
        const department = deptEl.value;

        if (!name || !email.includes("@") || !phone) {
            CivicLens.showToast("Please enter a valid officer name, email, and phone number.", "error");
            return;
        }

        try {
            await CivicLens.saveProfile("officer", { name, email, phone, department });
            CivicLens.saveSettings({
                rememberLogin: rememberEl.checked,
                complaintAlerts: alertsEl.checked,
                soundNotifications: soundNotifsEl.checked,
                darkMode: darkEl.checked
            });

            const headerName = document.querySelector("#profileBtn h4");
            if (headerName) headerName.textContent = name;
            CivicLens.showToast("Account settings saved to database; browser preferences updated.", "success");
        } catch (err) {
            CivicLens.showToast(err.message || "Failed to save account settings.", "error");
        }
    });

    document.querySelector(".reset-btn")?.addEventListener("click", () => {
        CivicLens.showConfirm(
            "Reset Settings",
            "Restore all notification toggles, language, and theme preferences to default values?",
            async () => {
                CivicLens.resetSettings();
                await populateSettingsForm();
                CivicLens.showToast("Preferences reset to defaults.", "info");
            },
            "Reset"
        );
    });

    document.getElementById("settingsChangePassword")?.addEventListener("click", () => {
        let overlay = document.getElementById("settingsPwdModal");
        if (!overlay) {
            overlay = document.createElement("div");
            overlay.id = "settingsPwdModal";
            overlay.className = "cl-modal-overlay";
            document.body.appendChild(overlay);
        }

        overlay.innerHTML = `
            <div class="cl-modal" style="max-width:460px;" role="dialog" aria-modal="true">
                <div class="cl-modal-header">
                    <h3><i class="fa-solid fa-key"></i> Change Officer Password</h3>
                    <button type="button" class="cl-modal-close" id="setPwdClose"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <form id="setPwdForm">
                    <div class="cl-modal-body" style="display:flex;flex-direction:column;gap:14px;">
                        <div class="filter-group"><label>Current Password</label><input type="password" id="setCurPwd" required></div>
                        <div class="filter-group"><label>New Password</label><input type="password" id="setNewPwd" placeholder="Min 6 characters" required></div>
                        <div class="filter-group"><label>Confirm New Password</label><input type="password" id="setConPwd" required></div>
                    </div>
                    <div class="cl-modal-footer">
                        <button type="button" class="cl-btn cl-btn-secondary" id="setPwdCancel">Cancel</button>
                        <button type="submit" class="cl-btn cl-btn-primary">Update Password</button>
                    </div>
                </form>
            </div>
        `;

        const close = () => overlay.classList.remove("show");
        document.getElementById("setPwdClose").onclick = close;
        document.getElementById("setPwdCancel").onclick = close;
        overlay.onclick = (e) => { if (e.target === overlay) close(); };

        document.getElementById("setPwdForm").onsubmit = async (e) => {
            e.preventDefault();
            const cur = document.getElementById("setCurPwd").value;
            const nxt = document.getElementById("setNewPwd").value;
            const con = document.getElementById("setConPwd").value;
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
    });

    document.querySelector(".logout-btn")?.addEventListener("click", () => {
        CivicLens.showConfirm("Confirm Logout", "Are you sure you want to logout?", () => CivicLens.logoutUser(), "Logout");
    });

    await populateSettingsForm();
});
