// Tests the claim logic against a fake Slack (no network, no real keys). Run: node tests/claim.test.js
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

Object.assign(process.env, {
  SLACK_APP_TOKEN: "xapp-test", SLACK_BOT_TOKEN: "xoxb-test", SLACK_USER_TOKEN: "xoxp-test",
  CLAIM_USER_ID: "UME", CONTROL_CHANNEL: "CCTRL", CLAIM_CHANNELS: "CLEADS", OPTIN2_CHANNEL: "",
});
const calls = [];
let tsN = 1000;
global.fetch = async (url, opts) => {
  const method = url.split("/").pop();
  const body = JSON.parse(opts.body || "{}");
  calls.push({ method, token: opts.headers.Authorization.slice(7), body });
  return { status: 200, json: async () => ({ ok: true, ts: (Date.now() / 1000 + (tsN++) * 1e-6).toFixed(6), messages: [] }) };
};

// Keep the real state.json untouched: point the bot at a temp copy of the repo.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lc-"));
fs.mkdirSync(path.join(tmp, "src"));
fs.copyFileSync(path.join(__dirname, "..", "src", "index.js"), path.join(tmp, "src", "index.js"));
const bot = require(path.join(tmp, "src", "index.js"));
bot.config.post = (body) => bot.slack("chat.postMessage", "xoxp-test", body); // the fast lane, through the fake Slack

const tReplies = () => calls.filter((c) => c.method === "chat.postMessage" && c.token === "xoxp-test");
let freshN = 0;
const fresh = () => (Date.now() / 1000 - 1 + (freshN++) * 0.001).toFixed(6); // a just-posted Slack ts
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lead = (extra = {}) => ({
  type: "message", channel: "CLEADS", ts: String(Date.now() / 1000), bot_id: "BAIBOT", subtype: "bot_message",
  bot_profile: { name: "AIBot" }, text: "🚨 New Lead Alert ~ n8n\nName: Gwen", ...extra,
});

(async () => {
  let n = 0;
  const test = async (name, fn) => { calls.length = 0; bot.state.armed = false; bot.state.armedSecond = false; bot.state.stayOn = false; bot.state.stayOnSecond = false; bot.state.second = null; bot.state.leadBotId = null; await fn(); console.log("ok -", name); n++; };
  const withSecond = () => { bot.state.second = "COPT2"; if (!bot.state.channels.includes("COPT2")) bot.state.channels.push("COPT2"); };

  await test("replies exactly one 't' to an AIBot lead, then turns OFF", async () => {
    bot.arm();
    await bot.claim(lead());
    await wait(1500); // longer than any follow-up gap used to be
    assert.strictEqual(tReplies().length, 1);
    assert.strictEqual(tReplies()[0].body.text, "t");
    assert.strictEqual(tReplies()[0].body.channel, "CLEADS");
    assert.ok(tReplies()[0].body.thread_ts);
    assert.strictEqual(bot.state.armed, false);
  });

  await test("only one lead per On", async () => {
    bot.arm();
    await Promise.all([bot.claim(lead({ ts: fresh() })), bot.claim(lead({ ts: fresh() }))]);
    await wait(50);
    assert.strictEqual(tReplies().length, 1);
  });

  await test("ignores messages from people", async () => {
    bot.arm();
    await bot.claim({ type: "message", channel: "CLEADS", ts: fresh(), user: "USOMEONE", text: "New Lead Alert" });
    assert.strictEqual(tReplies().length, 0);
    assert.strictEqual(bot.state.armed, true);
  });

  await test("ignores other apps", async () => {
    bot.arm();
    await bot.claim(lead({ bot_id: "BOTHER", bot_profile: { name: "Zapier" } }));
    assert.strictEqual(tReplies().length, 0);
    assert.strictEqual(bot.state.armed, true);
  });

  await test("ignores AIBot messages that are not a New Lead Alert", async () => {
    bot.arm();
    await bot.claim(lead({ text: "Daily summary: 12 leads today" }));
    assert.strictEqual(tReplies().length, 0);
    assert.strictEqual(bot.state.armed, true);
  });

  await test("finds the alert text inside Slack blocks", async () => {
    bot.arm();
    await bot.claim(lead({ text: "", blocks: [{ type: "section", text: { type: "mrkdwn", text: ":rotating_light: New Lead Alert ~ n8n" } }] }));
    assert.strictEqual(tReplies().length, 1);
  });

  await test("never replies to Jase Chijioke and stays ON", async () => {
    bot.arm();
    await bot.claim(lead({ text: "New Lead Alert ~ n8n\nName: Jase Chijioke" }));
    assert.strictEqual(tReplies().length, 0);
    assert.strictEqual(bot.state.armed, true);
  });

  await test("does nothing while OFF", async () => {
    await bot.claim(lead());
    assert.strictEqual(tReplies().length, 0);
  });

  await test("does not reply in other channels", async () => {
    bot.arm();
    await bot.claim(lead({ channel: "CRANDOM" }));
    assert.strictEqual(tReplies().length, 0);
  });

  await test("after locking to AIBot's app ID, a different app named AIBot is ignored", async () => {
    bot.state.leadBotId = "BAIBOT";
    bot.arm();
    await bot.claim(lead({ bot_id: "BFAKE" }));
    assert.strictEqual(tReplies().length, 0);
  });

  await test("opt-in 2: a lead there turns off only opt-in 2, opt-in 1 stays ON", async () => {
    withSecond();
    bot.arm();
    await bot.claim(lead({ channel: "COPT2", ts: fresh() }));
    assert.strictEqual(tReplies().length, 1);
    assert.strictEqual(bot.state.armed, true);
    assert.strictEqual(bot.state.armedSecond, false);
    await bot.claim(lead({ channel: "COPT2", ts: fresh() })); // opt-in 2 is done until it is switched on again
    assert.strictEqual(tReplies().length, 1);
    await bot.claim(lead({ ts: fresh() })); // opt-in 1 still claims
    assert.strictEqual(tReplies().length, 2);
    assert.strictEqual(tReplies()[1].body.channel, "CLEADS");
    assert.strictEqual(bot.state.armed, false);
  });

  await test("opt-in 1: a lead there turns off only opt-in 1, opt-in 2 stays ON", async () => {
    withSecond();
    bot.arm();
    await bot.claim(lead({ ts: fresh() }));
    assert.strictEqual(bot.state.armed, false);
    assert.strictEqual(bot.state.armedSecond, true);
    await bot.claim(lead({ channel: "COPT2", ts: fresh() }));
    assert.strictEqual(tReplies().length, 2);
    assert.strictEqual(bot.state.armedSecond, false);
  });

  await test("buttons: 'Watch opt-in 2' arms only opt-in 2, 'Watch opt-in 1' arms only opt-in 1", async () => {
    withSecond();
    const press = (id) => bot.onMessage({ type: "interactive", payload: { user: { id: "UME" }, actions: [{ action_id: id }] } });
    press("on2");
    assert.strictEqual(bot.state.armedSecond, true);
    assert.strictEqual(bot.state.armed, false);
    await bot.claim(lead({ ts: fresh() })); // opt-in 1 is off: ignored
    assert.strictEqual(tReplies().length, 0);
    await bot.claim(lead({ channel: "COPT2", ts: fresh() }));
    assert.strictEqual(tReplies().length, 1);
    assert.strictEqual(bot.state.armedSecond, false);
    press("on");
    assert.strictEqual(bot.state.armed, true);
    assert.strictEqual(bot.state.armedSecond, false);
    press("on2_keep");
    press("off");
    assert.strictEqual(bot.state.armed, false);
    assert.strictEqual(bot.state.armedSecond, true);
    await bot.claim(lead({ channel: "COPT2", ts: fresh() }));
    await bot.claim(lead({ channel: "COPT2", ts: fresh() }));
    assert.strictEqual(tReplies().length, 3);
    assert.strictEqual(bot.state.armedSecond, true); // keep going
    press("off2");
    assert.strictEqual(bot.state.armedSecond, false);
    await wait(100);
  });

  await test("each lane keeps its own mode: opt-in 1 keep going, opt-in 2 one lead", async () => {
    withSecond();
    bot.arm(true, "1");
    bot.arm(false, "2");
    await bot.claim(lead({ ts: fresh() }));
    await bot.claim(lead({ channel: "COPT2", ts: fresh() }));
    await bot.claim(lead({ ts: fresh() }));
    await bot.claim(lead({ channel: "COPT2", ts: fresh() }));
    assert.strictEqual(tReplies().length, 3);
    assert.strictEqual(bot.state.armed, true);
    assert.strictEqual(bot.state.armedSecond, false);
  });

  await test("typed 'on 2', 'off 2', 'on 1 all'", async () => {
    withSecond();
    const type = (text) => bot.control({ channel: "CCTRL", user: "UME", ts: fresh(), text });
    type("on 2");
    assert.deepStrictEqual([bot.state.armed, bot.state.armedSecond], [false, true]);
    type("on 1 all");
    assert.deepStrictEqual([bot.state.armed, bot.state.stayOn, bot.state.armedSecond], [true, true, true]);
    type("off 2");
    assert.deepStrictEqual([bot.state.armed, bot.state.armedSecond], [true, false]);
    type("off");
    assert.deepStrictEqual([bot.state.armed, bot.state.armedSecond], [false, false]);
    await wait(100);
  });

  await test("without a second channel, a lead in any watched channel turns everything OFF", async () => {
    if (!bot.state.channels.includes("COPT2")) bot.state.channels.push("COPT2");
    bot.arm();
    await bot.claim(lead({ channel: "COPT2", ts: fresh() }));
    assert.strictEqual(bot.state.armed, false);
    await bot.claim(lead({ ts: fresh() }));
    assert.strictEqual(tReplies().length, 1);
  });

  await test("'second #channel' and 'second off' commands from Bot Control", async () => {
    bot.control({ channel: "CCTRL", user: "UME", ts: fresh(), text: "second <#COPT9|optin-2>" });
    assert.strictEqual(bot.state.second, "COPT9");
    assert.ok(bot.state.channels.includes("COPT9"));
    bot.control({ channel: "CCTRL", user: "UME", ts: fresh(), text: "on" });
    assert.strictEqual(bot.state.armedSecond, true);
    bot.control({ channel: "CCTRL", user: "UME", ts: fresh(), text: "second off" });
    assert.strictEqual(bot.state.secondCleared, true);
    assert.strictEqual(bot.state.second, null);
    assert.strictEqual(bot.state.armedSecond, false);
    bot.control({ channel: "CCTRL", user: "UME", ts: fresh(), text: "off" });
    assert.strictEqual(bot.state.armed, false);
    await wait(100);
  });

  await test("never claims a lead older than a minute (e.g. found after downtime) and stays ON", async () => {
    bot.arm();
    await bot.claim(lead({ ts: String(Date.now() / 1000 - 25 * 60) }));
    assert.strictEqual(tReplies().length, 0);
    assert.strictEqual(bot.state.armed, true);
  });

  await test("stay-on mode: claims every new lead and stays ON until Off", async () => {
    bot.arm(true);
    await bot.claim(lead({ ts: fresh() }));
    await bot.claim(lead({ ts: fresh() }));
    assert.strictEqual(tReplies().length, 2);
    assert.strictEqual(bot.state.armed, true);
    bot.control({ channel: "CCTRL", user: "UME", ts: fresh(), text: "off" });
    await bot.claim(lead({ ts: fresh() }));
    assert.strictEqual(tReplies().length, 2);
    await wait(50);
  });

  await test("stay-on mode: the same lead seen twice (live + backup check) gets only one 't'", async () => {
    bot.arm(true);
    const one = lead({ ts: fresh() });
    await Promise.all([bot.claim(one), bot.claim({ ...one })]);
    await bot.claim({ ...one });
    assert.strictEqual(tReplies().length, 1);
    await wait(50);
  });

  await test("stay-on mode: an opt-in 2 lead keeps everything ON", async () => {
    withSecond();
    bot.arm(true);
    await bot.claim(lead({ channel: "COPT2", ts: fresh() }));
    await bot.claim(lead({ ts: fresh() }));
    assert.strictEqual(tReplies().length, 2);
    assert.strictEqual(bot.state.armed, true);
    assert.strictEqual(bot.state.armedSecond, true);
    await wait(50);
  });

  await test("'on' claims one lead then OFF; 'on all' keeps going until 'off'", async () => {
    bot.control({ channel: "CCTRL", user: "UME", ts: fresh(), text: "on" });
    await bot.claim(lead({ ts: fresh() }));
    await bot.claim(lead({ ts: fresh() }));
    assert.strictEqual(tReplies().length, 1);
    assert.strictEqual(bot.state.armed, false);
    bot.control({ channel: "CCTRL", user: "UME", ts: fresh(), text: "on all" });
    await bot.claim(lead({ ts: fresh() }));
    await bot.claim(lead({ ts: fresh() }));
    assert.strictEqual(tReplies().length, 3);
    assert.strictEqual(bot.state.armed, true);
    bot.control({ channel: "CCTRL", user: "UME", ts: fresh(), text: "off" });
    assert.strictEqual(bot.state.armed, false);
    bot.control({ channel: "CCTRL", user: "UME", ts: fresh(), text: "on" });
    assert.strictEqual(bot.state.stayOn, false); // plain On is back to one lead
    await wait(100);
  });

  console.log(`\nAll ${n} tests passed.`);
  process.exit(0);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
