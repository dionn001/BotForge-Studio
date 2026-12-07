const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";
const OWNER_EMAIL = (process.env.OWNER_EMAIL || "dionvantrimpont6@gmail.com").trim().toLowerCase();
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || "ownership 1234";

const DATA_DIR = path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "database.json");
const PUBLIC_HTML = path.join(__dirname, "public", "index.html");
const ROOT_HTML = path.join(__dirname, "index.html");

const RANKS = {
  STARTER: "Starter",
  BUILDER: "Builder",
  PRO_COMMUNITY: "Pro Community",
  VIP_PARTNER: "VIP Partner",
  SUPPORT: "Support",
  JUNIOR_DEV: "Junior Developer",
  SENIOR_DEV: "Senior Dev",
  LEAD_DEV: "Lead Dev",
  ADMIN: "Admin",
  OWNERSHIP: "Ownership"
};

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

function hashPassword(plain) {
  return crypto.createHash("sha256").update(String(plain)).digest("hex");
}

function nowLabel() {
  return new Date().toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function ensureDatabase() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  let db = { users: [], tickets: [] };
  if (fs.existsSync(DB_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
      db = {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        tickets: Array.isArray(parsed.tickets) ? parsed.tickets : []
      };
    } catch {
      db = { users: [], tickets: [] };
    }
  }

  const ownerIdx = db.users.findIndex((u) => u.email.toLowerCase() === OWNER_EMAIL);
  const ownerRecord = {
    id: ownerIdx >= 0 ? db.users[ownerIdx].id : "USR-OWNER",
    name: ownerIdx >= 0 ? db.users[ownerIdx].name : "Dion (Owner)",
    discord: ownerIdx >= 0 ? db.users[ownerIdx].discord : "owner",
    email: OWNER_EMAIL,
    passwordHash: hashPassword(OWNER_PASSWORD),
    botsOrdered: ownerIdx >= 0 ? db.users[ownerIdx].botsOrdered || 0 : 0,
    freeBotUsed: ownerIdx >= 0 ? Boolean(db.users[ownerIdx].freeBotUsed) : false,
    rankOverride: RANKS.OWNERSHIP,
    createdAt: ownerIdx >= 0 ? db.users[ownerIdx].createdAt : nowLabel()
  };

  if (ownerIdx >= 0) {
    db.users[ownerIdx] = ownerRecord;
  } else {
    db.users.unshift(ownerRecord);
  }

  saveDatabase(db);
  return db;
}

function saveDatabase(db) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf8");
}

function computeAutoRank(botsOrdered) {
  const count = Number(botsOrdered) || 0;
  if (count >= 3) return RANKS.PRO_COMMUNITY;
  if (count >= 1) return RANKS.BUILDER;
  return RANKS.STARTER;
}

function resolveRank(user) {
  if (!user) return RANKS.STARTER;
  if (user.email.toLowerCase() === OWNER_EMAIL) return RANKS.OWNERSHIP;
  if (user.rankOverride && user.rankOverride !== "AUTO") {
    return user.rankOverride;
  }
  return computeAutoRank(user.botsOrdered);
}

function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    discord: user.discord || "",
    email: user.email,
    botsOrdered: Number(user.botsOrdered) || 0,
    freeBotUsed: Boolean(user.freeBotUsed),
    rankOverride: user.rankOverride || "AUTO",
    rank: resolveRank(user),
    createdAt: user.createdAt || ""
  };
}

// Eenvoudige token-store op de server
const sessions = new Map();

function parseSession(req) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token || !sessions.has(token)) {
    return { token: null, user: null, isAdmin: false, isOwner: false };
  }

  const sess = sessions.get(token);
  const db = ensureDatabase();
  const user = sess.email
    ? db.users.find((u) => u.email.toLowerCase() === sess.email.toLowerCase()) || null
    : null;

  const isOwner = Boolean(user && user.email.toLowerCase() === OWNER_EMAIL);
  const isAdmin = Boolean(sess.isAdmin || isOwner);

  return { token, user, isAdmin, isOwner };
}

function createSession({ email = null, isAdmin = false }) {
  const token = crypto.randomBytes(24).toString("hex");
  sessions.set(token, { email, isAdmin: Boolean(isAdmin) });
  return token;
}

// ============================================================================
// AUTH & SESSION ROUTES
// ============================================================================
app.get("/api/session", (req, res) => {
  const ctx = parseSession(req);
  res.json({
    authenticated: Boolean(ctx.user),
    user: ctx.user ? sanitizeUser(ctx.user) : null,
    isAdmin: ctx.isAdmin,
    isOwner: ctx.isOwner
  });
});

app.post("/api/auth/register", (req, res) => {
  const { name, discord, email, password } = req.body || {};
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPassword = String(password || "");

  if (!cleanEmail || !cleanPassword || cleanPassword.length < 4) {
    return res.status(400).json({ error: "Valid email and password (min 4 chars) are required." });
  }

  const db = ensureDatabase();
  if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return res.status(409).json({ error: "An account with this email already exists." });
  }

  const newUser = {
    id: "USR-" + Math.floor(10000 + Math.random() * 90000),
    name: String(name || "").trim() || cleanEmail.split("@")[0],
    discord: String(discord || "").trim(),
    email: cleanEmail,
    passwordHash: hashPassword(cleanPassword),
    botsOrdered: 0,
    freeBotUsed: false,
    rankOverride: "AUTO",
    createdAt: nowLabel()
  };

  db.users.push(newUser);
  saveDatabase(db);

  const token = createSession({
    email: newUser.email,
    isAdmin: newUser.email.toLowerCase() === OWNER_EMAIL
  });

  res.status(201).json({
    token,
    user: sanitizeUser(newUser),
    isAdmin: newUser.email.toLowerCase() === OWNER_EMAIL,
    isOwner: newUser.email.toLowerCase() === OWNER_EMAIL
  });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPassword = String(password || "");

  const db = ensureDatabase();
  const found = db.users.find((u) => u.email.toLowerCase() === cleanEmail);

  if (!found || found.passwordHash !== hashPassword(cleanPassword)) {
    return res.status(401).json({ error: "Invalid email or password." });
  }

  const isOwner = found.email.toLowerCase() === OWNER_EMAIL;
  const token = createSession({
    email: found.email,
    isAdmin: isOwner
  });

  res.json({
    token,
    user: sanitizeUser(found),
    isAdmin: isOwner,
    isOwner
  });
});

app.post("/api/auth/logout", (req, res) => {
  const ctx = parseSession(req);
  if (ctx.token) {
    sessions.delete(ctx.token);
  }
  res.json({ ok: true });
});

app.put("/api/profile", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.user) {
    return res.status(401).json({ error: "Please log in first." });
  }

  const cleanName = String(req.body?.name || "").trim();
  const cleanDiscord = String(req.body?.discord || "").trim();

  if (!cleanName) {
    return res.status(400).json({ error: "Display name cannot be empty." });
  }

  const db = ensureDatabase();
  const idx = db.users.findIndex((u) => u.email.toLowerCase() === ctx.user.email.toLowerCase());
  if (idx === -1) {
    return res.status(404).json({ error: "User not found." });
  }

  db.users[idx] = {
    ...db.users[idx],
    name: cleanName,
    discord: cleanDiscord
  };
  saveDatabase(db);

  res.json({ user: sanitizeUser(db.users[idx]) });
});

// ============================================================================
// ADMIN / OWNER AUTH & MANAGEMENT ROUTES
// ============================================================================
app.post("/api/admin/login", (req, res) => {
  const enteredPassword = String(req.body?.password || "");
  const db = ensureDatabase();
  const ctx = parseSession(req);

  if (enteredPassword === OWNER_PASSWORD) {
    const ownerUser = db.users.find((u) => u.email.toLowerCase() === OWNER_EMAIL);
    const token = createSession({ email: OWNER_EMAIL, isAdmin: true });
    return res.json({
      token,
      user: ownerUser ? sanitizeUser(ownerUser) : null,
      isAdmin: true,
      isOwner: true
    });
  }

  if (enteredPassword === ADMIN_PASSWORD) {
    const email = ctx.user ? ctx.user.email : null;
    const token = createSession({ email, isAdmin: true });
    return res.json({
      token,
      user: ctx.user ? sanitizeUser(ctx.user) : null,
      isAdmin: true,
      isOwner: Boolean(email && email.toLowerCase() === OWNER_EMAIL)
    });
  }

  return res.status(401).json({ error: "Invalid admin or owner password." });
});

app.post("/api/admin/logout", (req, res) => {
  const ctx = parseSession(req);
  if (ctx.isOwner) {
    return res.status(400).json({ error: "Owner session stays active in Owner mode." });
  }
  if (ctx.token && sessions.has(ctx.token)) {
    const sess = sessions.get(ctx.token);
    sessions.set(ctx.token, { ...sess, isAdmin: false });
  }
  res.json({ isAdmin: false });
});

app.get("/api/admin/users", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.isAdmin) {
    return res.status(403).json({ error: "Admin or Owner access required." });
  }
  const db = ensureDatabase();
  res.json({ users: db.users.map(sanitizeUser) });
});

app.post("/api/admin/users/rank", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.isAdmin) {
    return res.status(403).json({ error: "Admin or Owner access required." });
  }

  const targetEmail = String(req.body?.email || "").trim().toLowerCase();
  const rank = String(req.body?.rank || "AUTO").trim();

  if (!targetEmail) {
    return res.status(400).json({ error: "Target email is required." });
  }

  if (targetEmail === OWNER_EMAIL && rank !== RANKS.OWNERSHIP) {
    return res.status(400).json({ error: "The main Owner account always keeps Ownership." });
  }

  const db = ensureDatabase();
  const idx = db.users.findIndex((u) => u.email.toLowerCase() === targetEmail);
  if (idx === -1) {
    return res.status(404).json({ error: "No user found with that email." });
  }

  db.users[idx] = {
    ...db.users[idx],
    rankOverride: rank
  };
  saveDatabase(db);

  res.json({ user: sanitizeUser(db.users[idx]) });
});

app.post("/api/admin/users/free-bot", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.isAdmin) {
    return res.status(403).json({ error: "Admin or Owner access required." });
  }

  const targetEmail = String(req.body?.email || "").trim().toLowerCase();
  const freeBotUsed = Boolean(req.body?.freeBotUsed);

  if (!targetEmail) {
    return res.status(400).json({ error: "Target email is required." });
  }

  const db = ensureDatabase();
  const idx = db.users.findIndex((u) => u.email.toLowerCase() === targetEmail);
  if (idx === -1) {
    return res.status(404).json({ error: "No user found with that email." });
  }

  db.users[idx] = {
    ...db.users[idx],
    freeBotUsed
  };
  saveDatabase(db);

  res.json({ user: sanitizeUser(db.users[idx]) });
});

app.get("/api/admin/backup", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.isAdmin) {
    return res.status(403).json({ error: "Admin or Owner access required." });
  }
  const db = ensureDatabase();
  res.json({
    exportedAt: new Date().toISOString(),
    users: db.users.map(sanitizeUser),
    tickets: db.tickets
  });
});

app.post("/api/admin/reset-data", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.isOwner) {
    return res.status(403).json({ error: "Only the Owner account can reset all platform data." });
  }

  const db = ensureDatabase();
  const ownerOnly = db.users.filter((u) => u.email.toLowerCase() === OWNER_EMAIL);
  const freshDb = { users: ownerOnly, tickets: [] };
  saveDatabase(freshDb);
  res.json({ ok: true, users: freshDb.users.map(sanitizeUser), tickets: [] });
});

// ============================================================================
// TICKET & CHAT ROUTES
// ============================================================================
app.get("/api/tickets", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.user && !ctx.isAdmin) {
    return res.status(401).json({ error: "Authentication required to view tickets." });
  }

  const db = ensureDatabase();
  const userMap = new Map(db.users.map((u) => [u.email.toLowerCase(), u]));

  const tickets = (ctx.isAdmin ? db.tickets : db.tickets.filter((t) => t.userEmail.toLowerCase() === ctx.user.email.toLowerCase())).map(
    (t) => {
      const ownerOfTicket = userMap.get(t.userEmail.toLowerCase());
      return {
        ...t,
        userRank: ownerOfTicket ? resolveRank(ownerOfTicket) : t.userRank || RANKS.STARTER
      };
    }
  );

  res.json({ tickets });
});

app.post("/api/tickets", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.user) {
    return res.status(401).json({ error: "Please log in to create a ticket." });
  }

  const botType = String(req.body?.botType || "Custom Bot").trim();
  const priority = req.body?.priority === "High" ? "High" : "Normal";
  const serverName = String(req.body?.serverName || "").trim() || "Not specified";
  const description = String(req.body?.description || "").trim();

  if (!description) {
    return res.status(400).json({ error: "Please describe your bot features." });
  }

  const db = ensureDatabase();
  const userIdx = db.users.findIndex((u) => u.email.toLowerCase() === ctx.user.email.toLowerCase());
  if (userIdx === -1) {
    return res.status(404).json({ error: "User account not found." });
  }

  const currentUser = db.users[userIdx];
  const isFree = !currentUser.freeBotUsed;
  const price = isFree ? "$0.00 (Free)" : "$1.00";
  const rank = resolveRank(currentUser);
  const stamp = nowLabel();
  const id = "BF-" + Math.floor(100000 + Math.random() * 900000);

  const ticket = {
    id,
    userEmail: currentUser.email,
    userName: currentUser.name,
    userDiscord: currentUser.discord || "",
    userRank: rank,
    botType,
    priority,
    serverName,
    price,
    status: "Open",
    inviteLink: "",
    createdAt: stamp,
    messages: [
      {
        id: "MSG-" + Date.now(),
        sender: `${currentUser.name} [${rank}]`,
        role: "user",
        text: description,
        time: stamp
      }
    ]
  };

  db.tickets.unshift(ticket);
  db.users[userIdx] = {
    ...currentUser,
    botsOrdered: (Number(currentUser.botsOrdered) || 0) + 1,
    freeBotUsed: true
  };

  saveDatabase(db);

  res.status(201).json({
    ticket,
    user: sanitizeUser(db.users[userIdx])
  });
});

app.post("/api/tickets/:id/messages", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.user && !ctx.isAdmin) {
    return res.status(401).json({ error: "Authentication required." });
  }

  const text = String(req.body?.text || "").trim();
  if (!text) {
    return res.status(400).json({ error: "Message text cannot be empty." });
  }

  const db = ensureDatabase();
  const ticketIdx = db.tickets.findIndex((t) => t.id === req.params.id);
  if (ticketIdx === -1) {
    return res.status(404).json({ error: "Ticket not found." });
  }

  const ticket = db.tickets[ticketIdx];
  const isTicketOwner = ctx.user && ticket.userEmail.toLowerCase() === ctx.user.email.toLowerCase();
  if (!ctx.isAdmin && !isTicketOwner) {
    return res.status(403).json({ error: "Not allowed to post in this ticket." });
  }

  const role = ctx.isAdmin && !isTicketOwner ? "admin" : "user";
  const senderRank = ctx.user ? resolveRank(ctx.user) : RANKS.ADMIN;
  const senderLabel = ctx.user
    ? `${ctx.user.name} [${senderRank}]`
    : "BotForge Team [Admin]";

  const messages = Array.isArray(ticket.messages) ? [...ticket.messages] : [];
  messages.push({
    id: "MSG-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
    sender: senderLabel,
    role,
    text,
    time: nowLabel()
  });

  db.tickets[ticketIdx] = { ...ticket, messages };
  saveDatabase(db);

  res.json({ ticket: db.tickets[ticketIdx] });
});

app.patch("/api/tickets/:id/manage", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.isAdmin) {
    return res.status(403).json({ error: "Admin or Owner access required." });
  }

  const validStatuses = ["Open", "In Progress", "Delivered"];
  const nextStatus = String(req.body?.status || "").trim();
  const inviteLink = String(req.body?.inviteLink || "").trim();

  if (!validStatuses.includes(nextStatus)) {
    return res.status(400).json({ error: "Invalid ticket status." });
  }

  const db = ensureDatabase();
  const ticketIdx = db.tickets.findIndex((t) => t.id === req.params.id);
  if (ticketIdx === -1) {
    return res.status(404).json({ error: "Ticket not found." });
  }

  db.tickets[ticketIdx] = {
    ...db.tickets[ticketIdx],
    status: nextStatus,
    inviteLink
  };
  saveDatabase(db);

  res.json({ ticket: db.tickets[ticketIdx] });
});

app.delete("/api/tickets/:id", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.isAdmin) {
    return res.status(403).json({ error: "Admin or Owner access required." });
  }

  const db = ensureDatabase();
  const beforeLen = db.tickets.length;
  db.tickets = db.tickets.filter((t) => t.id !== req.params.id);

  if (db.tickets.length === beforeLen) {
    return res.status(404).json({ error: "Ticket not found." });
  }

  saveDatabase(db);
  res.json({ ok: true });
});

// Serve frontend
app.get("*", (req, res) => {
  if (fs.existsSync(PUBLIC_HTML)) {
    return res.sendFile(PUBLIC_HTML);
  }
  if (fs.existsSync(ROOT_HTML)) {
    return res.sendFile(ROOT_HTML);
  }
  return res.status(404).send("Frontend index.html not found.");
});

ensureDatabase();
app.listen(PORT, () => {
  console.log(`BotForge Studio running on port ${PORT}`);
});
