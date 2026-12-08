const express = require("express");
const mongoose = require("mongoose");
const crypto = require("crypto");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.set("trust proxy", true);
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ==========================================
// ENVIRONMENT CONFIGURATION
// ==========================================
const MONGODB_URI = process.env.MONGODB_URI;
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const MAIL_FROM = process.env.MAIL_FROM || "BotForge Studio <onboarding@resend.dev>";
const APP_BASE_URL = process.env.APP_BASE_URL || "https://botforge-studio.onrender.com";

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || "";
const LEAD_DEV_EMAIL = (process.env.LEAD_DEV_EMAIL || "").trim().toLowerCase();

const OWNER_EMAILS = String(process.env.OWNER_EMAIL || "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || "";
const DISCORD_CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || "";
const DISCORD_REDIRECT_URI =
  process.env.DISCORD_REDIRECT_URI ||
  "https://botforge-studio.onrender.com/api/auth/discord/callback";

const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

const APPLYABLE_ROLES = [
  "Support",
  "Junior Developer",
  "Senior Dev",
  "Lead Dev",
  "Moderator",
  "Hosting & Bot Ops"
];

const VALID_RANKS = [
  "Starter",
  "Builder",
  "Pro Community",
  "VIP Partner",
  "Support",
  "Moderator",
  "Hosting & Bot Ops",
  "Junior Developer",
  "Senior Dev",
  "Lead Dev",
  "Director",
  "Ownership"
];

const STAFF_RANKS = [
  "Support",
  "Moderator",
  "Hosting & Bot Ops",
  "Junior Developer",
  "Senior Dev",
  "Lead Dev",
  "Director",
  "Ownership"
];

const JUNIOR_DEV_PLUS_RANKS = [
  "Junior Developer",
  "Senior Dev",
  "Lead Dev",
  "Director",
  "Ownership"
];

const TICKET_STATUSES = [
  "Open",
  "In Progress",
  "Delivered",
  "Accepted",
  "Rejected",
  "Closed"
];

const BAN_DURATIONS_MS = {
  perm: null,
  "10m": 10 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000
};

// ==========================================
// MONGOOSE SCHEMAS & MODELS
// ==========================================
const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, default: "" },
  discord: { type: String, default: "", trim: true },
  discordId: { type: String, default: "", index: true },
  lastIp: { type: String, default: "", index: true },
  rank: { type: String, enum: VALID_RANKS, default: "Starter" },
  botsOrdered: { type: Number, default: 0 },
  freeBotUsed: { type: Boolean, default: false },
  banned: { type: Boolean, default: false },
  banReason: { type: String, default: "" },
  banType: { type: String, enum: ["none", "perm", "temp"], default: "none" },
  banExpiresAt: { type: Date, default: null },
  resetPasswordTokenHash: { type: String, default: "" },
  resetPasswordExpiresAt: { type: Date, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() }
});

const bannedEntitySchema = new mongoose.Schema({
  type: { type: String, enum: ["ip", "discordId"], required: true },
  value: { type: String, required: true, trim: true },
  reason: { type: String, default: "Violation of platform rules" },
  banType: { type: String, enum: ["perm", "temp"], default: "perm" },
  expiresAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
});
bannedEntitySchema.index({ type: 1, value: 1 }, { unique: true });

const sessionSchema = new mongoose.Schema({
  token: { type: String, required: true, unique: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  email: { type: String, default: "" },
  isStaffSession: { type: Boolean, default: false },
  staffRank: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 }
});

const messageSchema = new mongoose.Schema(
  {
    sender: { type: String, required: true },
    role: { type: String, enum: ["user", "admin", "system"], default: "user" },
    text: { type: String, required: true },
    time: {
      type: String,
      default: () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    }
  },
  { _id: false }
);

const ticketSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  ticketKind: { type: String, enum: ["bot", "staff"], default: "bot" },
  staffRole: { type: String, default: "" },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  userName: { type: String, required: true },
  userEmail: { type: String, required: true },
  userDiscord: { type: String, default: "" },
  userRank: { type: String, default: "Starter" },
  userBanned: { type: Boolean, default: false },
  botType: { type: String, required: true },
  priority: { type: String, default: "Normal" },
  serverName: { type: String, default: "" },
  description: { type: String, required: true },
  price: { type: String, default: "$0.00" },
  status: { type: String, enum: TICKET_STATUSES, default: "Open" },
  inviteLink: { type: String, default: "" },
  messages: { type: [messageSchema], default: [] },
  createdAt: { type: String, default: () => new Date().toLocaleString("en-GB") }
});

const maintenanceSchema = new mongoose.Schema({
  key: { type: String, default: "global", unique: true },
  enabled: { type: Boolean, default: false },
  reason: { type: String, default: "Scheduled system & bot hosting maintenance." },
  ticketsOpensAt: { type: Date, default: () => new Date(Date.now() + FOUR_HOURS_MS) },
  updatedAt: { type: String, default: "" }
});

const UserModel = mongoose.model("User", userSchema);
const BannedEntityModel = mongoose.model("BannedEntity", bannedEntitySchema);
const SessionModel = mongoose.model("Session", sessionSchema);
const TicketModel = mongoose.model("Ticket", ticketSchema);
const MaintenanceModel = mongoose.model("Maintenance", maintenanceSchema);

// ==========================================
// HELPERS & PERMISSIONS
// ==========================================
function safeEqualString(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!password || !storedHash || !storedHash.includes(":")) return false;
  const [salt, key] = storedHash.split(":");
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  if (derivedBuf.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, keyBuf);
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const map = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > -1) {
      const k = decodeURIComponent(part.slice(0, idx).trim());
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      map[k] = v;
    }
  }
  return map;
}

function extractToken(req) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req);
  return (cookies.botforge_session || "").trim();
}

function setSessionCookie(res, token, req) {
  const isHttps =
    req.secure ||
    req.headers["x-forwarded-proto"] === "https" ||
    DISCORD_REDIRECT_URI.startsWith("https://");

  res.cookie("botforge_session", token, {
    httpOnly: false,
    sameSite: "lax",
    secure: Boolean(isHttps),
    path: "/",
    maxAge: 30 * 24 * 60 * 60 * 1000
  });
}

function clearSessionCookie(res) {
  res.clearCookie("botforge_session", {
    httpOnly: false,
    sameSite: "lax",
    path: "/"
  });
}

function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim().replace(/^::ffff:/, "");
  }
  return String(req.ip || req.socket?.remoteAddress || "").trim().replace(/^::ffff:/, "");
}

function isOwnerEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();
  return Boolean(normalized && OWNER_EMAILS.includes(normalized));
}

function isProtectedOwnerUser(user) {
  if (!user) return false;
  return user.rank === "Ownership" || isOwnerEmail(user.email);
}

function hasJuniorDevPlusPermission(auth) {
  if (!auth) return false;
  if (auth.isOwner) return true;
  const normalizedRank = auth.rank === "Admin" ? "Director" : auth.rank || "";
  return Boolean(auth.isAdmin && JUNIOR_DEV_PLUS_RANKS.includes(normalizedRank));
}

function parseBanDuration(durationKey) {
  const key = String(durationKey || "perm");
  const ms = Object.prototype.hasOwnProperty.call(BAN_DURATIONS_MS, key)
    ? BAN_DURATIONS_MS[key]
    : null;
  if (!ms) {
    return { banType: "perm", expiresAt: null };
  }
  return { banType: "temp", expiresAt: new Date(Date.now() + ms) };
}

async function clearExpiredUserBanIfNeeded(user) {
  if (!user) return user;
  if (isProtectedOwnerUser(user)) {
    if (user.banned) {
      user.banned = false;
      user.banReason = "";
      user.banType = "none";
      user.banExpiresAt = null;
      await user.save();
    }
    return user;
  }
  if (!user.banned) return user;
  if (user.banType === "temp" && user.banExpiresAt && new Date(user.banExpiresAt) <= new Date()) {
    user.banned = false;
    user.banReason = "";
    user.banType = "none";
    user.banExpiresAt = null;
    await user.save();
    await TicketModel.updateMany({ userEmail: user.email }, { userBanned: false });
  }
  return user;
}

async function checkIpOrDiscordBan(req, discordId = "") {
  const ip = getClientIp(req);
  const cleanDiscordId = String(discordId || "").trim();

  const queries = [];
  if (ip) queries.push({ type: "ip", value: ip });
  if (cleanDiscordId) queries.push({ type: "discordId", value: cleanDiscordId });
  if (queries.length === 0) return null;

  const matches = await BannedEntityModel.find({ $or: queries }).lean();
  const now = new Date();

  for (const entry of matches) {
    if (entry.banType === "temp" && entry.expiresAt && new Date(entry.expiresAt) <= now) {
      await BannedEntityModel.deleteOne({ _id: entry._id });
      continue;
    }
    return {
      reason: entry.reason || "Violation of platform rules",
      banType: entry.banType === "temp" ? "temp" : "perm",
      banExpiresAt: entry.expiresAt ? new Date(entry.expiresAt).toISOString() : null
    };
  }

  return null;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendWelcomeEmail(toEmail, name) {
  if (!RESEND_API_KEY || !toEmail || toEmail.endsWith("@discord.local")) return;
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: MAIL_FROM,
        to: [toEmail],
        subject: "Welcome to BotForge Studio!",
        html: `
          <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111;">
            <h2>Welcome to BotForge Studio, ${escapeHtml(name || "user")}!</h2>
            <p>Your account is ready. Your first custom Discord bot is <strong>$0.00</strong> and additional bots are <strong>$1.00</strong>.</p>
            <p>We handle hosting for you — open a ticket in the portal whenever you are ready.</p>
          </div>
        `
      })
    });
  } catch (err) {
    console.error("Failed to send welcome email:", err);
  }
}

async function sendPasswordResetEmail(toEmail, name, resetUrl) {
  if (!RESEND_API_KEY || !toEmail || toEmail.endsWith("@discord.local")) return;
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: MAIL_FROM,
        to: [toEmail],
        subject: "Reset your password — BotForge Studio",
        html: `
          <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111;">
            <h2>Reset your BotForge Studio password</h2>
            <p>Hi ${escapeHtml(name || "there")},</p>
            <p>Click the link below within 1 hour to set a new password:</p>
            <p><a href="${escapeHtml(resetUrl)}">${escapeHtml(resetUrl)}</a></p>
          </div>
        `
      })
    });
  } catch (err) {
    console.error("Failed to send password reset email:", err);
  }
}

async function getMaintenanceState() {
  let doc = await MaintenanceModel.findOne({ key: "global" });
  if (!doc) {
    doc = await MaintenanceModel.create({
      key: "global",
      enabled: false,
      reason: "Scheduled system & bot hosting maintenance.",
      ticketsOpensAt: new Date(Date.now() + FOUR_HOURS_MS),
      updatedAt: ""
    });
  } else if (!doc.ticketsOpensAt) {
    doc.ticketsOpensAt = new Date(Date.now() + FOUR_HOURS_MS);
    await doc.save();
  }

  const opensAtDate = new Date(doc.ticketsOpensAt);
  const remainingMs = Math.max(0, opensAtDate.getTime() - Date.now());

  return {
    enabled: Boolean(doc.enabled),
    reason: doc.reason || "Scheduled system & bot hosting maintenance.",
    updatedAt: doc.updatedAt || "",
    ticketsOpensAt: opensAtDate.toISOString(),
    ticketsOpen: remainingMs <= 0,
    remainingMs
  };
}

async function ensureOwnerUser(requestedEmail = "", clientIp = "") {
  const cleanRequested = String(requestedEmail || "").trim().toLowerCase();
  const targetEmail = isOwnerEmail(cleanRequested)
    ? cleanRequested
    : OWNER_EMAILS[0] || "owner@botforge.local";

  const localPart = targetEmail.split("@")[0] || "Owner";
  const defaultName =
    localPart
      .split(/[._-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ") || "Owner";

  let user = await UserModel.findOne({ email: targetEmail });
  if (!user) {
    user = await UserModel.create({
      name: defaultName,
      email: targetEmail,
      lastIp: clientIp,
      rank: "Ownership",
      banned: false,
      banReason: "",
      banType: "none",
      banExpiresAt: null
    });
  } else {
    user.rank = "Ownership";
    user.banned = false;
    user.banReason = "";
    user.banType = "none";
    user.banExpiresAt = null;
    if (clientIp) user.lastIp = clientIp;
    await user.save();
  }

  return user;
}

async function resolveAuth(req) {
  const maintenance = await getMaintenanceState();
  const token = extractToken(req);

  const ipOnlyBan = await checkIpOrDiscordBan(req);
  if (ipOnlyBan) {
    if (token) {
      await SessionModel.deleteOne({ token });
    }
    return {
      token: "",
      user: null,
      rank: "Starter",
      isAdmin: false,
      canManage: false,
      canManageMaintenance: false,
      isOwner: false,
      banned: true,
      banReason: ipOnlyBan.reason,
      banType: ipOnlyBan.banType,
      banExpiresAt: ipOnlyBan.banExpiresAt,
      maintenance
    };
  }

  if (!token) {
    return {
      token: "",
      user: null,
      rank: "Starter",
      isAdmin: false,
      canManage: false,
      canManageMaintenance: false,
      isOwner: false,
      banned: false,
      banReason: "",
      banType: "none",
      banExpiresAt: null,
      maintenance
    };
  }

  const session = await SessionModel.findOne({ token });
  if (!session) {
    return {
      token,
      user: null,
      rank: "Starter",
      isAdmin: false,
      canManage: false,
      canManageMaintenance: false,
      isOwner: false,
      banned: false,
      banReason: "",
      banType: "none",
      banExpiresAt: null,
      maintenance
    };
  }

  if (session.isStaffSession) {
    const staffRank = session.staffRank === "Admin" ? "Director" : session.staffRank || "Lead Dev";
    const isOwner = staffRank === "Ownership";
    const linkedUser = session.userId ? await UserModel.findById(session.userId).lean() : null;

    return {
      token,
      user: linkedUser
        ? {
            id: String(linkedUser._id),
            name: linkedUser.name,
            email: linkedUser.email,
            discord: linkedUser.discord || "",
            discordId: linkedUser.discordId || "",
            rank: isOwner ? "Ownership" : staffRank,
            botsOrdered: linkedUser.botsOrdered || 0,
            freeBotUsed: Boolean(linkedUser.freeBotUsed),
            banned: false
          }
        : null,
      rank: staffRank,
      isAdmin: true,
      canManage: true,
      canManageMaintenance: isOwner || JUNIOR_DEV_PLUS_RANKS.includes(staffRank),
      isOwner,
      banned: false,
      banReason: "",
      banType: "none",
      banExpiresAt: null,
      maintenance
    };
  }

  let user = session.userId
    ? await UserModel.findById(session.userId)
    : await UserModel.findOne({ email: session.email });

  if (!user) {
    await SessionModel.deleteOne({ token });
    return {
      token,
      user: null,
      rank: "Starter",
      isAdmin: false,
      canManage: false,
      canManageMaintenance: false,
      isOwner: false,
      banned: false,
      banReason: "",
      banType: "none",
      banExpiresAt: null,
      maintenance
    };
  }

  user = await clearExpiredUserBanIfNeeded(user);
  const protectedOwner = isProtectedOwnerUser(user);
  const entityBan = protectedOwner ? null : await checkIpOrDiscordBan(req, user.discordId);

  if (!protectedOwner && (user.banned || entityBan)) {
    await SessionModel.deleteMany({ $or: [{ token }, { userId: user._id }] });
    return {
      token,
      user: null,
      rank: "Starter",
      isAdmin: false,
      canManage: false,
      canManageMaintenance: false,
      isOwner: false,
      banned: true,
      banReason: (entityBan && entityBan.reason) || user.banReason || "Violation of platform rules",
      banType: (entityBan && entityBan.banType) || (user.banType === "temp" ? "temp" : "perm"),
      banExpiresAt:
        (entityBan && entityBan.banExpiresAt) ||
        (user.banExpiresAt ? new Date(user.banExpiresAt).toISOString() : null),
      maintenance
    };
  }

  const clientIp = getClientIp(req);
  if (clientIp && user.lastIp !== clientIp) {
    user.lastIp = clientIp;
    await user.save();
  }

  const normalizedEmail = (user.email || "").toLowerCase();
  const normalizedRank = user.rank === "Admin" ? "Director" : user.rank || "Starter";
  const isOwner = isOwnerEmail(normalizedEmail) || normalizedRank === "Ownership";
  const isAdmin = isOwner || STAFF_RANKS.includes(normalizedRank);
  const effectiveRank = isOwner ? "Ownership" : normalizedRank;

  return {
    token,
    user: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      discord: user.discord || "",
      discordId: user.discordId || "",
      rank: effectiveRank,
      botsOrdered: user.botsOrdered || 0,
      freeBotUsed: Boolean(user.freeBotUsed),
      banned: false
    },
    rank: effectiveRank,
    isAdmin,
    canManage: isAdmin,
    canManageMaintenance: isOwner || JUNIOR_DEV_PLUS_RANKS.includes(effectiveRank),
    isOwner,
    banned: false,
    banReason: "",
    banType: "none",
    banExpiresAt: null,
    maintenance
  };
}

// ==========================================
// AUTH ROUTES (EMAIL + DISCORD + RESET)
// ==========================================
app.get("/api/session", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (auth.banned) {
      clearSessionCookie(res);
    }
    res.json({
      user: auth.user,
      rank: auth.rank,
      isAdmin: auth.isAdmin,
      canManage: auth.canManage,
      canManageMaintenance: auth.canManageMaintenance,
      isOwner: auth.isOwner,
      banned: auth.banned,
      banReason: auth.banReason,
      banType: auth.banType,
      banExpiresAt: auth.banExpiresAt,
      maintenance: auth.maintenance
    });
  } catch (err) {
    console.error("GET /api/session error:", err);
    res.status(500).json({ error: "Could not load session." });
  }
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const ipBan = await checkIpOrDiscordBan(req);
    if (ipBan) {
      return res.status(403).json({
        error: ipBan.reason,
        banned: true,
        banReason: ipBan.reason,
        banType: ipBan.banType,
        banExpiresAt: ipBan.banExpiresAt
      });
    }

    const name = String(req.body.name || "").trim();
    const discord = String(req.body.discord || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!name || !email || password.length < 6) {
      return res.status(400).json({ error: "Please enter a name, valid email, and password (min. 6 characters)." });
    }

    const existing = await UserModel.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }

    const initialRank = isOwnerEmail(email) ? "Ownership" : "Starter";
    const clientIp = getClientIp(req);

    const newUser = await UserModel.create({
      name,
      email,
      passwordHash: hashPassword(password),
      discord,
      lastIp: clientIp,
      rank: initialRank,
      botsOrdered: 0,
      freeBotUsed: false
    });

    await sendWelcomeEmail(newUser.email, newUser.name);

    const token = crypto.randomBytes(32).toString("hex");
    await SessionModel.create({
      token,
      userId: newUser._id,
      email: newUser.email
    });

    setSessionCookie(res, token, req);
    res.status(201).json({ token, user: { id: String(newUser._id), name: newUser.name, email: newUser.email } });
  } catch (err) {
    console.error("POST /api/auth/register error:", err);
    res.status(500).json({ error: "Registration failed." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const ipBan = await checkIpOrDiscordBan(req);
    if (ipBan) {
      return res.status(403).json({
        error: ipBan.reason,
        banned: true,
        banReason: ipBan.reason,
        banType: ipBan.banType,
        banExpiresAt: ipBan.banExpiresAt
      });
    }

    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(400).json({ error: "Please enter both email and password." });
    }

    let user = await UserModel.findOne({ email });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    user = await clearExpiredUserBanIfNeeded(user);
    const protectedOwner = isProtectedOwnerUser(user);
    const entityBan = protectedOwner ? null : await checkIpOrDiscordBan(req, user.discordId);

    if (!protectedOwner && (user.banned || entityBan)) {
      return res.status(403).json({
        error: (entityBan && entityBan.reason) || user.banReason || "Violation of platform rules",
        banned: true,
        banReason: (entityBan && entityBan.reason) || user.banReason || "Violation of platform rules",
        banType: (entityBan && entityBan.banType) || (user.banType === "temp" ? "temp" : "perm"),
        banExpiresAt:
          (entityBan && entityBan.banExpiresAt) ||
          (user.banExpiresAt ? new Date(user.banExpiresAt).toISOString() : null)
      });
    }

    user.lastIp = getClientIp(req);
    if (isOwnerEmail(email) && user.rank !== "Ownership") {
      user.rank = "Ownership";
    }
    await user.save();

    const token = crypto.randomBytes(32).toString("hex");
    await SessionModel.create({
      token,
      userId: user._id,
      email: user.email
    });

    setSessionCookie(res, token, req);
    res.json({ token, user: { id: String(user._id), name: user.name, email: user.email } });
  } catch (err) {
    console.error("POST /api/auth/login error:", err);
    res.status(500).json({ error: "Login failed." });
  }
});

app.post("/api/auth/logout", async (req, res) => {
  try {
    const token = extractToken(req);
    if (token) {
      await SessionModel.deleteOne({ token });
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (err) {
    console.error("POST /api/auth/logout error:", err);
    res.status(500).json({ error: "Logout failed." });
  }
});

app.post("/api/auth/forgot-password", async (req, res) => {
  try {
    const ipBan = await checkIpOrDiscordBan(req);
    if (ipBan) {
      return res.status(403).json({ error: ipBan.reason, banned: true });
    }

    const email = String(req.body.email || "").trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }

    const user = await UserModel.findOne({ email });
    if (user && !user.banned && user.passwordHash && !email.endsWith("@discord.local")) {
      const rawToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

      user.resetPasswordTokenHash = tokenHash;
      user.resetPasswordExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await user.save();

      const resetUrl = `${APP_BASE_URL.replace(/\/+$/, "")}/?resetToken=${encodeURIComponent(rawToken)}`;
      await sendPasswordResetEmail(user.email, user.name, resetUrl);
    }

    res.json({
      ok: true,
      message: "If that email is registered, a password reset link has been sent."
    });
  } catch (err) {
    console.error("POST /api/auth/forgot-password error:", err);
    res.status(500).json({ error: "Could not send reset link." });
  }
});

app.post("/api/auth/reset-password", async (req, res) => {
  try {
    const ipBan = await checkIpOrDiscordBan(req);
    if (ipBan) {
      return res.status(403).json({ error: ipBan.reason, banned: true });
    }

    const token = String(req.body.token || "").trim();
    const newPassword = String(req.body.password || "");

    if (!token || newPassword.length < 6) {
      return res.status(400).json({ error: "Invalid link or password shorter than 6 characters." });
    }

    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const user = await UserModel.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: { $gt: new Date() }
    });

    if (!user || user.banned) {
      return res.status(400).json({ error: "This reset link is invalid or expired." });
    }

    user.passwordHash = hashPassword(newPassword);
    user.resetPasswordTokenHash = "";
    user.resetPasswordExpiresAt = null;
    await user.save();

    res.json({ ok: true, message: "Your password has been updated. You can now log in." });
  } catch (err) {
    console.error("POST /api/auth/reset-password error:", err);
    res.status(500).json({ error: "Could not reset password." });
  }
});

// Discord OAuth2
app.get("/api/auth/discord", async (req, res) => {
  const ipBan = await checkIpOrDiscordBan(req);
  if (ipBan) {
    return res.redirect("/?discordError=banned");
  }

  if (!DISCORD_CLIENT_ID || !DISCORD_CLIENT_SECRET) {
    return res.redirect("/?discordError=not_configured");
  }

  const params = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    redirect_uri: DISCORD_REDIRECT_URI,
    response_type: "code",
    scope: "identify email",
    prompt: "consent"
  });

  return res.redirect(`https://discord.com/api/oauth2/authorize?${params.toString()}`);
});

app.get("/api/auth/discord/callback", async (req, res) => {
  const { code, error } = req.query;

  if (error || !code) {
    return res.redirect("/?discordError=cancelled");
  }

  try {
    const ipBan = await checkIpOrDiscordBan(req);
    if (ipBan) {
      return res.redirect("/?discordError=banned");
    }

    const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: DISCORD_CLIENT_ID,
        client_secret: DISCORD_CLIENT_SECRET,
        grant_type: "authorization_code",
        code: String(code),
        redirect_uri: DISCORD_REDIRECT_URI
      })
    });

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      console.error("Discord token error:", tokenData);
      return res.redirect("/?discordError=token_failed");
    }

    const userRes = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });

    const dcUser = await userRes.json();
    if (!userRes.ok || !dcUser || !dcUser.id) {
      console.error("Discord profile error:", dcUser);
      return res.redirect("/?discordError=profile_failed");
    }

    const discordUsername =
      dcUser.discriminator && dcUser.discriminator !== "0"
        ? `${dcUser.username}#${dcUser.discriminator}`
        : dcUser.username;

    const normalizedEmail = dcUser.email
      ? String(dcUser.email).trim().toLowerCase()
      : `discord_${dcUser.id}@discord.local`;

    let user = await UserModel.findOne({
      $or: [{ discordId: String(dcUser.id) }, { email: normalizedEmail }]
    });

    if (user) {
      user = await clearExpiredUserBanIfNeeded(user);
    }

    const protectedOwner = isProtectedOwnerUser(user);
    const dcBan = protectedOwner ? null : await checkIpOrDiscordBan(req, String(dcUser.id));

    if (dcBan || (!protectedOwner && user && user.banned)) {
      return res.redirect("/?discordError=banned");
    }

    let isNewUser = false;
    const clientIp = getClientIp(req);

    if (!user) {
      isNewUser = true;
      const rankForUser = isOwnerEmail(normalizedEmail) ? "Ownership" : "Starter";
      user = await UserModel.create({
        name: dcUser.global_name || dcUser.username || "Discord User",
        email: normalizedEmail,
        discord: discordUsername,
        discordId: String(dcUser.id),
        lastIp: clientIp,
        rank: rankForUser,
        freeBotUsed: false,
        botsOrdered: 0
      });
    } else {
      user.discordId = String(dcUser.id);
      user.discord = discordUsername;
      if (clientIp) {
        user.lastIp = clientIp;
      }
      if (!user.name) {
        user.name = dcUser.global_name || dcUser.username || "Discord User";
      }
      if (isOwnerEmail(user.email) && user.rank !== "Ownership") {
        user.rank = "Ownership";
      }
      await user.save();
    }

    if (isNewUser && dcUser.email) {
      await sendWelcomeEmail(user.email, user.name);
    }

    const sessionToken = crypto.randomBytes(32).toString("hex");
    await SessionModel.create({
      token: sessionToken,
      userId: user._id,
      email: user.email
    });

    setSessionCookie(res, sessionToken, req);
    return res.redirect("/");
  } catch (err) {
    console.error("Discord OAuth callback error:", err);
    return res.redirect("/?discordError=server_error");
  }
});

// ==========================================
// PROFILE & TICKETS (BOT + MULTI-ROLE STAFF)
// ==========================================
app.put("/api/profile", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (auth.banned) {
      return res.status(403).json({ error: auth.banReason, banned: true });
    }
    if (!auth.user) {
      return res.status(401).json({ error: "Not signed in." });
    }
    if (auth.maintenance.enabled && !auth.isOwner) {
      return res.status(503).json({ error: "Platform is currently in maintenance mode." });
    }

    const name = String(req.body.name || "").trim();
    const discord = String(req.body.discord || "").trim();
    if (!name) {
      return res.status(400).json({ error: "Display name is required." });
    }

    const updated = await UserModel.findByIdAndUpdate(
      auth.user.id,
      { name, discord },
      { new: true }
    );

    res.json({
      user: {
        id: String(updated._id),
        name: updated.name,
        email: updated.email,
        discord: updated.discord || ""
      }
    });
  } catch (err) {
    console.error("PUT /api/profile error:", err);
    res.status(500).json({ error: "Could not update profile." });
  }
});

app.get("/api/tickets", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (auth.banned) {
      return res.status(403).json({ error: auth.banReason, banned: true });
    }
    if (!auth.user && !auth.isAdmin) {
      return res.status(401).json({ error: "Not signed in." });
    }

    const query = auth.isAdmin ? {} : { userId: auth.user.id };
    const tickets = await TicketModel.find(query).sort({ _id: -1 }).lean();
    res.json({ tickets });
  } catch (err) {
    console.error("GET /api/tickets error:", err);
    res.status(500).json({ error: "Could not load tickets." });
  }
});

app.post("/api/tickets", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (auth.banned) {
      return res.status(403).json({ error: auth.banReason, banned: true });
    }
    if (!auth.user) {
      return res.status(401).json({ error: "Please log in to open a ticket." });
    }
    if (!auth.maintenance.ticketsOpen && !auth.isOwner) {
      return res.status(423).json({
        error: "Tickets are currently locked until the 4-hour countdown finishes."
      });
    }
    if (auth.maintenance.enabled && !auth.isOwner) {
      return res.status(503).json({ error: "New tickets are paused during maintenance mode." });
    }

    const ticketKind = req.body.ticketKind === "staff" ? "staff" : "bot";
    const requestedRole = String(req.body.staffRole || "Support").trim();
    const staffRole = ticketKind === "staff"
      ? (APPLYABLE_ROLES.includes(requestedRole) ? requestedRole : "Support")
      : "";

    const botType = ticketKind === "staff"
      ? `Staff Application — ${staffRole}`
      : String(req.body.botType || "Custom Bot").trim();

    const priority = req.body.priority === "High" ? "High" : "Normal";
    const serverName = String(req.body.serverName || "").trim();
    const description = String(req.body.description || "").trim();

    if (!description) {
      return res.status(400).json({
        error: ticketKind === "staff"
          ? "Please share your experience and availability for the role you are applying for."
          : "Please describe what your bot should do."
      });
    }

    const dbUser = await UserModel.findById(auth.user.id);
    if (!dbUser || (dbUser.banned && !isProtectedOwnerUser(dbUser))) {
      return res.status(403).json({ error: "Account unavailable." });
    }

    let isFree = false;
    let price = "$0.00";
    const ticketId = ticketKind === "staff"
      ? `APP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`
      : `TCK-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    if (ticketKind === "bot") {
      isFree = !dbUser.freeBotUsed;
      price = isFree ? "$0.00" : "$1.00";
    }

    const ticket = await TicketModel.create({
      id: ticketId,
      ticketKind,
      staffRole,
      userId: dbUser._id,
      userName: dbUser.name,
      userEmail: dbUser.email,
      userDiscord: dbUser.discord || "",
      userRank: dbUser.rank === "Admin" ? "Director" : dbUser.rank || "Starter",
      userBanned: Boolean(dbUser.banned && !isProtectedOwnerUser(dbUser)),
      botType,
      priority,
      serverName,
      description,
      price,
      status: "Open",
      inviteLink: "",
      messages: [
        {
          sender: dbUser.name,
          role: "user",
          text: description,
          time: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
        }
      ]
    });

    if (ticketKind === "bot") {
      dbUser.botsOrdered = (dbUser.botsOrdered || 0) + 1;
      if (isFree) {
        dbUser.freeBotUsed = true;
      }
      await dbUser.save();
    }

    res.status(201).json({ ticket });
  } catch (err) {
    console.error("POST /api/tickets error:", err);
    res.status(500).json({ error: "Could not create ticket." });
  }
});

app.post("/api/tickets/:id/messages", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (auth.banned) {
      return res.status(403).json({ error: auth.banReason, banned: true });
    }
    if (!auth.user && !auth.isAdmin) {
      return res.status(401).json({ error: "Not signed in." });
    }
    if (auth.maintenance.enabled && !auth.isOwner) {
      return res.status(503).json({ error: "Chat messages are paused during maintenance mode." });
    }

    const text = String(req.body.text || "").trim();
    if (!text) {
      return res.status(400).json({ error: "Message cannot be empty." });
    }

    const ticket = await TicketModel.findOne({ id: req.params.id });
    if (!ticket) {
      return res.status(404).json({ error: "Ticket not found." });
    }

    const isOwnerOfTicket = auth.user && String(ticket.userId) === String(auth.user.id);
    if (!auth.isAdmin && !isOwnerOfTicket) {
      return res.status(403).json({ error: "Access denied for this ticket." });
    }

    if (["Closed", "Rejected"].includes(ticket.status) && !auth.isAdmin) {
      return res.status(403).json({ error: "This ticket or application is closed." });
    }

    const senderName = auth.isAdmin
      ? `${auth.user ? auth.user.name : "Staff"} (${auth.rank})`
      : auth.user.name;

    ticket.messages.push({
      sender: senderName,
      role: auth.isAdmin ? "admin" : "user",
      text,
      time: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    });

    await ticket.save();
    res.json({ ticket });
  } catch (err) {
    console.error("POST /api/tickets/:id/messages error:", err);
    res.status(500).json({ error: "Could not send message." });
  }
});

// Close / Accept / Reject / Update ticket or staff application
app.patch("/api/tickets/:id/manage", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.user && !auth.isAdmin) {
      return res.status(401).json({ error: "Not signed in." });
    }

    const ticket = await TicketModel.findOne({ id: req.params.id });
    if (!ticket) {
      return res.status(404).json({ error: "Ticket not found." });
    }

    const isOwnerOfTicket = auth.user && String(ticket.userId) === String(auth.user.id);
    const requestedStatus = req.body.status ? String(req.body.status) : "";

    // Regular ticket owner can close their own ticket/application
    if (!auth.isAdmin) {
      if (!isOwnerOfTicket || requestedStatus !== "Closed") {
        return res.status(403).json({ error: "Only staff can change status to this value." });
      }
      ticket.status = "Closed";
      ticket.messages.push({
        sender: auth.user.name,
        role: "system",
        text: `Closed by ${auth.user.name}.`,
        time: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
      });
      await ticket.save();
      return res.json({ ticket });
    }

    if (requestedStatus && TICKET_STATUSES.includes(requestedStatus) && requestedStatus !== ticket.status) {
      ticket.status = requestedStatus;
      const actor = `${auth.user ? auth.user.name : "Staff"} (${auth.rank})`;
      ticket.messages.push({
        sender: actor,
        role: "system",
        text: `Status changed to ${requestedStatus}.`,
        time: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
      });
    }

    if (typeof req.body.inviteLink === "string") {
      ticket.inviteLink = req.body.inviteLink.trim();
    }

    await ticket.save();
    res.json({ ticket });
  } catch (err) {
    console.error("PATCH /api/tickets/:id/manage error:", err);
    res.status(500).json({ error: "Could not update ticket." });
  }
});

app.delete("/api/tickets/:id", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Only ownership can delete tickets." });
    }

    const deleted = await TicketModel.findOneAndDelete({ id: req.params.id });
    if (!deleted) {
      return res.status(404).json({ error: "Ticket not found." });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/tickets/:id error:", err);
    res.status(500).json({ error: "Could not delete ticket." });
  }
});

// ==========================================
// STAFF & OWNER ROUTES
// ==========================================
app.post("/api/admin/login", async (req, res) => {
  try {
    const password = String(req.body.password || "");
    const requestedOwnerEmail = String(req.body.ownerEmail || "").trim().toLowerCase();
    const currentAuth = await resolveAuth(req);
    const clientIp = getClientIp(req);

    if (currentAuth.isOwner) {
      return res.json({ token: currentAuth.token, rank: "Ownership" });
    }

    if (OWNER_PASSWORD && safeEqualString(password, OWNER_PASSWORD)) {
      if (requestedOwnerEmail && OWNER_EMAILS.length > 0 && !isOwnerEmail(requestedOwnerEmail)) {
        return res.status(403).json({ error: "That email is not listed in OWNER_EMAIL." });
      }

      const ownerUser = await ensureOwnerUser(requestedOwnerEmail, clientIp);
      const token = crypto.randomBytes(32).toString("hex");
      await SessionModel.create({
        token,
        userId: ownerUser._id,
        email: ownerUser.email,
        isStaffSession: true,
        staffRank: "Ownership"
      });

      setSessionCookie(res, token, req);
      return res.json({
        token,
        rank: "Ownership",
        ownerEmail: ownerUser.email
      });
    }

    if (!ADMIN_PASSWORD || !safeEqualString(password, ADMIN_PASSWORD)) {
      return res.status(401).json({ error: "Invalid owner or staff password." });
    }

    const token = crypto.randomBytes(32).toString("hex");
    await SessionModel.create({
      token,
      userId: currentAuth.user ? currentAuth.user.id : null,
      email: currentAuth.user ? currentAuth.user.email : LEAD_DEV_EMAIL || "",
      isStaffSession: true,
      staffRank: "Lead Dev"
    });

    setSessionCookie(res, token, req);
    return res.json({ token, rank: "Lead Dev" });
  } catch (err) {
    console.error("POST /api/admin/login error:", err);
    return res.status(500).json({ error: "Staff login failed." });
  }
});

app.get("/api/admin/users", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isAdmin) {
      return res.status(403).json({ error: "Access denied." });
    }

    const users = await UserModel.find({})
      .select("name email rank discord botsOrdered freeBotUsed banned banReason banType banExpiresAt")
      .sort({ _id: -1 })
      .lean();

    const normalizedUsers = users.map((u) => {
      const protectedOwner = isProtectedOwnerUser(u);
      return {
        ...u,
        rank: protectedOwner ? "Ownership" : u.rank === "Admin" ? "Director" : u.rank || "Starter",
        banned: protectedOwner ? false : Boolean(u.banned)
      };
    });

    res.json({ users: normalizedUsers });
  } catch (err) {
    console.error("GET /api/admin/users error:", err);
    res.status(500).json({ error: "Could not load users." });
  }
});

app.post("/api/admin/maintenance", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!hasJuniorDevPlusPermission(auth)) {
      return res.status(403).json({
        error: "Junior Developer and higher ranks are required to toggle maintenance mode."
      });
    }

    const currentDoc = await MaintenanceModel.findOne({ key: "global" });
    const enabled = req.body.enabled !== undefined ? Boolean(req.body.enabled) : Boolean(currentDoc?.enabled);
    const reason =
      req.body.reason !== undefined
        ? String(req.body.reason || "Scheduled system & bot hosting maintenance.").trim()
        : (currentDoc?.reason || "Scheduled system & bot hosting maintenance.");

    let ticketsOpensAt = currentDoc?.ticketsOpensAt
      ? new Date(currentDoc.ticketsOpensAt)
      : new Date(Date.now() + FOUR_HOURS_MS);

    if (req.body.resetCountdown4h === true) {
      ticketsOpensAt = new Date(Date.now() + FOUR_HOURS_MS);
    } else if (req.body.openTicketsNow === true) {
      ticketsOpensAt = new Date(Date.now() - 1000);
    }

    const updatedAt = new Date().toLocaleString("en-GB");

    const doc = await MaintenanceModel.findOneAndUpdate(
      { key: "global" },
      { enabled, reason, ticketsOpensAt, updatedAt },
      { new: true, upsert: true }
    );

    const remainingMs = Math.max(0, new Date(doc.ticketsOpensAt).getTime() - Date.now());

    res.json({
      maintenance: {
        enabled: doc.enabled,
        reason: doc.reason,
        updatedAt: doc.updatedAt,
        ticketsOpensAt: new Date(doc.ticketsOpensAt).toISOString(),
        ticketsOpen: remainingMs <= 0,
        remainingMs
      }
    });
  } catch (err) {
    console.error("POST /api/admin/maintenance error:", err);
    res.status(500).json({ error: "Could not save maintenance mode." });
  }
});

app.post("/api/admin/users/rank", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Only ownership can assign ranks." });
    }

    const email = String(req.body.email || "").trim().toLowerCase();
    const requestedRank = String(req.body.rank || "Starter");
    const mappedRank = requestedRank === "Admin" ? "Director" : requestedRank;
    const finalRank = mappedRank === "AUTO" ? "Starter" : mappedRank;

    if (!VALID_RANKS.includes(finalRank)) {
      return res.status(400).json({ error: "Invalid rank." });
    }

    const user = await UserModel.findOne({ email });
    if (!user) {
      return res.status(404).json({ error: "User not found." });
    }

    user.rank = finalRank;
    if (finalRank === "Ownership") {
      user.banned = false;
      user.banReason = "";
      user.banType = "none";
      user.banExpiresAt = null;
    }
    await user.save();
    await TicketModel.updateMany({ userEmail: email }, { userRank: finalRank });

    res.json({ user: { email: user.email, rank: user.rank } });
  } catch (err) {
    console.error("POST /api/admin/users/rank error:", err);
    res.status(500).json({ error: "Could not save rank." });
  }
});

app.post("/api/admin/users/free-bot", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Only ownership can update free-bot status." });
    }

    const email = String(req.body.email || "").trim().toLowerCase();
    const freeBotUsed = Boolean(req.body.freeBotUsed);

    const user = await UserModel.findOne({ email });
    if (!user) {
      return res.status(404).json({ error: "User not found." });
    }

    user.freeBotUsed = freeBotUsed;
    await user.save();

    res.json({ user: { email: user.email, freeBotUsed: user.freeBotUsed } });
  } catch (err) {
    console.error("POST /api/admin/users/free-bot error:", err);
    res.status(500).json({ error: "Could not update free-bot status." });
  }
});

app.post("/api/admin/users/ban", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!hasJuniorDevPlusPermission(auth)) {
      return res.status(403).json({
        error: "Junior Developer and higher ranks are required to ban or unban users."
      });
    }

    const email = String(req.body.email || "").trim().toLowerCase();
    const banned = Boolean(req.body.banned);
    const reason = String(req.body.reason || "").trim();
    const durationKey = String(req.body.duration || "perm");

    if (!email) {
      return res.status(400).json({ error: "Please provide a valid email address." });
    }

    const user = await UserModel.findOne({ email });
    if (!user) {
      return res.status(404).json({ error: "User not found." });
    }
    if (isProtectedOwnerUser(user)) {
      return res.status(400).json({ error: "Ownership accounts cannot be banned." });
    }

    if (banned) {
      const { banType, expiresAt } = parseBanDuration(durationKey);
      const banReasonFinal = reason || "Violation of platform rules";

      user.banned = true;
      user.banReason = banReasonFinal;
      user.banType = banType;
      user.banExpiresAt = expiresAt;
      await user.save();

      await SessionModel.deleteMany({ $or: [{ userId: user._id }, { email: user.email }] });

      if (user.lastIp) {
        await BannedEntityModel.updateOne(
          { type: "ip", value: user.lastIp },
          { $set: { reason: banReasonFinal, banType, expiresAt } },
          { upsert: true }
        );
      }
      if (user.discordId) {
        await BannedEntityModel.updateOne(
          { type: "discordId", value: user.discordId },
          { $set: { reason: banReasonFinal, banType, expiresAt } },
          { upsert: true }
        );
      }
    } else {
      user.banned = false;
      user.banReason = "";
      user.banType = "none";
      user.banExpiresAt = null;
      await user.save();

      const entityDeleteConditions = [];
      if (user.lastIp) {
        entityDeleteConditions.push({ type: "ip", value: user.lastIp });
      }
      if (user.discordId) {
        entityDeleteConditions.push({ type: "discordId", value: user.discordId });
      }

      if (entityDeleteConditions.length > 0) {
        await BannedEntityModel.deleteMany({ $or: entityDeleteConditions });
      }
    }

    await TicketModel.updateMany({ userEmail: email }, { userBanned: banned });

    res.json({
      user: {
        email: user.email,
        banned: user.banned,
        banReason: user.banReason,
        banType: user.banType,
        banExpiresAt: user.banExpiresAt
      }
    });
  } catch (err) {
    console.error("POST /api/admin/users/ban error:", err);
    res.status(500).json({ error: "Could not update ban status." });
  }
});

app.get("/api/admin/backup", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Only ownership can export backups." });
    }

    const [users, tickets, maintenance, bannedEntities] = await Promise.all([
      UserModel.find({}).select("-passwordHash").lean(),
      TicketModel.find({}).lean(),
      getMaintenanceState(),
      BannedEntityModel.find({}).lean()
    ]);

    res.json({ exportedAt: new Date().toISOString(), maintenance, bannedEntities, users, tickets });
  } catch (err) {
    console.error("GET /api/admin/backup error:", err);
    res.status(500).json({ error: "Backup export failed." });
  }
});

app.post("/api/admin/reset-data", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Only ownership can reset platform data." });
    }

    await TicketModel.deleteMany({});
    await BannedEntityModel.deleteMany({});
    if (OWNER_EMAILS.length > 0) {
      await UserModel.deleteMany({ email: { $nin: OWNER_EMAILS }, rank: { $ne: "Ownership" } });
    } else {
      await UserModel.deleteMany({ rank: { $ne: "Ownership" } });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error("POST /api/admin/reset-data error:", err);
    res.status(500).json({ error: "Data reset failed." });
  }
});

// ==========================================
// START SERVER
// ==========================================
async function start() {
  if (!MONGODB_URI) {
    console.error("MONGODB_URI is missing in environment variables.");
    process.exit(1);
  }

  await mongoose.connect(MONGODB_URI);
  console.log("Connected to MongoDB.");

  app.listen(PORT, () => {
    console.log(`BotForge Studio running on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error("Startup error:", err);
  process.exit(1);
});
