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
// ENVIRONMENT CONFIGURATIE
// ==========================================
const MONGODB_URI = process.env.MONGODB_URI;
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const MAIL_FROM = process.env.MAIL_FROM || "BotForge Studio <onboarding@resend.dev>";

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const LEAD_DEV_EMAIL = (process.env.LEAD_DEV_EMAIL || "").trim().toLowerCase();
const LEAD_DEV_PASSWORD = process.env.LEAD_DEV_PASSWORD || "";
const OWNER_EMAIL = (process.env.OWNER_EMAIL || "").trim().toLowerCase();

const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || "";
const DISCORD_CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || "";
const DISCORD_REDIRECT_URI =
  process.env.DISCORD_REDIRECT_URI ||
  "https://botforge-studio.onrender.com/api/auth/discord/callback";

const VALID_RANKS = [
  "Starter",
  "Builder",
  "Pro Community",
  "VIP Partner",
  "Support",
  "Junior Developer",
  "Senior Dev",
  "Lead Dev",
  "Director",
  "Ownership"
];

const STAFF_RANKS = [
  "Support",
  "Junior Developer",
  "Senior Dev",
  "Lead Dev",
  "Director",
  "Ownership"
];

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
  createdAt: { type: String, default: () => new Date().toISOString() }
});

const bannedEntitySchema = new mongoose.Schema({
  type: { type: String, enum: ["ip", "discordId"], required: true },
  value: { type: String, required: true, trim: true },
  reason: { type: String, default: "Banned by owner." },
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
    role: { type: String, enum: ["user", "admin"], default: "user" },
    text: { type: String, required: true },
    time: {
      type: String,
      default: () => new Date().toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })
    }
  },
  { _id: false }
);

const ticketSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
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
  status: { type: String, enum: ["Open", "In Progress", "Delivered"], default: "Open" },
  inviteLink: { type: String, default: "" },
  messages: { type: [messageSchema], default: [] },
  createdAt: { type: String, default: () => new Date().toLocaleString("nl-NL") }
});

const maintenanceSchema = new mongoose.Schema({
  key: { type: String, default: "global", unique: true },
  enabled: { type: Boolean, default: false },
  reason: { type: String, default: "Scheduled system & bot hosting maintenance." },
  updatedAt: { type: String, default: "" }
});

const UserModel = mongoose.model("User", userSchema);
const BannedEntityModel = mongoose.model("BannedEntity", bannedEntitySchema);
const SessionModel = mongoose.model("Session", sessionSchema);
const TicketModel = mongoose.model("Ticket", ticketSchema);
const MaintenanceModel = mongoose.model("Maintenance", maintenanceSchema);

// ==========================================
// HULPFUNCTIES
// ==========================================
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

async function checkIpOrDiscordBan(req, discordId = "") {
  const ip = getClientIp(req);
  const cleanDiscordId = String(discordId || "").trim();

  const queries = [];
  if (ip) queries.push({ type: "ip", value: ip });
  if (cleanDiscordId) queries.push({ type: "discordId", value: cleanDiscordId });
  if (queries.length === 0) return null;

  return BannedEntityModel.findOne({ $or: queries }).lean();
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
        subject: "Welkom bij BotForge Studio!",
        html: `
          <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111;">
            <h2>Welkom bij BotForge Studio, ${escapeHtml(name || "gebruiker")}!</h2>
            <p>Je account is aangemaakt. Je eerste custom Discord-bot is <strong>$0.00</strong> en extra bots kosten <strong>$1.00</strong>.</p>
            <p>Hosting wordt voor je geregeld — open een ticket in het portaal om je bot aan te vragen.</p>
          </div>
        `
      })
    });
  } catch (err) {
    console.error("Fout bij versturen welkomstmail:", err);
  }
}

async function getMaintenanceState() {
  let doc = await MaintenanceModel.findOne({ key: "global" });
  if (!doc) {
    doc = await MaintenanceModel.create({
      key: "global",
      enabled: false,
      reason: "Scheduled system & bot hosting maintenance.",
      updatedAt: ""
    });
  }
  return {
    enabled: Boolean(doc.enabled),
    reason: doc.reason || "Scheduled system & bot hosting maintenance.",
    updatedAt: doc.updatedAt || ""
  };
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
      isOwner: false,
      banned: true,
      banReason: ipOnlyBan.reason || "Je IP-adres is gebanned van BotForge Studio.",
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
      isOwner: false,
      banned: false,
      banReason: "",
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
      isOwner: false,
      banned: false,
      banReason: "",
      maintenance
    };
  }

  if (session.isStaffSession) {
    const staffRank = session.staffRank === "Admin" ? "Director" : session.staffRank || "Lead Dev";
    const isOwner = staffRank === "Ownership";
    return {
      token,
      user: null,
      rank: staffRank,
      isAdmin: true,
      canManage: true,
      isOwner,
      banned: false,
      banReason: "",
      maintenance
    };
  }

  const user = session.userId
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
      isOwner: false,
      banned: false,
      banReason: "",
      maintenance
    };
  }

  const entityBan = await checkIpOrDiscordBan(req, user.discordId);
  if (user.banned || entityBan) {
    await SessionModel.deleteMany({ $or: [{ token }, { userId: user._id }] });
    return {
      token,
      user: null,
      rank: "Starter",
      isAdmin: false,
      canManage: false,
      isOwner: false,
      banned: true,
      banReason: (entityBan && entityBan.reason) || user.banReason || "Je account is gebanned.",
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
  const isOwner = Boolean(OWNER_EMAIL && normalizedEmail === OWNER_EMAIL) || normalizedRank === "Ownership";
  const isAdmin = isOwner || STAFF_RANKS.includes(normalizedRank);

  return {
    token,
    user: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      discord: user.discord || "",
      discordId: user.discordId || "",
      rank: isOwner ? "Ownership" : normalizedRank,
      botsOrdered: user.botsOrdered || 0,
      freeBotUsed: Boolean(user.freeBotUsed),
      banned: false
    },
    rank: isOwner ? "Ownership" : normalizedRank,
    isAdmin,
    canManage: isAdmin,
    isOwner,
    banned: false,
    banReason: "",
    maintenance
  };
}

// ==========================================
// AUTH ROUTES (EMAIL + DISCORD OAUTH2)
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
      isOwner: auth.isOwner,
      banned: auth.banned,
      banReason: auth.banReason,
      maintenance: auth.maintenance
    });
  } catch (err) {
    console.error("GET /api/session fout:", err);
    res.status(500).json({ error: "Kon sessie niet ophalen." });
  }
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const ipBan = await checkIpOrDiscordBan(req);
    if (ipBan) {
      return res.status(403).json({
        error: ipBan.reason || "Je IP-adres is gebanned van BotForge Studio."
      });
    }

    const name = String(req.body.name || "").trim();
    const discord = String(req.body.discord || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!name || !email || password.length < 6) {
      return res.status(400).json({ error: "Vul naam, geldig e-mailadres en wachtwoord (min. 6 tekens) in." });
    }

    const existing = await UserModel.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: "Er bestaat al een account met dit e-mailadres." });
    }

    const initialRank = OWNER_EMAIL && email === OWNER_EMAIL ? "Ownership" : "Starter";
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
    console.error("POST /api/auth/register fout:", err);
    res.status(500).json({ error: "Registratie mislukt." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const ipBan = await checkIpOrDiscordBan(req);
    if (ipBan) {
      return res.status(403).json({
        error: ipBan.reason || "Je IP-adres is gebanned van BotForge Studio."
      });
    }

    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(400).json({ error: "Vul e-mailadres en wachtwoord in." });
    }

    const user = await UserModel.findOne({ email });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: "Ongeldig e-mailadres of wachtwoord." });
    }

    const entityBan = await checkIpOrDiscordBan(req, user.discordId);
    if (user.banned || entityBan) {
      return res.status(403).json({
        error: (entityBan && entityBan.reason) || user.banReason || "Dit account is gebanned."
      });
    }

    user.lastIp = getClientIp(req);
    if (OWNER_EMAIL && email === OWNER_EMAIL && user.rank !== "Ownership") {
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
    console.error("POST /api/auth/login fout:", err);
    res.status(500).json({ error: "Inloggen mislukt." });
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
    console.error("POST /api/auth/logout fout:", err);
    res.status(500).json({ error: "Uitloggen mislukt." });
  }
});

// Discord OAuth2 - Stap 1: Doorsturen naar Discord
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

// Discord OAuth2 - Stap 2: Callback verwerken en sessie aanmaken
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
      console.error("Discord token fout:", tokenData);
      return res.redirect("/?discordError=token_failed");
    }

    const userRes = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });

    const dcUser = await userRes.json();
    if (!userRes.ok || !dcUser || !dcUser.id) {
      console.error("Discord profiel fout:", dcUser);
      return res.redirect("/?discordError=profile_failed");
    }

    const dcBan = await checkIpOrDiscordBan(req, String(dcUser.id));
    if (dcBan) {
      return res.redirect("/?discordError=banned");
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

    if (user && user.banned) {
      return res.redirect("/?discordError=banned");
    }

    let isNewUser = false;
    const clientIp = getClientIp(req);

    if (!user) {
      isNewUser = true;
      const rankForUser = OWNER_EMAIL && normalizedEmail === OWNER_EMAIL ? "Ownership" : "Starter";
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
      if (OWNER_EMAIL && user.email === OWNER_EMAIL && user.rank !== "Ownership") {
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
    console.error("Discord OAuth callback fout:", err);
    return res.redirect("/?discordError=server_error");
  }
});

// ==========================================
// PROFIEL & TICKETS
// ==========================================
app.put("/api/profile", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.user) {
      return res.status(401).json({ error: "Niet ingelogd." });
    }
    if (auth.maintenance.enabled && !auth.isOwner) {
      return res.status(503).json({ error: "Platform is in maintenance mode." });
    }

    const name = String(req.body.name || "").trim();
    const discord = String(req.body.discord || "").trim();
    if (!name) {
      return res.status(400).json({ error: "Naam is verplicht." });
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
    console.error("PUT /api/profile fout:", err);
    res.status(500).json({ error: "Kon profiel niet bijwerken." });
  }
});

app.get("/api/tickets", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.user && !auth.isAdmin) {
      return res.status(401).json({ error: "Niet ingelogd." });
    }

    const query = auth.isAdmin ? {} : { userId: auth.user.id };
    const tickets = await TicketModel.find(query).sort({ _id: -1 }).lean();
    res.json({ tickets });
  } catch (err) {
    console.error("GET /api/tickets fout:", err);
    res.status(500).json({ error: "Kon tickets niet laden." });
  }
});

app.post("/api/tickets", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.user) {
      return res.status(401).json({ error: "Log in om een ticket te openen." });
    }
    if (auth.maintenance.enabled && !auth.isOwner) {
      return res.status(503).json({ error: "Nieuwe tickets zijn tijdelijk gepauzeerd tijdens maintenance." });
    }

    const botType = String(req.body.botType || "Custom Bot").trim();
    const priority = req.body.priority === "High" ? "High" : "Normal";
    const serverName = String(req.body.serverName || "").trim();
    const description = String(req.body.description || "").trim();

    if (!description) {
      return res.status(400).json({ error: "Beschrijf wat de bot moet doen." });
    }

    const dbUser = await UserModel.findById(auth.user.id);
    if (!dbUser || dbUser.banned) {
      return res.status(403).json({ error: "Account niet beschikbaar." });
    }

    const isFree = !dbUser.freeBotUsed;
    const price = isFree ? "$0.00" : "$1.00";
    const ticketId = `TCK-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const ticket = await TicketModel.create({
      id: ticketId,
      userId: dbUser._id,
      userName: dbUser.name,
      userEmail: dbUser.email,
      userDiscord: dbUser.discord || "",
      userRank: dbUser.rank === "Admin" ? "Director" : dbUser.rank || "Starter",
      userBanned: Boolean(dbUser.banned),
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
          time: new Date().toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })
        }
      ]
    });

    dbUser.botsOrdered = (dbUser.botsOrdered || 0) + 1;
    if (isFree) {
      dbUser.freeBotUsed = true;
    }
    await dbUser.save();

    res.status(201).json({ ticket });
  } catch (err) {
    console.error("POST /api/tickets fout:", err);
    res.status(500).json({ error: "Kon ticket niet aanmaken." });
  }
});

app.post("/api/tickets/:id/messages", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.user && !auth.isAdmin) {
      return res.status(401).json({ error: "Niet ingelogd." });
    }
    if (auth.maintenance.enabled && !auth.isOwner) {
      return res.status(503).json({ error: "Chatberichten zijn tijdelijk gepauzeerd tijdens maintenance." });
    }

    const text = String(req.body.text || "").trim();
    if (!text) {
      return res.status(400).json({ error: "Bericht mag niet leeg zijn." });
    }

    const ticket = await TicketModel.findOne({ id: req.params.id });
    if (!ticket) {
      return res.status(404).json({ error: "Ticket niet gevonden." });
    }

    const isOwnerOfTicket = auth.user && String(ticket.userId) === String(auth.user.id);
    if (!auth.isAdmin && !isOwnerOfTicket) {
      return res.status(403).json({ error: "Geen toegang tot dit ticket." });
    }

    const senderName = auth.isAdmin
      ? `${auth.user ? auth.user.name : "Staff"} (${auth.rank})`
      : auth.user.name;

    ticket.messages.push({
      sender: senderName,
      role: auth.isAdmin ? "admin" : "user",
      text,
      time: new Date().toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })
    });

    await ticket.save();
    res.json({ ticket });
  } catch (err) {
    console.error("POST /api/tickets/:id/messages fout:", err);
    res.status(500).json({ error: "Kon bericht niet versturen." });
  }
});

app.patch("/api/tickets/:id/manage", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isAdmin) {
      return res.status(403).json({ error: "Alleen staff of owner mag ticketstatus aanpassen." });
    }

    const ticket = await TicketModel.findOne({ id: req.params.id });
    if (!ticket) {
      return res.status(404).json({ error: "Ticket niet gevonden." });
    }

    if (req.body.status && ["Open", "In Progress", "Delivered"].includes(req.body.status)) {
      ticket.status = req.body.status;
    }
    if (typeof req.body.inviteLink === "string") {
      ticket.inviteLink = req.body.inviteLink.trim();
    }

    await ticket.save();
    res.json({ ticket });
  } catch (err) {
    console.error("PATCH /api/tickets/:id/manage fout:", err);
    res.status(500).json({ error: "Kon ticket niet bijwerken." });
  }
});

app.delete("/api/tickets/:id", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Alleen de owner mag tickets verwijderen." });
    }

    const deleted = await TicketModel.findOneAndDelete({ id: req.params.id });
    if (!deleted) {
      return res.status(404).json({ error: "Ticket niet gevonden." });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/tickets/:id fout:", err);
    res.status(500).json({ error: "Kon ticket niet verwijderen." });
  }
});

// ==========================================
// STAFF & OWNER ROUTES
// ==========================================
app.post("/api/admin/login", async (req, res) => {
  try {
    const password = String(req.body.password || "");
    const currentAuth = await resolveAuth(req);

    if (currentAuth.isOwner) {
      return res.json({ token: currentAuth.token, rank: "Ownership" });
    }

    if (!ADMIN_PASSWORD || password !== ADMIN_PASSWORD) {
      return res.status(401).json({ error: "Ongeldig staff-wachtwoord." });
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
    res.json({ token, rank: "Lead Dev" });
  } catch (err) {
    console.error("POST /api/admin/login fout:", err);
    res.status(500).json({ error: "Staff-login mislukt." });
  }
});

app.get("/api/admin/users", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isAdmin) {
      return res.status(403).json({ error: "Geen toegang." });
    }

    const users = await UserModel.find({})
      .select("name email rank discord botsOrdered freeBotUsed banned banReason")
      .sort({ _id: -1 })
      .lean();

    const normalizedUsers = users.map((u) => ({
      ...u,
      rank: u.rank === "Admin" ? "Director" : u.rank || "Starter"
    }));

    res.json({ users: normalizedUsers });
  } catch (err) {
    console.error("GET /api/admin/users fout:", err);
    res.status(500).json({ error: "Kon gebruikers niet laden." });
  }
});

app.post("/api/admin/maintenance", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Alleen de owner mag maintenance mode wijzigen." });
    }

    const enabled = Boolean(req.body.enabled);
    const reason = String(req.body.reason || "Scheduled system & bot hosting maintenance.").trim();
    const updatedAt = new Date().toLocaleString("nl-NL");

    const doc = await MaintenanceModel.findOneAndUpdate(
      { key: "global" },
      { enabled, reason, updatedAt },
      { new: true, upsert: true }
    );

    res.json({
      maintenance: {
        enabled: doc.enabled,
        reason: doc.reason,
        updatedAt: doc.updatedAt
      }
    });
  } catch (err) {
    console.error("POST /api/admin/maintenance fout:", err);
    res.status(500).json({ error: "Kon maintenance mode niet opslaan." });
  }
});

app.post("/api/admin/users/rank", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Alleen de owner mag rangen aanpassen." });
    }

    const email = String(req.body.email || "").trim().toLowerCase();
    const requestedRank = String(req.body.rank || "Starter");
    const mappedRank = requestedRank === "Admin" ? "Director" : requestedRank;
    const finalRank = mappedRank === "AUTO" ? "Starter" : mappedRank;

    if (!VALID_RANKS.includes(finalRank)) {
      return res.status(400).json({ error: "Ongeldige rang." });
    }

    const user = await UserModel.findOne({ email });
    if (!user) {
      return res.status(404).json({ error: "Gebruiker niet gevonden." });
    }

    user.rank = finalRank;
    await user.save();
    await TicketModel.updateMany({ userEmail: email }, { userRank: finalRank });

    res.json({ user: { email: user.email, rank: user.rank } });
  } catch (err) {
    console.error("POST /api/admin/users/rank fout:", err);
    res.status(500).json({ error: "Kon rang niet opslaan." });
  }
});

app.post("/api/admin/users/free-bot", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Alleen de owner mag free-bot status wijzigen." });
    }

    const email = String(req.body.email || "").trim().toLowerCase();
    const freeBotUsed = Boolean(req.body.freeBotUsed);

    const user = await UserModel.findOne({ email });
    if (!user) {
      return res.status(404).json({ error: "Gebruiker niet gevonden." });
    }

    user.freeBotUsed = freeBotUsed;
    await user.save();

    res.json({ user: { email: user.email, freeBotUsed: user.freeBotUsed } });
  } catch (err) {
    console.error("POST /api/admin/users/free-bot fout:", err);
    res.status(500).json({ error: "Kon free-bot status niet opslaan." });
  }
});

app.post("/api/admin/users/ban", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Alleen de owner mag gebruikers bannen." });
    }

    const email = String(req.body.email || "").trim().toLowerCase();
    const banned = Boolean(req.body.banned);
    const reason = String(req.body.reason || "").trim();

    const user = await UserModel.findOne({ email });
    if (!user) {
      return res.status(404).json({ error: "Gebruiker niet gevonden." });
    }
    if (user.rank === "Ownership") {
      return res.status(400).json({ error: "Ownership kan niet gebanned worden." });
    }

    const banReasonFinal = banned ? reason || "Account banned by owner." : "";
    user.banned = banned;
    user.banReason = banReasonFinal;
    await user.save();

    if (banned) {
      await SessionModel.deleteMany({ $or: [{ userId: user._id }, { email: user.email }] });
      if (user.lastIp) {
        await BannedEntityModel.updateOne(
          { type: "ip", value: user.lastIp },
          { $set: { reason: banReasonFinal } },
          { upsert: true }
        );
      }
      if (user.discordId) {
        await BannedEntityModel.updateOne(
          { type: "discordId", value: user.discordId },
          { $set: { reason: banReasonFinal } },
          { upsert: true }
        );
      }
    } else {
      if (user.lastIp) {
        await BannedEntityModel.deleteOne({ type: "ip", value: user.lastIp });
      }
      if (user.discordId) {
        await BannedEntityModel.deleteOne({ type: "discordId", value: user.discordId });
      }
    }

    await TicketModel.updateMany({ userEmail: email }, { userBanned: banned });

    res.json({ user: { email: user.email, banned: user.banned, banReason: user.banReason } });
  } catch (err) {
    console.error("POST /api/admin/users/ban fout:", err);
    res.status(500).json({ error: "Kon ban-status niet bijwerken." });
  }
});

app.get("/api/admin/backup", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Alleen de owner mag een backup exporteren." });
    }

    const [users, tickets, maintenance, bannedEntities] = await Promise.all([
      UserModel.find({}).select("-passwordHash").lean(),
      TicketModel.find({}).lean(),
      getMaintenanceState(),
      BannedEntityModel.find({}).lean()
    ]);

    res.json({ exportedAt: new Date().toISOString(), maintenance, bannedEntities, users, tickets });
  } catch (err) {
    console.error("GET /api/admin/backup fout:", err);
    res.status(500).json({ error: "Backup mislukt." });
  }
});

app.post("/api/admin/reset-data", async (req, res) => {
  try {
    const auth = await resolveAuth(req);
    if (!auth.isOwner) {
      return res.status(403).json({ error: "Alleen de owner mag data resetten." });
    }

    await TicketModel.deleteMany({});
    await BannedEntityModel.deleteMany({});
    if (OWNER_EMAIL) {
      await UserModel.deleteMany({ email: { $ne: OWNER_EMAIL } });
    } else {
      await UserModel.deleteMany({ rank: { $ne: "Ownership" } });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error("POST /api/admin/reset-data fout:", err);
    res.status(500).json({ error: "Reset mislukt." });
  }
});

// ==========================================
// START SERVER
// ==========================================
async function start() {
  if (!MONGODB_URI) {
    console.error("MONGODB_URI ontbreekt in environment variabelen.");
    process.exit(1);
  }

  await mongoose.connect(MONGODB_URI);
  console.log("Verbonden met MongoDB.");

  app.listen(PORT, () => {
    console.log(`BotForge Studio draait op poort ${PORT}`);
  });
}

start().catch((err) => {
  console.error("Opstartfout:", err);
  process.exit(1);
});
