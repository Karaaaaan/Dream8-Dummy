const isNodeServer =
    (window.location.protocol === "http:" || window.location.protocol === "https:") &&
    window.location.port === "3000";
const API_BASE = isNodeServer ? "" : "http://localhost:3000";

const TOKEN_STORAGE_KEY = "dream8_admin_token";
let cachedEnquiries = [];

function getStoredToken() {
    try {
        return sessionStorage.getItem(TOKEN_STORAGE_KEY) || "";
    } catch {
        return "";
    }
}

function setStoredToken(token) {
    try {
        if (token) {
            sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
        } else {
            sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        }
    } catch {
        
    }
}

async function apiFetch(endpoint, options = {}) {
    const headers = { ...(options.headers || {}) };
    const token = getStoredToken();
    if (token && !headers.Authorization) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE}${endpoint}`, {
        credentials: "include",
        ...options,
        headers
    });

    const rawText = await response.text();
    let data = {};
    try {
        data = rawText ? JSON.parse(rawText) : {};
    } catch {
        data = {};
    }

    return { response, data };
}

function setStatus(element, text, type = "") {
    if (!element) return;
    element.textContent = text;
    element.className = type ? `status-message ${type}` : "status-message";
}

function showLoginView() {
    document.getElementById("loginSection").classList.remove("hidden");
    document.getElementById("dashboardSection").classList.add("hidden");
}

function showDashboardView(username) {
    document.getElementById("loginSection").classList.add("hidden");
    document.getElementById("dashboardSection").classList.remove("hidden");
    const subtitle = document.getElementById("adminSubtitle");
    if (subtitle) {
        subtitle.textContent = `Signed in as ${username}`;
    }
}

function formatDate(isoString) {
    if (!isoString) return "-";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return String(isoString);
    return date.toLocaleString();
}

function renderEnquiries(rows) {
    const tbody = document.getElementById("enquiriesBody");
    const dashboardMessage = document.getElementById("dashboardMessage");
    tbody.innerHTML = "";

    if (!rows || rows.length === 0) {
        const emptyRow = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 8;
        cell.className = "empty-cell";
        cell.textContent = "No enquiries found in database.";
        emptyRow.appendChild(cell);
        tbody.appendChild(emptyRow);
        return;
    }

    for (const item of rows) {
        const tr = document.createElement("tr");

        const fields = [
            item.id,
            formatDate(item.created_at),
            item.name,
            item.email,
            item.phone,
            item.subject,
            item.message
        ];

        for (const value of fields) {
            const td = document.createElement("td");
            td.textContent = value == null ? "" : String(value);
            tr.appendChild(td);
        }

        const actionTd = document.createElement("td");
        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "delete-btn";
        deleteBtn.textContent = "Delete";
        deleteBtn.addEventListener("click", async () => {
            if (!window.confirm(`Delete enquiry #${item.id} from ${item.name}?`)) {
                return;
            }
            try {
                const { response, data } = await apiFetch(`/api/admin/enquiries/${item.id}`, {
                    method: "DELETE"
                });
                if (response.status === 401) {
                    setStoredToken("");
                    showLoginView();
                    setStatus(document.getElementById("loginMessage"), "Session expired. Please sign in again.", "error");
                    return;
                }
                if (!response.ok || !data.success) {
                    throw new Error(data.message || "Could not delete enquiry.");
                }
                cachedEnquiries = cachedEnquiries.filter(row => row.id !== item.id);
                applyFilter();
                setStatus(dashboardMessage, `Deleted enquiry #${item.id}.`, "success");
            } catch (error) {
                setStatus(dashboardMessage, error.message || "Delete failed.", "error");
            }
        });

        actionTd.appendChild(deleteBtn);
        tr.appendChild(actionTd);
        tbody.appendChild(tr);
    }
}

function applyFilter() {
    const query = (document.getElementById("searchInput").value || "").trim().toLowerCase();
    if (!query) {
        renderEnquiries(cachedEnquiries);
        return;
    }

    const filtered = cachedEnquiries.filter(row =>
        [row.name, row.email, row.phone, row.subject, row.message]
            .some(val => String(val || "").toLowerCase().includes(query))
    );
    renderEnquiries(filtered);
}

async function loadEnquiries() {
    const dashboardMessage = document.getElementById("dashboardMessage");
    const loginMessage = document.getElementById("loginMessage");
    setStatus(dashboardMessage, "Loading enquiries...");

    try {
        const { response, data } = await apiFetch("/api/admin/enquiries");
        if (response.status === 401) {
            setStoredToken("");
            showLoginView();
            setStatus(loginMessage, data.message || "Session expired. Please sign in again.", "error");
            return;
        }
        if (!response.ok || !data.success) {
            throw new Error(data.message || "Failed to load enquiries.");
        }

        cachedEnquiries = data.enquiries || [];
        applyFilter();
        setStatus(
            dashboardMessage,
            `Showing ${cachedEnquiries.length} ${cachedEnquiries.length === 1 ? "enquiry" : "enquiries"}.`,
            "success"
        );
    } catch (error) {
        setStatus(
            dashboardMessage,
            error.name === "TypeError"
                ? "Could not connect to backend. Make sure 'node node.js' is running."
                : (error.message || "Failed to load enquiries."),
            "error"
        );
    }
}

async function checkSession() {
    try {
        const { response, data } = await apiFetch("/api/admin/session");
        if (response.ok && data.authenticated) {
            showDashboardView(data.username);
            await loadEnquiries();
            return;
        }
    } catch {
        
    }
    showLoginView();
}

document.addEventListener("DOMContentLoaded", () => {
    const loginForm = document.getElementById("adminLoginForm");
    const loginMessage = document.getElementById("loginMessage");
    const refreshBtn = document.getElementById("refreshBtn");
    const logoutBtn = document.getElementById("logoutBtn");
    const searchInput = document.getElementById("searchInput");

    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const submitBtn = loginForm.querySelector(".submit-btn");
        const formData = new FormData(loginForm);
        const username = String(formData.get("username") || "").trim();
        const password = String(formData.get("password") || "");

        setStatus(loginMessage, "");
        submitBtn.disabled = true;
        submitBtn.textContent = "Signing in...";

        try {
            const { response, data } = await apiFetch("/api/admin/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username, password })
            });

            if (!response.ok || !data.success) {
                throw new Error(data.message || "Invalid username or password.");
            }

            if (data.token) {
                setStoredToken(data.token);
            }
            loginForm.reset();
            showDashboardView(data.username);
            await loadEnquiries();
        } catch (error) {
            const msg = error && error.name === "TypeError"
                ? "Could not connect to backend. Start it with 'node node.js' and open http://localhost:3000/admin."
                : (error.message || "Login failed.");
            setStatus(loginMessage, msg, "error");
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = "Sign in";
        }
    });

    refreshBtn.addEventListener("click", loadEnquiries);
    searchInput.addEventListener("input", applyFilter);

    logoutBtn.addEventListener("click", async () => {
        try {
            await apiFetch("/api/admin/logout", { method: "POST" });
        } finally {
            setStoredToken("");
            cachedEnquiries = [];
            showLoginView();
            setStatus(loginMessage, "Logged out.", "success");
        }
    });

    checkSession();
});
