const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";
const LEAD_DEV_EMAIL = (process.env.LEAD_DEV_EMAIL || "dog.expert900@gmail.com").trim().toLowerCase();
const LEAD_DEV_PASSWORD = process.env.LEAD_DEV_PASSWORD || "";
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

const STAFF_RANKS = new Set([
  RANKS.SUPPORT,
  RANKS.JUNIOR_DEV,
  RANKS.SENIOR_DEV,
  RANKS.LEAD_DEV,
  RANKS.ADMIN,
  RANKS.OWNERSHIP
]);

const DEFAULT_EMAIL_RANKS = {
  [OWNER_EMAIL]: RANKS.OWNERSHIP,
  [LEAD_DEV_EMAIL]: RANKS.LEAD_DEV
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

function getFixedEmailRank(email) {
  const clean = String(email || "").trim().toLowerCase();
  return DEFAULT_EMAIL_RANKS[clean] || null;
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

  const leadDevIdx = db.users.findIndex((u) => u.email.toLowerCase() === LEAD_DEV_EMAIL);
  if (leadDevIdx >= 0) {
    db.users[leadDevIdx] = {
      ...db.users[leadDevIdx],
      ...(LEAD_DEV_PASSWORD ? { passwordHash: hashPassword(LEAD_DEV_PASSWORD) } : {}),
      rankOverride:
        db.users[leadDevIdx].rankOverride && db.users[leadDevIdx].rankOverride !== "AUTO"
          ? db.users[leadDevIdx].rankOverride
          : RANKS.LEAD_DEV
    };
  } else if (LEAD_DEV_PASSWORD) {
    db.users.push({
      id: "USR-LEADDEV",
      name: "Lead Dev",
      discord: "",
      email: LEAD_DEV_EMAIL,
      passwordHash: hashPassword(LEAD_DEV_PASSWORD),
      botsOrdered: 0,
      freeBotUsed: false,
      rankOverride: RANKS.LEAD_DEV,
      createdAt: nowLabel()
    });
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
  const fixedRank = getFixedEmailRank(user.email);
  if (fixedRank && (!user.rankOverride || user.rankOverride === "AUTO")) {
    return fixedRank;
  }
  if (user.email.toLowerCase() === OWNER_EMAIL) return RANKS.OWNERSHIP;
  if (user.rankOverride && user.rankOverride !== "AUTO") {
    return user.rankOverride;
  }
  return computeAutoRank(user.botsOrdered);
}

function isStaffRank(rankName) {
  return STAFF_RANKS.has(rankName);
}

function canManageRanks(rankName) {
  return rankName === RANKS.ADMIN || rankName === RANKS.OWNERSHIP;
}

function sanitizeUser(user) {
  const rank = resolveRank(user);
  return {
    id: user.id,
    name: user.name,
    discord: user.discord || "",
    email: user.email,
    botsOrdered: Number(user.botsOrdered) || 0,
    freeBotUsed: Boolean(user.freeBotUsed),
    rankOverride: user.rankOverride || "AUTO",
    rank,
    isStaff: isStaffRank(rank),
    canManage: canManageRanks(rank),
    createdAt: user.createdAt || ""
  };
}

const sessions = new Map();

function parseSession(req) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token || !sessions.has(token)) {
    return {
      token: null,
      user: null,
      rank: RANKS.STARTER,
      isStaff: false,
      canManage: false,
      isAdmin: false,
      isOwner: false
    };
  }

  const sess = sessions.get(token);
  const db = ensureDatabase();
  const user = sess.email
    ? db.users.find((u) => u.email.toLowerCase() === sess.email.toLowerCase()) || null
    : null;

  const userRank = user ? resolveRank(user) : sess.rankOverride || RANKS.STARTER;
  const isOwner = Boolean(user && user.email.toLowerCase() === OWNER_EMAIL) || userRank === RANKS.OWNERSHIP;
  const canManage = Boolean(sess.canManage || canManageRanks(userRank) || isOwner);
  const isStaff = Boolean(sess.isStaff || isStaffRank(userRank) || canManage);

  return {
    token,
    user,
    rank: userRank,
    isStaff,
    canManage,
    isAdmin: isStaff,
    isOwner
  };
}

function createSession({ email = null, isStaff = false, canManage = false, rankOverride = null }) {
  const token = crypto.randomBytes(24).toString("hex");
  sessions.set(token, {
    email,
    isStaff: Boolean(isStaff),
    canManage: Boolean(canManage),
    rankOverride
  });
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
    rank: ctx.rank,
    isStaff: ctx.isStaff,
    canManage: ctx.canManage,
    isAdmin: ctx.isStaff,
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

  const fixedRank = getFixedEmailRank(cleanEmail);
  const newUser = {
    id: "USR-" + Math.floor(10000 + Math.random() * 90000),
    name: String(name || "").trim() || cleanEmail.split("@")[0],
    discord: String(discord || "").trim(),
    email: cleanEmail,
    passwordHash: hashPassword(cleanPassword),
    botsOrdered: 0,
    freeBotUsed: false,
    rankOverride: fixedRank || "AUTO",
    createdAt: nowLabel()
  };

  db.users.push(newUser);
  saveDatabase(db);

  const resolved = resolveRank(newUser);
  const staff = isStaffRank(resolved);
  const manager = canManageRanks(resolved);
  const token = createSession({ email: newUser.email, isStaff: staff, canManage: manager });

  res.status(201).json({
    token,
    user: sanitizeUser(newUser),
    rank: resolved,
    isStaff: staff,
    canManage: manager,
    isAdmin: staff,
    isOwner: resolved === RANKS.OWNERSHIP
  });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPassword = String(password || "");

  const db = ensureDatabase();
  const idx = db.users.findIndex((u) => u.email.toLowerCase() === cleanEmail);
  if (idx === -1) {
    return res.status(401).json({ error: "Invalid email or password." });
  }

  const found = db.users[idx];
  if (found.passwordHash !== hashPassword(cleanPassword)) {
    return res.status(401).json({ error: "Invalid email or password." });
  }

  const fixedRank = getFixedEmailRank(found.email);
  if (fixedRank && (!found.rankOverride || found.rankOverride === "AUTO")) {
    db.users[idx] = { ...found, rankOverride: fixedRank };
    saveDatabase(db);
  }

  const activeUser = db.users[idx];
  const resolved = resolveRank(activeUser);
  const staff = isStaffRank(resolved);
  const manager = canManageRanks(resolved);
  const token = createSession({ email: activeUser.email, isStaff: staff, canManage: manager });

  res.json({
    token,
    user: sanitizeUser(activeUser),
    rank: resolved,
    isStaff: staff,
    canManage: manager,
    isAdmin: staff,
    isOwner: resolved === RANKS.OWNERSHIP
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
// STAFF / ADMIN / OWNER MANAGEMENT ROUTES
// ============================================================================
app.post("/api/admin/login", (req, res) => {
  const enteredPassword = String(req.body?.password || "");
  const db = ensureDatabase();
  const ctx = parseSession(req);

  if (enteredPassword === OWNER_PASSWORD) {
    const ownerUser = db.users.find((u) => u.email.toLowerCase() === OWNER_EMAIL);
    const token = createSession({ email: OWNER_EMAIL, isStaff: true, canManage: true });
    return res.json({
      token,
      user: ownerUser ? sanitizeUser(ownerUser) : null,
      rank: RANKS.OWNERSHIP,
      isStaff: true,
      canManage: true,
      isAdmin: true,
      isOwner: true
    });
  }

  if (enteredPassword === ADMIN_PASSWORD) {
    const email = ctx.user ? ctx.user.email : null;
    const token = createSession({ email, isStaff: true, canManage: true, rankOverride: RANKS.ADMIN });
    return res.json({
      token,
      user: ctx.user ? sanitizeUser(ctx.user) : null,
      rank: RANKS.ADMIN,
      isStaff: true,
      canManage: true,
      isAdmin: true,
      isOwner: Boolean(email && email.toLowerCase() === OWNER_EMAIL)
    });
  }

  if (LEAD_DEV_PASSWORD && enteredPassword === LEAD_DEV_PASSWORD) {
    const leadUser = db.users.find((u) => u.email.toLowerCase() === LEAD_DEV_EMAIL) || ctx.user || null;
    const sessionEmail = leadUser ? leadUser.email : LEAD_DEV_EMAIL;
    const token = createSession({
      email: sessionEmail,
      isStaff: true,
      canManage: false,
      rankOverride: RANKS.LEAD_DEV
    });
    return res.json({
      token,
      user: leadUser ? sanitizeUser(leadUser) : null,
      rank: RANKS.LEAD_DEV,
      isStaff: true,
      canManage: false,
      isAdmin: true,
      isOwner: false
    });
  }

  return res.status(401).json({ error: "Invalid password. Log in with your email account to get your assigned rank." });
});

app.get("/api/admin/users", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.isStaff) {
    return res.status(403).json({ error: "Staff access required." });
  }
  const db = ensureDatabase();
  res.json({ users: db.users.map(sanitizeUser) });
});

app.post("/api/admin/users/rank", (req, res) => {
  const ctx = parseSession(req);
  if (!ctx.canManage) {
    return res.status(403).json({ error: "Only Admin or Ownership can assign ranks." });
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
  if (!ctx.canManage) {
    return res.status(403).json({ error: "Only Admin or Ownership can change free-bot status." });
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
  if (!ctx.canManage) {
    return res.status(403).json({ error: "Admin or Ownership access required." });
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
  if (!ctx.user && !ctx.isStaff) {
    return res.status(401).json({ error: "Authentication required to view tickets." });
  }

  const db = ensureDatabase();
  const userMap = new Map(db.users.map((u) => [u.email.toLowerCase(), u]));

  const tickets = (ctx.isStaff ? db.tickets : db.tickets.filter((t) => t.userEmail.toLowerCase() === ctx.user.email.toLowerCase())).map(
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
  if (!ctx.user && !ctx.isStaff) {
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
  if (!ctx.isStaff && !isTicketOwner) {
    return res.status(403).json({ error: "Not allowed to post in this ticket." });
  }

  const role = ctx.isStaff && !isTicketOwner ? "admin" : "user";
  const senderLabel = ctx.user
    ? `${ctx.user.name} [${ctx.rank}]`
    : `BotForge Team [${ctx.rank}]`;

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
  if (!ctx.isStaff) {
    return res.status(403).json({ error: "Staff access required." });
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
  if (!ctx.canManage) {
    return res.status(403).json({ error: "Only Admin or Ownership can delete tickets." });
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
