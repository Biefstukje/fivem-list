import express from "express";
import fetch from "node-fetch";
import cors from "cors";

const app = express();
app.use(cors());
app.use(express.static("public"));

// ======= HIER JOUW SERVERS AANGEVEN =======
// type "cfx": gebruik de cfx.re/join code (bijv. abcd12)
// type "ip":  gebruik IP:PORT (bijv. 1.2.3.4:30120)
const SERVERS = [
  { id: "hollandia", label: "Hollandia Roleplay", type: "cfx", code: "JOUWCODEHIER" }
  // Voorbeeld extra server:
  // { id: "testserver", label: "Mijn Testserver", type: "ip", address: "1.2.3.4:30120" },
];
// ==========================================

const cache = new Map();
const REFRESH_MS = 30000;

async function fetchWithTimeout(url, timeoutMs = 5000, headers = {}) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers });
    return res;
  } finally {
    clearTimeout(t);
  }
}

async function fetchCfx(server) {
  const url = `https://servers-frontend.fivem.net/api/servers/single/${server.code}`;
  const res = await fetchWithTimeout(url, 7000, { "User-Agent": "custom-fivem-list/1.0" });
  if (!res.ok) throw new Error(`cfx ${server.code} status ${res.status}`);
  const json = await res.json();
  const d = json && (json.Data || json.data || json);

  const players = Number(d?.clients ?? 0);
  const maxPlayers = Number(d?.sv_maxclients ?? 0);
  const hostname = d?.hostname ?? server.label ?? server.code;
  const connectEndpoint = d?.connectEndPoints?.[0] || `cfx.re/join/${server.code}`;

  return {
    id: server.id,
    label: server.label,
    online: maxPlayers > 0,
    players,
    maxPlayers,
    hostname,
    map: d?.mapname || null,
    gametype: d?.gametype || null,
    connect: connectEndpoint,
    joinLink: `fivem://connect/cfx.re/join/${server.code}`,
    source: "cfx",
  };
}

async function fetchIp(server) {
  const [host, port] = server.address.split(":");
  const base = `http://${host}:${port}`;

  const infoRes = await fetchWithTimeout(`${base}/info.json`, 5000);
  if (!infoRes.ok) throw new Error(`info.json status ${infoRes.status}`);
  const info = await infoRes.json();

  let playersList = [];
  try {
    const playersRes = await fetchWithTimeout(`${base}/players.json`, 5000);
    if (playersRes.ok) playersList = await playersRes.json();
  } catch {}

  const players = Array.isArray(playersList) ? playersList.length : Number(info?.clients ?? 0);
  const maxPlayers = Number(info?.sv_maxclients ?? info?.vars?.sv_maxClients ?? 0);
  const hostname = info?.vars?.sv_hostname ?? info?.hostname ?? server.label ?? server.address;

  return {
    id: server.id,
    label: server.label,
    online: true,
    players,
    maxPlayers,
    hostname,
    map: info?.mapname || info?.vars?.mapname || null,
    gametype: info?.gametype || info?.vars?.gametype || null,
    connect: server.address,
    joinLink: `fivem://connect/${server.address}`,
    source: "ip",
  };
}

async function fetchOne(server) {
  try {
    if (server.type === "cfx") return await fetchCfx(server);
    if (server.type === "ip")  return await fetchIp(server);
    throw new Error("Unsupported server type");
  } catch (e) {
    return {
      id: server.id,
      label: server.label,
      online: false,
      players: 0,
      maxPlayers: 0,
      hostname: server.label,
      map: null,
      gametype: null,
      connect: server.type === "ip" ? server.address : (server.code ? `cfx.re/join/${server.code}` : null),
      joinLink: server.type === "ip"
        ? `fivem://connect/${server.address}`
        : server.code
        ? `fivem://connect/cfx.re/join/${server.code}`
        : null,
      source: server.type,
    };
  }
}

async function refreshAll() {
  await Promise.all(
    SERVERS.map(async (s) => {
      const data = await fetchOne(s);
      cache.set(s.id, { data, ts: Date.now() });
    })
  );
}
setInterval(refreshAll, REFRESH_MS);
await refreshAll();

app.get("/api/servers", (req, res) => {
  const out = SERVERS.map((s) => cache.get(s.id)?.data || ({
    id: s.id, label: s.label, online: false, players: 0, maxPlayers: 0, hostname: s.label, source: s.type
  }));
  res.json({ updatedAt: new Date().toISOString(), servers: out });
});

app.get("/api/servers/:id", (req, res) => {
  const row = cache.get(req.params.id)?.data;
  if (!row) return res.status(404).json({ error: "Not found" });
  res.json(row);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("Open nu: http://localhost:" + PORT);
});