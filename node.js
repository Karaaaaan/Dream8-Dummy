require("dotenv").config();

const crypto = require("crypto");
const path = require("path");
const express = require("express");
const mysql = require("mysql2/promise");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const DB_CONFIG = {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "dream8_multimedia"
};

const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const SESSION_COOKIE_NAME = "admin_session";
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

const PUBLIC_FILES = new Set([
    "index.html",
    "contact.html",
    "admin.html",
    "style.css",
    "script.js",
    "admin.js",
    "download.jpg.jpeg",
    "download (1).jpg.jpeg",
    "download (2).jpg.jpeg"
]);

const sessions = new Map();
let pool;

function safeCompare(expected, actual) {
    const expectedDigest = crypto.createHash("sha256").update(String(expected)).digest();
    const actualDigest = crypto.createHash("sha256").update(String(actual)).digest();
    return crypto.timingSafeEqual(expectedDigest, actualDigest);
}

function parseCookies(cookieHeader) {
    const cookies = {};
    if (!cookieHeader || typeof cookieHeader !== "string") {
        return cookies;
    }

    for (const part of cookieHeader.split(";")) {
        const eqIndex = part.indexOf("=");
        if (eqIndex === -1) continue;
        const key = part.slice(0, eqIndex).trim();
        const value = part.slice(eqIndex + 1).trim();
        if (key) {
            try {
                cookies[key] = decodeURIComponent(value);
            } catch {
                cookies[key] = value;
            }
        }
    }
    return cookies;
}

function getSession(req) {
    let token = "";
    const authHeader = req.headers.authorization;
    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
        token = authHeader.slice(7).trim();
    }

    if (!token) {
        const cookies = parseCookies(req.headers.cookie);
        token = cookies[SESSION_COOKIE_NAME] || "";
    }

    if (!token) return null;

    const session = sessions.get(token);
    if (!session) return null;

    if (Date.now() > session.expiresAt) {
        sessions.delete(token);
        return null;
    }

    return { token, ...session };
}

function requireAdmin(req, res, next) {
    const session = getSession(req);
    if (!session) {
        return res.status(401).json({
            success: false,
            message: "Please log in to view enquiries."
        });
    }
    req.admin = session;
    return next();
}

async function initDatabase() {
    pool = mysql.createPool({
        ...DB_CONFIG,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
    });

    try {
        await pool.query("SELECT 1");
    } catch (error) {
        if (error.code !== "ER_BAD_DB_ERROR") {
            throw error;
        }

        const safeDbName = DB_CONFIG.database.replace(/`/g, "");
        const setupConn = await mysql.createConnection({
            host: DB_CONFIG.host,
            port: DB_CONFIG.port,
            user: DB_CONFIG.user,
            password: DB_CONFIG.password
        });

        try {
            await setupConn.query(`CREATE DATABASE IF NOT EXISTS \`${safeDbName}\``);
        } finally {
            await setupConn.end();
        }
    }

    await pool.query(`
        CREATE TABLE IF NOT EXISTS enquiries (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(150) NOT NULL,
            email VARCHAR(150) NOT NULL,
            phone VARCHAR(30) NOT NULL,
            subject VARCHAR(255) NOT NULL,
            message TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    `);
}
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Credentials", "true");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    if (req.method === "OPTIONS") {
        return res.sendStatus(204);
    }
    return next();
});

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/admin", (req, res) => {
    res.sendFile(path.join(__dirname, "admin.html"));
});

app.get("/:filename", (req, res, next) => {
    const filename = req.params.filename;
    if (!PUBLIC_FILES.has(filename)) {
        return next();
    }
    return res.sendFile(path.join(__dirname, filename));
});

app.get("/api/health", async (req, res) => {
    try {
        await pool.query("SELECT 1");
        res.json({ status: "ok", database: "connected" });
    } catch (error) {
        console.error("Health check failed:", error.message);
        res.status(500).json({ status: "error", database: "disconnected" });
    }
});

app.post("/api/enquiry", async (req, res) => {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const email = typeof req.body.email === "string" ? req.body.email.trim() : "";
    const phone = typeof req.body.phone === "string" ? req.body.phone.trim() : "";
    const subject = typeof req.body.subject === "string" ? req.body.subject.trim() : "";
    const message = typeof req.body.message === "string" ? req.body.message.trim() : "";

    if (!name || !email || !phone || !subject || !message) {
        return res.status(400).json({
            success: false,
            message: "All fields are required."
        });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        return res.status(400).json({
            success: false,
            message: "Please enter a valid email address."
        });
    }

    try {
        const [result] = await pool.execute(
            "INSERT INTO enquiries (name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?)",
            [name, email, phone, subject, message]
        );

        return res.status(201).json({
            success: true,
            message: "Thank you! Your enquiry has been submitted.",
            id: result.insertId
        });
    } catch (error) {
        console.error("Failed to save enquiry:", error.message);
        return res.status(500).json({
            success: false,
            message: "Database error. Please try again later."
        });
    }
});

app.post("/api/admin/login", (req, res) => {
    if (!ADMIN_PASSWORD) {
        return res.status(500).json({
            success: false,
            message: "Admin login is not configured. Set ADMIN_PASSWORD in .env."
        });
    }

    const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";

    if (!username || !password) {
        return res.status(400).json({
            success: false,
            message: "Username and password are required."
        });
    }

    const userValid = safeCompare(ADMIN_USERNAME, username);
    const passValid = safeCompare(ADMIN_PASSWORD, password);

    if (!userValid || !passValid) {
        return res.status(401).json({
            success: false,
            message: "Invalid username or password."
        });
    }

    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, {
        username: ADMIN_USERNAME,
        expiresAt: Date.now() + SESSION_TTL_MS
    });

    res.setHeader(
        "Set-Cookie",
        `${SESSION_COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
    );

    return res.json({
        success: true,
        username: ADMIN_USERNAME,
        token
    });
});

app.post("/api/admin/logout", (req, res) => {
    const session = getSession(req);
    if (session) {
        sessions.delete(session.token);
    }

    res.setHeader(
        "Set-Cookie",
        `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
    );

    return res.json({ success: true });
});

app.get("/api/admin/session", (req, res) => {
    const session = getSession(req);
    if (!session) {
        return res.status(401).json({ authenticated: false });
    }
    return res.json({ authenticated: true, username: session.username });
});

app.get("/api/admin/enquiries", requireAdmin, async (req, res) => {
    try {
        const [rows] = await pool.query(
            "SELECT id, name, email, phone, subject, message, created_at FROM enquiries ORDER BY created_at DESC, id DESC"
        );
        return res.json({ success: true, enquiries: rows });
    } catch (error) {
        console.error("Failed to fetch enquiries:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to load enquiries from database."
        });
    }
});

app.delete("/api/admin/enquiries/:id", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({
            success: false,
            message: "Invalid enquiry ID."
        });
    }

    try {
        const [result] = await pool.execute("DELETE FROM enquiries WHERE id = ?", [id]);
        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: "Enquiry not found."
            });
        }
        return res.json({ success: true });
    } catch (error) {
        console.error("Failed to delete enquiry:", error.message);
        return res.status(500).json({
            success: false,
            message: "Failed to delete enquiry."
        });
    }
}); 

initDatabase()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}`);
        });
    })
    .catch((error) => {
        console.error("Failed to initialize MySQL database:", error.message);
        process.exit(1);
    });
