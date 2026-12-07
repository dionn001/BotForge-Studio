const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const { Resend } = require("resend");

const app = express();
const PORT = process.env.PORT || 3000;

const MONGODB_URI = process.env.MONGODB_URI || "";
const LEAD_DEV_EMAIL = (process.env.LEAD_DEV_EMAIL || "dog.expert900@gmail.com").trim().toLowerCase();
const LEAD_DEV_PASSWORD = process.env.LEAD_DEV_PASSWORD || "";
const OWNER_EMAIL = (process.env.OWNER_EMAIL || "dionvantrimpont6@gmail.com").trim().toLowerCase();
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || "ownership 1234";

const RESEND_API_KEY = (process.env.RESEND_API_KEY || "").trim();
const MAIL_FROM = (process.env.MAIL_FROM || "BotForge Studio <onboarding@resend.dev>").trim();
const resend = RESEND_API_KEY ? new Resend(RESEND_API_KEY) : null;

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

const userSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    discord: { type: String, default: "" },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    botsOrdered: { type: Number, default: 0 },
    freeBotUsed: { type: Boolean, default: false },
    rankOverride: { type: String, default: "AUTO" },
    banned: { type: Boolean, default: false },
    banReason: { type: String, default: "" },
    createdAt: { type: String, default: "" }
  },
  { versionKey: false }
);

const sessionSchema = new mongoose.Schema(
  {
    token: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 }
  },
  { versionKey: false }
);

const messageSchema = new mongoose.Schema(
  {
    id: String,
    sender: String,
    role: String,
    text: String,
    time: String
  },
  { _id: false }
);

const ticketSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    userEmail: { type: String, required: true, lowercase: true },
    userName: { type: String, required: true },
    userDiscord: { type: String, default: "" },
    userRank: { type: String, default: RANKS.STARTER },
    botType: { type: String, default: "Custom Bot" },
    priority: { type: String, default: "Normal" },
    serverName: { type: String, default: "Not specified" },
    price: { type: String, default: "$0.00 (Free)" },
    status: { type: String, default: "Open" },
    inviteLink: { type: String, default: "" },
    createdAt: { type: String, default: "" },
    messages: { type: [messageSchema], default: [] }
  },
  { versionKey: false }
);

const stateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    maintenance: {
      enabled: { type: Boolean, default: false },
      reason: { type: String, default: "Scheduled system & bot hosting maintenance." },
      updatedAt: { type: String, default: "" }
    }
  },
  { versionKey: false }
);

const UserModel = mongoose.model("User", userSchema);
const SessionModel = mongoose.model("Session", sessionSchema);
const TicketModel = mongoose.model("Ticket", ticketSchema);
const StateModel = mongoose.model("AppState", stateSchema);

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

function defaultMaintenance() {
  return {
    enabled: false,
    reason: "Scheduled system & bot hosting maintenance.",
    updatedAt: ""
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendWelcomeEmail(user) {
  if (!resend) {
    console.log("Welcome email skipped: RESEND_API_KEY is not configured.");
    return;
  }

  const safeName = escapeHtml(user.name);
  const safeEmail = escapeHtml(user.email);

  try {
    await resend.emails.send({
      from: MAIL_FROM,
      to: user.email,
      subject: "Welkom bij BotForge Studio — Je account is klaar!",
      html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827; max-width: 560px; margin: 0 auto;">
          <h2 style="margin-bottom: 8px;">Welkom bij BotForge Studio, ${safeName}!</h2>
          <p>Je account (<strong>${safeEmail}</strong>) is succesvol aangemaakt.</p>
          <p>Wat je nu kunt doen:</p>
          <ul>
            <li>Je <strong>eerste custom Discord-bot is gratis ($0.00)</strong>, extra bots zijn $1.00.</li>
            <li>Wij regelen de hosting voor je bot.</li>
            <li>Open een ticket in het portaal om je wensen door te geven.</li>
          </ul>
          <p style="color: #6b7280; font-size: 13px; margin-top: 24px;">BotForge Studio Team</p>
        </div>
      `,
      text: `Welkom bij BotForge Studio, ${user.name}!\n\nJe account (${user.email}) is aangemaakt. Je eerste bot is $0.00, extra bots zijn $1.00 en wij regelen de hosting.`
    });
  } catch (err) {
    console.error("Failed to send welcome email:", err.message);
  }
}

async function ensureSeedData() {
  let stateDoc = await StateModel.findOne({ key: "global" });
  if (!stateDoc) {
    stateDoc = await StateModel.create({ key: "global", maintenance: defaultMaintenance() });
  }

  const ownerDoc = await UserModel.findOne({ email: OWNER_EMAIL });
  if (!ownerDoc) {
    await UserModel.create({
      id: "USR-OWNER",
      name: "Dion (Owner)",
      discord: "owner",
      email: OWNER_EMAIL,
      passwordHash: hashPassword(OWNER_PASSWORD),
      botsOrdered: 0,
      freeBotUsed: false,
      rankOverride: RANKS.OWNERSHIP,
      banned: false,
      banReason: "",
      createdAt: nowLabel()
    });
  } else {
    ownerDoc.passwordHash = hashPassword(OWNER_PASSWORD);
    ownerDoc.rankOverride = RANKS.OWNERSHIP;
    ownerDoc.banned = false;
    ownerDoc.banReason = "";
    await ownerDoc.save();
  }

  if (LEAD_DEV_PASSWORD) {
    const leadDoc = await UserModel.findOne({ email: LEAD_DEV_EMAIL });
    if (!leadDoc) {
      await UserModel.create({
        id: "USR-LEADDEV",
        name: "Lead Dev",
        discord: "",
        email: LEAD_DEV_EMAIL,
        passwordHash: hashPassword(LEAD_DEV_PASSWORD),
        botsOrdered: 0,
        freeBotUsed: false,
        rankOverride: RANKS.LEAD_DEV,
        banned: false,
        banReason: "",
        createdAt: nowLabel()
      });
    } else {
      leadDoc.passwordHash = hashPassword(LEAD_DEV_PASSWORD);
      if (!leadDoc.rankOverride || leadDoc.rankOverride === "AUTO") {
        leadDoc.rankOverride = RANKS.LEAD_DEV;
      }
      await leadDoc.save();
    }
  }

  return stateDoc.maintenance || defaultMaintenance();
}

function resolveRank(user) {
  if (!user) return RANKS.STARTER;
  if (user.email.toLowerCase() === OWNER_EMAIL) return RANKS.OWNERSHIP;
  const fixedRank = getFixedEmailRank(user.email);
  if (fixedRank && (!user.rankOverride || user.rankOverride === "AUTO")) {
    return fixedRank;
  }
  if (user.rankOverride && user.rankOverride !== "AUTO") {
    return user.rankOverride;
  }
  return RANKS.STARTER;
}

function isStaffRank(rankName) {
  return STAFF_RANKS.has(rankName);
}

function isOwnerUser(user) {
  if (!user) return false;
  return user.email.toLowerCase() === OWNER_EMAIL || resolveRank(user) === RANKS.OWNERSHIP;
}

function sanitizeUser(user) {
  const rank = resolveRank(user);
  const owner = isOwnerUser(user);
  return {
    id: user.id,
    name: user.name,
    discord: user.discord || "",
    email: user.email,
    botsOrdered: Number(user.botsOrdered) || 0,
    freeBotUsed: Boolean(user.freeBotUsed),
    rankOverride: user.rankOverride || "AUTO",
    rank,
    banned: Boolean(user.banned),
    banReason: user.banReason || "",
    isStaff: isStaffRank(rank),
    canManage: owner,
    isOwner: owner,
    createdAt: user.createdAt || ""
  };
}

async function revokeSessionsForEmail(email) {
  const target = String(email || "").trim().toLowerCase();
  if (!target) return;
  await SessionModel.deleteMany({ email: target });
}

async function createSession({ email }) {
  const token = crypto.randomBytes(24).toString("hex");
  const cleanEmail = String(email || "").trim().toLowerCase();
  await SessionModel.create({ token, email: cleanEmail });
  return token;
}

async function parseSession(req) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return {
      token: null,
      user: null,
      rank: RANKS.STARTER,
      isStaff: false,
      canManage: false,
      isAdmin: false,
      isOwner: false,
      banned: false,
      banReason: ""
    };
  }

  const sess = await SessionModel.findOne({ token }).lean();
  if (!sess) {
    return {
      token: null,
      user: null,
      rank: RANKS.STARTER,
      isStaff: false,
      canManage: false,
      isAdmin: false,
      isOwner: false,
      banned: false,
      banReason: ""
    };
  }

  const user = sess.email
    ? await UserModel.findOne({ email: sess.email.toLowerCase() }).lean()
    : null;

  if (!user) {
    await SessionModel.deleteOne({ token });
    return {
      token: null,
      user: null,
      rank: RANKS.STARTER,
      isStaff: false,
      canManage: false,
      isAdmin: false,
      isOwner: false,
      banned: false,
      banReason: ""
    };
  }

  if (user.banned) {
    await SessionModel.deleteOne({ token });
    return {
      token: null,
      user: null,
      rank: RANKS.STARTER,
      isStaff: false,
      canManage: false,
      isAdmin: false,
      isOwner: false,
      banned: true,
      banReason: user.banReason || "Your account has been banned."
    };
  }

  const userRank = resolveRank(user);
  const owner = isOwnerUser(user);
  const staff = isStaffRank(userRank) || owner;

  return {
    token,
    user,
    rank: userRank,
    isStaff: staff,
    canManage: owner,
    isAdmin: staff,
    isOwner: owner,
    banned: false,
    banReason: ""
  };
}

app.use((req, res, next) => {
  if (req.path.startsWith("/api/") && mongoose.connection.readyState !== 1) {
    return res.status(503).json({ error: "Database is starting up. Please try again in a moment." });
  }
  return next();
});

app.get("/api/session", async (req, res) => {
  const stateDoc = await StateModel.findOne({ key: "global" }).lean();
  const ctx = await parseSession(req);
  res.json({
    authenticated: Boolean(ctx.user),
    user: ctx.user ? sanitizeUser(ctx.user) : null,
    rank: ctx.rank,
    isStaff: ctx.isStaff,
    canManage: ctx.canManage,
    isAdmin: ctx.isStaff,
    isOwner: ctx.isOwner,
    banned: ctx.banned,
    banReason: ctx.banReason,
    maintenance: stateDoc?.maintenance || defaultMaintenance()
  });
});

app.post("/api/auth/register", async (req, res) => {
  const { name, discord, email, password } = req.body || {};
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPassword = String(password || "");

  if (!cleanEmail || !cleanPassword || cleanPassword.length < 4) {
    return res.status(400).json({ error: "Valid email and password (min 4 chars) are required." });
  }

  const existing = await UserModel.findOne({ email: cleanEmail });
  if (existing) {
    if (existing.banned) {
      return res.status(403).json({
        error: `This email is banned.${existing.banReason ? ` Reason: ${existing.banReason}` : ""}`
      });
    }
    return res.status(409).json({ error: "An account with this email already exists." });
  }

  const fixedRank = getFixedEmailRank(cleanEmail);
  const newUser = await UserModel.create({
    id: "USR-" + Math.floor(10000 + Math.random() * 90000),
    name: String(name || "").trim() || cleanEmail.split("@")[0],
    discord: String(discord || "").trim(),
    email: cleanEmail,
    passwordHash: hashPassword(cleanPassword),
    botsOrdered: 0,
    freeBotUsed: false,
    rankOverride: fixedRank || "AUTO",
    banned: false,
    banReason: "",
    createdAt: nowLabel()
  });

  await sendWelcomeEmail(newUser);

  const resolved = resolveRank(newUser);
  const staff = isStaffRank(resolved);
  const owner = isOwnerUser(newUser);
  const token = await createSession({ email: newUser.email });

  res.status(201).json({
    token,
    user: sanitizeUser(newUser),
    rank: resolved,
    isStaff: staff,
    canManage: owner,
    isAdmin: staff,
    isOwner: owner
  });
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPassword = String(password || "");

  const found = await UserModel.findOne({ email: cleanEmail });
  if (!found || found.passwordHash !== hashPassword(cleanPassword)) {
    return res.status(401).json({ error: "Invalid email or password." });
  }

  if (found.banned) {
    return res.status(403).json({
      error: `Your account is banned.${found.banReason ? ` Reason: ${found.banReason}` : ""}`
    });
  }

  const fixedRank = getFixedEmailRank(found.email);
  if (fixedRank && (!found.rankOverride || found.rankOverride === "AUTO")) {
    found.rankOverride = fixedRank;
    await found.save();
  }

  const resolved = resolveRank(found);
  const staff = isStaffRank(resolved);
  const owner = isOwnerUser(found);
  const token = await createSession({ email: found.email });

  res.json({
    token,
    user: sanitizeUser(found),
    rank: resolved,
    isStaff: staff,
    canManage: owner,
    isAdmin: staff,
    isOwner: owner
  });
});

app.post("/api/auth/logout", async (req, res) => {
  const ctx = await parseSession(req);
  if (ctx.token) {
    await SessionModel.deleteOne({ token: ctx.token });
  }
  res.json({ ok: true });
});

app.put("/api/profile", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.user) {
    return res.status(401).json({ error: "Please log in first." });
  }

  const stateDoc = await StateModel.findOne({ key: "global" }).lean();
  if (stateDoc?.maintenance?.enabled && !ctx.isOwner) {
    return res.status(503).json({
      error: stateDoc.maintenance.reason || "Platform is currently in maintenance mode."
    });
  }

  const cleanName = String(req.body?.name || "").trim();
  const cleanDiscord = String(req.body?.discord || "").trim();
  if (!cleanName) {
    return res.status(400).json({ error: "Display name cannot be empty." });
  }

  const updated = await UserModel.findOneAndUpdate(
    { email: ctx.user.email.toLowerCase() },
    { name: cleanName, discord: cleanDiscord },
    { new: true }
  );
  if (!updated) {
    return res.status(404).json({ error: "User not found." });
  }

  res.json({ user: sanitizeUser(updated) });
});

app.post("/api/admin/login", async (req, res) => {
  const enteredPassword = String(req.body?.password || "");

  if (LEAD_DEV_PASSWORD && enteredPassword === LEAD_DEV_PASSWORD) {
    const leadUser = await UserModel.findOne({ email: LEAD_DEV_EMAIL }).lean();
    if (!leadUser || leadUser.banned) {
      return res.status(403).json({ error: "Lead Dev account unavailable." });
    }
    const token = await createSession({ email: leadUser.email });
    return res.json({
      token,
      user: sanitizeUser(leadUser),
      rank: RANKS.LEAD_DEV,
      isStaff: true,
      canManage: false,
      isAdmin: true,
      isOwner: false
    });
  }

  return res.status(401).json({
    error: "Password unlock is disabled for Owner. Sign in with your email account instead."
  });
});

app.post("/api/admin/maintenance", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.isOwner) {
    return res.status(403).json({ error: "Only Ownership can toggle maintenance mode." });
  }

  const enabled = Boolean(req.body?.enabled);
  const reason = String(req.body?.reason || "").trim() || "Scheduled system & bot hosting maintenance.";
  const maintenance = { enabled, reason, updatedAt: nowLabel() };

  await StateModel.findOneAndUpdate(
    { key: "global" },
    { key: "global", maintenance },
    { upsert: true, new: true }
  );

  res.json({ maintenance });
});

app.get("/api/admin/users", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.isStaff) {
    return res.status(403).json({ error: "Staff access required." });
  }
  const users = await UserModel.find({}).lean();
  res.json({ users: users.map(sanitizeUser) });
});

app.post("/api/admin/users/rank", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.isOwner) {
    return res.status(403).json({ error: "Only Ownership can assign ranks." });
  }

  const targetEmail = String(req.body?.email || "").trim().toLowerCase();
  const rank = String(req.body?.rank || "AUTO").trim();

  if (!targetEmail) {
    return res.status(400).json({ error: "Target email is required." });
  }
  if (targetEmail === OWNER_EMAIL && rank !== RANKS.OWNERSHIP) {
    return res.status(400).json({ error: "The main Owner account always keeps Ownership." });
  }

  const updated = await UserModel.findOneAndUpdate(
    { email: targetEmail },
    { rankOverride: rank },
    { new: true }
  );
  if (!updated) {
    return res.status(404).json({ error: "No user found with that email." });
  }

  res.json({ user: sanitizeUser(updated) });
});

app.post("/api/admin/users/ban", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.isOwner) {
    return res.status(403).json({ error: "Only Ownership can ban or unban users." });
  }

  const targetEmail = String(req.body?.email || "").trim().toLowerCase();
  const banned = Boolean(req.body?.banned);
  const banReason = String(req.body?.reason || "").trim();

  if (!targetEmail) {
    return res.status(400).json({ error: "Target email is required." });
  }
  if (targetEmail === OWNER_EMAIL) {
    return res.status(400).json({ error: "The main Owner account cannot be banned." });
  }

  const updated = await UserModel.findOneAndUpdate(
    { email: targetEmail },
    { banned, banReason: banned ? (banReason || "Banned by Owner") : "" },
    { new: true }
  );
  if (!updated) {
    return res.status(404).json({ error: "No user found with that email." });
  }

  if (banned) {
    await revokeSessionsForEmail(targetEmail);
  }

  res.json({ user: sanitizeUser(updated) });
});

app.post("/api/admin/users/free-bot", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.isOwner) {
    return res.status(403).json({ error: "Only Ownership can change free-bot status." });
  }

  const targetEmail = String(req.body?.email || "").trim().toLowerCase();
  const freeBotUsed = Boolean(req.body?.freeBotUsed);

  if (!targetEmail) {
    return res.status(400).json({ error: "Target email is required." });
  }

  const updated = await UserModel.findOneAndUpdate(
    { email: targetEmail },
    { freeBotUsed },
    { new: true }
  );
  if (!updated) {
    return res.status(404).json({ error: "No user found with that email." });
  }

  res.json({ user: sanitizeUser(updated) });
});

app.get("/api/admin/backup", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.isOwner) {
    return res.status(403).json({ error: "Ownership access required." });
  }
  const [users, tickets, stateDoc] = await Promise.all([
    UserModel.find({}).lean(),
    TicketModel.find({}).lean(),
    StateModel.findOne({ key: "global" }).lean()
  ]);
  res.json({
    exportedAt: new Date().toISOString(),
    users: users.map(sanitizeUser),
    tickets,
    maintenance: stateDoc?.maintenance || defaultMaintenance()
  });
});

app.post("/api/admin/reset-data", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.isOwner) {
    return res.status(403).json({ error: "Only the Owner account can reset all platform data." });
  }

  await Promise.all([
    UserModel.deleteMany({ email: { $ne: OWNER_EMAIL } }),
    SessionModel.deleteMany({ email: { $ne: OWNER_EMAIL } }),
    TicketModel.deleteMany({}),
    StateModel.findOneAndUpdate(
      { key: "global" },
      { key: "global", maintenance: defaultMaintenance() },
      { upsert: true }
    )
  ]);

  const remainingUsers = await UserModel.find({}).lean();
  res.json({ ok: true, users: remainingUsers.map(sanitizeUser), tickets: [] });
});

app.get("/api/tickets", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.user && !ctx.isStaff) {
    return res.status(401).json({ error: "Authentication required to view tickets." });
  }

  const [users, rawTickets] = await Promise.all([
    UserModel.find({}).lean(),
    ctx.isStaff
      ? TicketModel.find({}).lean()
      : TicketModel.find({ userEmail: ctx.user.email.toLowerCase() }).lean()
  ]);

  const userMap = new Map(users.map((u) => [u.email.toLowerCase(), u]));
  const tickets = rawTickets.map((t) => {
    const ownerOfTicket = userMap.get(t.userEmail.toLowerCase());
    return {
      ...t,
      userRank: ownerOfTicket ? resolveRank(ownerOfTicket) : t.userRank || RANKS.STARTER,
      userBanned: Boolean(ownerOfTicket && ownerOfTicket.banned)
    };
  });

  res.json({ tickets });
});

app.post("/api/tickets", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.user) {
    return res.status(401).json({ error: "Please log in to create a ticket." });
  }

  const stateDoc = await StateModel.findOne({ key: "global" }).lean();
  if (stateDoc?.maintenance?.enabled && !ctx.isOwner) {
    return res.status(503).json({
      error: stateDoc.maintenance.reason || "New tickets are paused during maintenance mode."
    });
  }

  const botType = String(req.body?.botType || "Custom Bot").trim();
  const priority = req.body?.priority === "High" ? "High" : "Normal";
  const serverName = String(req.body?.serverName || "").trim() || "Not specified";
  const description = String(req.body?.description || "").trim();

  if (!description) {
    return res.status(400).json({ error: "Please describe your bot features." });
  }

  const currentUser = await UserModel.findOne({ email: ctx.user.email.toLowerCase() });
  if (!currentUser) {
    return res.status(404).json({ error: "User account not found." });
  }
  if (currentUser.banned) {
    return res.status(403).json({ error: "Your account is banned from creating tickets." });
  }

  const isFree = !currentUser.freeBotUsed;
  const price = isFree ? "$0.00 (Free)" : "$1.00";
  const rank = resolveRank(currentUser);
  const stamp = nowLabel();
  const id = "BF-" + Math.floor(100000 + Math.random() * 900000);

  const ticket = await TicketModel.create({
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
  });

  currentUser.botsOrdered = (Number(currentUser.botsOrdered) || 0) + 1;
  currentUser.freeBotUsed = true;
  await currentUser.save();

  res.status(201).json({
    ticket,
    user: sanitizeUser(currentUser)
  });
});

app.post("/api/tickets/:id/messages", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.user && !ctx.isStaff) {
    return res.status(401).json({ error: "Authentication required." });
  }

  const stateDoc = await StateModel.findOne({ key: "global" }).lean();
  if (stateDoc?.maintenance?.enabled && !ctx.isOwner) {
    return res.status(503).json({
      error: stateDoc.maintenance.reason || "Ticket chat is paused during maintenance mode."
    });
  }

  const text = String(req.body?.text || "").trim();
  if (!text) {
    return res.status(400).json({ error: "Message text cannot be empty." });
  }

  const ticket = await TicketModel.findOne({ id: req.params.id });
  if (!ticket) {
    return res.status(404).json({ error: "Ticket not found." });
  }

  const isTicketOwner = ctx.user && ticket.userEmail.toLowerCase() === ctx.user.email.toLowerCase();
  if (!ctx.isStaff && !isTicketOwner) {
    return res.status(403).json({ error: "Not allowed to post in this ticket." });
  }

  const role = ctx.isStaff && !isTicketOwner ? "admin" : "user";
  const senderLabel = ctx.user
    ? `${ctx.user.name} [${ctx.rank}]`
    : `BotForge Team [${ctx.rank}]`;

  ticket.messages.push({
    id: "MSG-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
    sender: senderLabel,
    role,
    text,
    time: nowLabel()
  });
  await ticket.save();

  res.json({ ticket });
});

app.patch("/api/tickets/:id/manage", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.isStaff) {
    return res.status(403).json({ error: "Staff access required." });
  }

  const validStatuses = ["Open", "In Progress", "Delivered"];
  const nextStatus = String(req.body?.status || "").trim();
  const inviteLink = String(req.body?.inviteLink || "").trim();

  if (!validStatuses.includes(nextStatus)) {
    return res.status(400).json({ error: "Invalid ticket status." });
  }

  const ticket = await TicketModel.findOneAndUpdate(
    { id: req.params.id },
    { status: nextStatus, inviteLink },
    { new: true }
  );
  if (!ticket) {
    return res.status(404).json({ error: "Ticket not found." });
  }

  res.json({ ticket });
});

app.delete("/api/tickets/:id", async (req, res) => {
  const ctx = await parseSession(req);
  if (!ctx.isOwner) {
    return res.status(403).json({ error: "Only Ownership can delete tickets." });
  }

  const deleted = await TicketModel.findOneAndDelete({ id: req.params.id });
  if (!deleted) {
    return res.status(404).json({ error: "Ticket not found." });
  }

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

async function startServer() {
  if (!MONGODB_URI) {
    throw new Error("MONGODB_URI environment variable is missing.");
  }
  await mongoose.connect(MONGODB_URI);
  await ensureSeedData();
  app.listen(PORT, () => {
    console.log(`BotForge Studio running on port ${PORT} with MongoDB`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err.message);
  process.exit(1);
});
