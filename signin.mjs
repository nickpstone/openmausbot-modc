// Password sign-in for OpenMausBot on Omarchy Server.
//
// OpenMausBot has no passwords: a browser signs in once with a one-time pairing code that the server mints for its
// owner. The App Store has no terminal to run `openmausbot pair` in, so this page takes the app password instead and,
// when it matches, mints a code over the server's loopback API (the owner, as the CLI is), redeems it on the browser's
// behalf over the same socket the browser's own requests use, and hands the browser the session cookie OpenMausBot set.
import { createServer, request } from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { timingSafeEqual, createHash } from "node:crypto";

const PORT = Number(process.env.OMARCHY_SIGNIN_PORT || 8090);
const OMB_PORT = Number(process.env.OMB_PORT || 8799);
const OMB_SOCKET = process.env.OMB_TUNNEL_SOCKET || "/run/openmausbot/http.sock";
const PASSWORD = process.env.OMB_APP_PASSWORD || "";
const PAGE = readFileSync(new URL("./signin.html", import.meta.url), "utf8");

const digest = (s) => createHash("sha256").update(String(s)).digest();
const matches = (given) => PASSWORD !== "" && timingSafeEqual(digest(given), digest(PASSWORD));

// A wrong password waits a little longer each time, per address, so guessing is slow.
const failures = new Map();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function page(res, status, message = "") {
  const html = PAGE.replace("{{MESSAGE}}", message.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]));
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-frame-options": "DENY" });
  res.end(html);
}

async function mintCode() {
  const r = await fetch(`http://127.0.0.1:${OMB_PORT}/api/auth/pairing`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-openmausbot-cli": "1" },
    body: JSON.stringify({ label: "Browser (Omarchy sign-in)", ttlMs: 120000 }),
    signal: AbortSignal.timeout(5000),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || typeof body.code !== "string") throw new Error(`pairing refused (${r.status}): ${body.error ?? "no code"}`);
  return body.code;
}

// The browser's own sign-in, made for it: a request on the socket is a remote one, as the browser's are, so the
// session and its cookie are exactly what OpenMausBot's /pair page would have got. An empty label lets OpenMausBot
// name the device from the browser's user agent.
function redeem(code, req, who) {
  const body = JSON.stringify({ code, cookie: true, label: "", attemptId: randomUUID() });
  return new Promise((resolve, reject) => {
    const out = request({
      socketPath: OMB_SOCKET, path: "/api/auth/pair", method: "POST", timeout: 5000,
      headers: {
        host: req.headers.host ?? "localhost", "content-type": "application/json", "content-length": Buffer.byteLength(body),
        "x-forwarded-for": who, "x-forwarded-proto": "http", "user-agent": req.headers["user-agent"] ?? "",
      },
    }, (res) => {
      res.resume();
      const cookies = res.headers["set-cookie"];
      if (res.statusCode === 200 && cookies?.length) resolve(cookies);
      else reject(new Error(`sign-in refused (${res.statusCode})`));
    });
    out.on("timeout", () => out.destroy(new Error("sign-in timed out")));
    out.on("error", reject);
    out.end(body);
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname !== "/omarchy-signin") { res.writeHead(404).end(); return; }
  if (req.method === "GET") return page(res, 200);
  if (req.method !== "POST") { res.writeHead(405).end(); return; }

  let raw = "";
  for await (const chunk of req) { raw += chunk; if (raw.length > 4096) { res.writeHead(413).end(); return; } }
  const password = new URLSearchParams(raw).get("password") ?? "";
  const who = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress).split(",")[0].trim();

  if (!matches(password.trim())) {
    const n = (failures.get(who) ?? 0) + 1;
    failures.set(who, n);
    await pause(Math.min(500 * 2 ** (n - 1), 15000));
    console.warn(`omarchy-signin: wrong password from ${who} (${n})`);
    return page(res, 401, "That password isn't right.");
  }
  failures.delete(who);
  try {
    const code = await mintCode();
    const cookies = await redeem(code, req, who);
    res.writeHead(303, { location: "/", "set-cookie": cookies, "cache-control": "no-store", "referrer-policy": "no-referrer" });
    res.end();
    console.log(`omarchy-signin: signed in a browser from ${who}`);
  } catch (error) {
    console.error(`omarchy-signin: ${error.message}`);
    page(res, 503, "OpenMausBot is still starting. Try again in a few seconds.");
  }
}).listen(PORT, "127.0.0.1", () => console.log(`omarchy-signin listening on 127.0.0.1:${PORT}`));
