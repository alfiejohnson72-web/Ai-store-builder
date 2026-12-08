// Tests the built-in WebSocket client and the button acknowledgement against a local fake Slack. Run: node tests/socket.test.js
const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

Object.assign(process.env, {
  SLACK_APP_TOKEN: "xapp-test", SLACK_BOT_TOKEN: "xoxb-test", SLACK_USER_TOKEN: "xoxp-test",
  CLAIM_USER_ID: "UME", CONTROL_CHANNEL: "CCTRL", CLAIM_CHANNELS: "CLEADS", OPTIN2_CHANNEL: "",
});
const calls = [];
global.fetch = async (url, opts) => {
  calls.push({ method: url.split("/").pop(), body: JSON.parse(opts.body || "{}"), at: Date.now() });
  await new Promise((r) => setTimeout(r, 50)); // Slack's Web API takes a moment
  return { status: 200, json: async () => ({ ok: true, ts: (Date.now() / 1000).toFixed(6), messages: [] }) };
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lc-"));
fs.mkdirSync(path.join(tmp, "src"));
fs.copyFileSync(path.join(__dirname, "..", "src", "index.js"), path.join(tmp, "src", "index.js"));
const bot = require(path.join(tmp, "src", "index.js"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A tiny WebSocket server, like Slack's end of the line. pongs: whether it answers pings.
function fakeSlack({ pongs = true } = {}) {
  const got = []; // text frames and pings the client sent
  const clients = [];
  const server = net.createServer((c) => {
    clients.push(c);
    let buf = Buffer.alloc(0), up = false;
    c.on("error", () => {});
    c.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      if (!up) {
        const end = buf.indexOf("\r\n\r\n");
        if (end < 0) return;
        const key = /Sec-WebSocket-Key: (.+)\r\n/.exec(buf.subarray(0, end).toString())[1];
        buf = buf.subarray(end + 4);
        up = true;
        const accept = crypto.createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
        c.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      }
      while (buf.length >= 6) {
        const op = buf[0] & 15;
        let len = buf[1] & 127, off = 2;
        if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
        if (buf.length < off + 4 + len) return;
        const mask = buf.subarray(off, off + 4);
        const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
        for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
        buf = buf.subarray(off + 4 + len);
        if (op === 1) got.push(data.toString());
        if (op === 9) { got.push("PING"); if (pongs) c.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); }
      }
    });
  });
  const sendText = (obj) => {
    const p = Buffer.from(JSON.stringify(obj));
    const head = p.length < 126 ? Buffer.from([0x81, p.length]) : Buffer.from([0x81, 126, p.length >> 8, p.length & 255]);
    for (const c of clients) c.write(Buffer.concat([head, p]));
  };
  const ping = () => { for (const c of clients) c.write(Buffer.from([0x89, 0])); };
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r({ url: `ws://127.0.0.1:${server.address().port}/link?x=1`, got, sendText, ping, close: () => { clients.forEach((c) => c.destroy()); server.close(); } })));
}

(async () => {
  let n = 0;
  const test = async (name, fn) => { calls.length = 0; await fn(); console.log("ok -", name); n++; };

  await test("connects, receives a message, sends a reply, answers Slack's ping", async () => {
    const srv = await fakeSlack();
    const sock = bot.openSocket(srv.url);
    const msgs = [];
    await new Promise((r) => (sock.onopen = r));
    sock.onmessage = (m) => msgs.push(JSON.parse(m.data));
    srv.sendText({ type: "hello", num_connections: 1, pad: "x".repeat(300) }); // also a 16-bit length frame
    await wait(50);
    assert.strictEqual(msgs[0].type, "hello");
    sock.send(JSON.stringify({ envelope_id: "e1" }));
    await wait(50);
    assert.deepStrictEqual(srv.got, ['{"envelope_id":"e1"}']);
    sock.close();
    srv.close();
  });

  await test("drops a connection within seconds when Slack stops answering (dead line)", async () => {
    const srv = await fakeSlack({ pongs: false });
    const sock = bot.openSocket(srv.url, { pingEvery: 100, deadAfter: 350 });
    let closedAt = 0;
    sock.onclose = () => (closedAt = Date.now());
    await new Promise((r) => (sock.onopen = r));
    const t0 = Date.now();
    await wait(800);
    assert.ok(closedAt, "should have closed");
    assert.ok(closedAt - t0 < 700, `closed after ${closedAt - t0}ms`);
    assert.ok(srv.got.includes("PING"), "should have pinged");
    srv.close();
  });

  await test("keeps a healthy connection open while Slack answers pings", async () => {
    const srv = await fakeSlack({ pongs: true });
    const sock = bot.openSocket(srv.url, { pingEvery: 100, deadAfter: 350 });
    let closed = false;
    sock.onclose = () => (closed = true);
    await new Promise((r) => (sock.onopen = r));
    await wait(800);
    assert.strictEqual(closed, false);
    assert.strictEqual(sock.readyState, 1);
    sock.close();
    srv.close();
  });

  await test("a button press is acknowledged before any Slack call is made", async () => {
    const sent = [];
    const sock = { send: (t) => sent.push({ t: JSON.parse(t), at: Date.now(), callsBefore: calls.length }) };
    bot.onSocketMessage(sock, JSON.stringify({ type: "interactive", envelope_id: "env-1", payload: { user: { id: "UME" }, actions: [{ action_id: "on" }] } }));
    assert.strictEqual(sent.length, 1, "acked synchronously");
    assert.strictEqual(sent[0].t.envelope_id, "env-1");
    assert.strictEqual(sent[0].callsBefore, 0, "nothing sent to Slack before the ack");
    assert.strictEqual(bot.state.armed, true);
    bot.disarm("both");
    await wait(200);
  });

  await test("a button press is acknowledged even if handling it blows up, and for anyone's press", async () => {
    const sent = [];
    const sock = { send: (t) => sent.push(JSON.parse(t)) };
    bot.onSocketMessage(sock, JSON.stringify({ type: "interactive", envelope_id: "env-2", payload: null }));
    bot.onSocketMessage(sock, JSON.stringify({ type: "interactive", envelope_id: "env-3", payload: { user: { id: "USOMEONE" }, actions: [{ action_id: "on" }] } }));
    bot.onSocketMessage(sock, JSON.stringify({ type: "interactive", envelope_id: "env-4", payload: { user: { id: "UME" }, actions: [{ action_id: "unknown" }] } }));
    assert.deepStrictEqual(sent.map((s) => s.envelope_id), ["env-2", "env-3", "env-4"]);
  });

  await test("events are acknowledged too, after the lead is handled", async () => {
    const sent = [];
    const sock = { send: (t) => sent.push(JSON.parse(t)) };
    bot.onSocketMessage(sock, JSON.stringify({ type: "events_api", envelope_id: "env-5", payload: { event: { type: "message", channel: "COTHER", ts: "1.0", text: "hi" } } }));
    assert.deepStrictEqual(sent.map((s) => s.envelope_id), ["env-5"]);
  });

  await test("warns in Bot Control when another copy of the bot is connected", async () => {
    bot.onSocketMessage({ send() {} }, JSON.stringify({ type: "hello", num_connections: 2 }));
    await wait(100);
    const warn = calls.find((c) => c.method === "chat.postMessage" && /Another copy/.test(c.body.text || ""));
    assert.ok(warn, "should warn about the other copy");
  });

  console.log(`\nAll ${n} tests passed.`);
  process.exit(0);
})().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
