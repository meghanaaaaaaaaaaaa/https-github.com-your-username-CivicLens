/*====================================================
                CIVICLENS AUTH PORTAL
                auth.js (Flask API Connected)
====================================================*/

document.addEventListener("DOMContentLoaded", () => {
    let currentRole = "citizen";
    let currentMode = "login"; // "login" | "register"

    const citizenTab = document.getElementById("citizenTab");
    const officerTab = document.getElementById("officerTab");
    const toggleModeBtn = document.getElementById("toggleAuthMode");
    const authHeading = document.getElementById("authHeading");
    const authSubmitBtn = document.getElementById("authSubmitBtn");
    const authSubmitText = document.getElementById("authSubmitText");
    const registerFields = document.getElementById("registerFields");
    const citizenAreaField = document.getElementById("citizenAreaField");
    const officerDeptField = document.getElementById("officerDeptField");
    const authArea = document.getElementById("authArea");
    const authDept = document.getElementById("authDept");
    const authForm = document.getElementById("authForm");
    const authError = document.getElementById("authError");
    const fillDemoBtn = document.getElementById("fillDemoBtn");

    Object.keys(CivicLens.HYDERABAD_AREAS).forEach(area => {
        const opt = document.createElement("option");
        opt.value = area;
        opt.textContent = area;
        authArea.appendChild(opt);
    });

    CivicLens.DEPARTMENTS.forEach(dept => {
        const opt = document.createElement("option");
        opt.value = dept;
        opt.textContent = dept;
        authDept.appendChild(opt);
    });

    function showError(msg) {
        authError.textContent = msg;
        authError.classList.add("show");
    }

    function clearError() {
        authError.textContent = "";
        authError.classList.remove("show");
    }

    function updateUI() {
        clearError();
        citizenTab.classList.toggle("active", currentRole === "citizen");
        officerTab.classList.toggle("active", currentRole === "officer");

        const roleLabel = currentRole === "citizen" ? "Citizen" : "Officer";
        const dashboardLabel = currentRole === "citizen" ? "Citizen Dashboard" : "Officer Dashboard";

        if (currentMode === "login") {
            authHeading.textContent = `${roleLabel} Login`;
            toggleModeBtn.textContent = "Create New Account";
            registerFields.classList.add("hidden");
            authSubmitText.textContent = `Login to ${dashboardLabel}`;
        } else {
            authHeading.textContent = `${roleLabel} Registration`;
            toggleModeBtn.textContent = "Back to Login";
            registerFields.classList.remove("hidden");
            citizenAreaField.classList.toggle("hidden", currentRole !== "citizen");
            officerDeptField.classList.toggle("hidden", currentRole !== "officer");
            authSubmitText.textContent = `Register & Open ${dashboardLabel}`;
        }
    }

    citizenTab.addEventListener("click", () => {
        currentRole = "citizen";
        updateUI();
    });

    officerTab.addEventListener("click", () => {
        currentRole = "officer";
        updateUI();
    });

    toggleModeBtn.addEventListener("click", () => {
        currentMode = currentMode === "login" ? "register" : "login";
        updateUI();
    });

    fillDemoBtn.addEventListener("click", () => {
        currentMode = "login";
        updateUI();
        if (currentRole === "citizen") {
            document.getElementById("authEmail").value = "ananya.sharma@citizen.in";
            document.getElementById("authPassword").value = "citizen123";
        } else {
            document.getElementById("authEmail").value = "ravikumar@civiclens.gov.in";
            document.getElementById("authPassword").value = "officer123";
        }
        CivicLens.showToast(`Filled ${currentRole} demo credentials.`, "info");
    });

    authForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        clearError();

        const email = document.getElementById("authEmail").value.trim();
        const password = document.getElementById("authPassword").value;

        if (!email || !email.includes("@")) {
            showError("Please enter a valid email address.");
            return;
        }
        if (!password || password.length < 6) {
            showError("Password must be at least 6 characters long.");
            return;
        }

        const targetPage = currentRole === "citizen" ? "user-dashboard.html" : "dashboard.html";
        authSubmitBtn.disabled = true;

        try {
            if (currentMode === "login") {
                const result = await CivicLens.loginUser(currentRole, email, password);
                if (!result.ok) {
                    showError(result.message);
                    authSubmitBtn.disabled = false;
                    return;
                }
                CivicLens.showToast(`Welcome back, ${result.session.user.name}!`, "success");
                setTimeout(() => {
                    window.location.href = targetPage;
                }, 250);
            } else {
                const name = document.getElementById("authName").value.trim();
                const phone = document.getElementById("authPhone").value.trim();

                if (!name) {
                    showError("Please enter your full name.");
                    authSubmitBtn.disabled = false;
                    return;
                }
                if (!phone || phone.length < 8) {
                    showError("Please enter a valid phone number.");
                    authSubmitBtn.disabled = false;
                    return;
                }

                const result = await CivicLens.registerUser(currentRole, {
                    name,
                    email,
                    phone,
                    area: authArea.value,
                    department: authDept.value,
                    password
                });

                if (!result.ok) {
                    showError(result.message);
                    authSubmitBtn.disabled = false;
                    return;
                }

                CivicLens.showToast("Account registered successfully!", "success");
                setTimeout(() => {
                    window.location.href = targetPage;
                }, 250);
            }
        } catch (err) {
            showError(err.message || "Authentication failed.");
            authSubmitBtn.disabled = false;
        }
    });

    updateUI();
});
