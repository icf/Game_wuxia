"use strict";
// 真实浏览器验证：用系统 Edge 无头模式打开游戏，截图并检查渲染结果
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 4187;
const SHOT_DIR = path.join(__dirname, "..", "screenshots");
const PROFILE = path.join(process.env.TEMP || "C:\\Users\\70469\\AppData\\Local\\Temp", "edge-headless-wuxia");

// 每个测试用独立 profile，避免 Edge 的单实例锁导致进程互相等待
let profileSeq = 0;
function nextProfile() {
  profileSeq += 1;
  return `${PROFILE}-${profileSeq}`;
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    // /battle 路由返回一个注入了自动点击的页面，用于截取战斗界面
    if (url === "/battle") {
      const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")
        .replace("</body>", `<script>
          window.addEventListener("load", function () {
            setTimeout(function () {
              var start = document.getElementById("start-battle");
              if (start) start.click();
            }, 300);
          });
        </script></body>`);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
      return;
    }
    const file = path.join(__dirname, "..", url === "/" ? "index.html" : url.slice(1));
    fs.readFile(file, (err, content) => {
      if (err) { res.writeHead(404).end("not found"); return; }
      const ext = path.extname(file);
      const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
      res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" }).end(content);
    });
  });
  return new Promise((resolve) => server.listen(PORT, "127.0.0.1", () => resolve(server)));
}

// 用 Edge 导出渲染后的 DOM
function dumpDom(url) {
  return new Promise((resolve, reject) => {
    const proc = spawn(EDGE, [
      "--headless",
      "--disable-gpu",
      "--no-sandbox",
      `--user-data-dir=${nextProfile()}`,
      "--virtual-time-budget=4000",
      "--dump-dom",
      url,
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    proc.stdout.on("data", (d) => { out += d; });
    proc.stderr.on("data", (d) => { out += d; });
    const killer = setTimeout(() => { try { proc.kill("SIGKILL"); } catch (e) {} }, 20000);
    proc.on("close", () => { clearTimeout(killer); resolve(out); });
    proc.on("error", (error) => { clearTimeout(killer); reject(error); });
  });
}

// 在页面中运行一段检查脚本，把结果写进一个可见的元素，再截图后人工/像素验证
// 更实用的做法：用注入脚本把断言结果渲染成一个醒目的横幅
function pageWithProbe(script) {
  return fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")
    .replace("</body>", `<script>
      window.addEventListener("load", function () {
        setTimeout(function () {
          try {
            ${script}
          } catch (error) {
            document.title = "PROBE-FAIL: " + error.message;
          }
        }, 400);
      });
    </script></body>`);
}

function runEdge(url, screenshotPath, extraArgs = []) {
  const args = [
    "--headless",
    "--disable-gpu",
    "--no-sandbox",
    "--hide-scrollbars",
    `--user-data-dir=${nextProfile()}`,
    "--window-size=1400,1000",
    `--screenshot=${screenshotPath}`,
    "--virtual-time-budget=4000",
    ...extraArgs,
    url,
  ];
  return new Promise((resolve, reject) => {
    const proc = spawn(EDGE, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    proc.stdout.on("data", (d) => { out += d; });
    proc.stderr.on("data", (d) => { out += d; });
    const killer = setTimeout(() => { try { proc.kill("SIGKILL"); } catch (e) {} }, 25000);
    proc.on("close", () => {
      clearTimeout(killer);
      // Edge 退出后截图文件可能还在落盘，稍等一下再检查
      (async () => {
        for (let attempt = 0; attempt < 20; attempt += 1) {
          if (fs.existsSync(screenshotPath) && fs.statSync(screenshotPath).size > 0) {
            resolve({ ok: true, out });
            return;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
        reject(new Error(`截图未生成: ${out.slice(-300)}`));
      })();
    });
    proc.on("error", (error) => { clearTimeout(killer); reject(error); });
  });
}

const edgeAvailable = fs.existsSync(EDGE);

test("整备页在真实浏览器中正常渲染", { skip: !edgeAvailable && "本机未安装 Edge" }, async () => {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const server = await startServer();
  try {
    const shot = path.join(SHOT_DIR, "setup.png");
    await runEdge(`http://127.0.0.1:${PORT}/`, shot);
    const size = fs.statSync(shot).size;
    assert.ok(size > 5000, `截图应包含实际渲染内容，文件大小 ${size}`);
  } finally {
    server.close();
  }
});

test("战斗页在真实浏览器中正常渲染", { skip: !edgeAvailable && "本机未安装 Edge" }, async () => {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const server = await startServer();
  try {
    const shot = path.join(SHOT_DIR, "battle.png");
    await runEdge(`http://127.0.0.1:${PORT}/battle`, shot);
    assert.ok(fs.existsSync(shot));
    const size = fs.statSync(shot).size;
    assert.ok(size > 5000, `截图应包含实际渲染内容，文件大小 ${size}`);
  } finally {
    server.close();
  }
});

test("整备页渲染出四关流程与音效开关", { skip: !edgeAvailable && "本机未安装 Edge" }, async () => {
  const server = await startServer();
  try {
    // 探测脚本把断言结果 POST 回本地服务，服务端据此断言
    let probeResult = null;
    const probeServer = http.createServer((req, res) => {
      if (req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => { body += chunk; });
        req.on("end", () => {
          probeResult = body;
          res.writeHead(200, { "Access-Control-Allow-Origin": "*" }).end("ok");
        });
        return;
      }
      res.writeHead(200, { "Access-Control-Allow-Origin": "*" }).end("ok");
    });
    await new Promise((resolve) => probeServer.listen(PORT + 1, "127.0.0.1", resolve));

    const probe = `
      var checks = [];
      function has(selector) { return !!document.querySelector(selector); }
      checks.push(has("[data-skill-hero]") ? "OK-skill-picker" : "FAIL-skill-picker");
      checks.push(has("[data-weapon-hero]") ? "OK-weapon-picker" : "FAIL-weapon-picker");
      checks.push(has("#toggle-sound") ? "OK-sound-toggle" : "FAIL-sound-toggle");
      var status = document.querySelector(".combat-status");
      checks.push(status && status.textContent.indexOf("01 / 04") >= 0 ? "OK-encounter-count" : "FAIL-encounter-count");
      checks.push(window.JianghuAudio ? "OK-audio-module" : "FAIL-audio-module");
      checks.push(window.JianghuFX ? "OK-fx-module" : "FAIL-fx-module");
      fetch("http://127.0.0.1:${PORT + 1}/result", { method: "POST", body: checks.join(" ") });
    `;
    const html = pageWithProbe(probe);
    // 探测服务器必须同时提供静态资源，否则脚本加载不到、页面无法渲染
    const htmlServer = http.createServer((req, res) => {
      const url = req.url.split("?")[0];
      if (url === "/" || url === "/index.html") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
        return;
      }
      const file = path.join(__dirname, "..", url.slice(1));
      fs.readFile(file, (err, content) => {
        if (err) { res.writeHead(404).end("not found"); return; }
        const ext = path.extname(file);
        const types = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
        res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" }).end(content);
      });
    });
    await new Promise((resolve) => htmlServer.listen(PORT + 2, "127.0.0.1", resolve));

    await runEdge(`http://127.0.0.1:${PORT + 2}/`, path.join(SHOT_DIR, "probe-setup.png"));
    // 等待探测回调到达
    for (let i = 0; i < 20 && probeResult === null; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
    }
    htmlServer.close();
    probeServer.close();
    assert.ok(probeResult !== null, "探测脚本应回调结果");
    assert.ok(!probeResult.includes("FAIL"), `探测应全部通过，实际: ${probeResult}`);
    assert.ok(probeResult.includes("OK-encounter-count"), "应显示四关流程");
    assert.ok(probeResult.includes("OK-audio-module"), "音频模块应加载");
    assert.ok(probeResult.includes("OK-fx-module"), "特效模块应加载");
  } finally {
    server.close();
  }
});

test("战斗页渲染出招式按钮与棋盘", { skip: !edgeAvailable && "本机未安装 Edge" }, async () => {
  const server = await startServer();
  try {
    let probeResult = null;
    const probeServer = http.createServer((req, res) => {
      if (req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => { body += chunk; });
        req.on("end", () => {
          probeResult = body;
          res.writeHead(200, { "Access-Control-Allow-Origin": "*" }).end("ok");
        });
        return;
      }
      res.writeHead(200, { "Access-Control-Allow-Origin": "*" }).end("ok");
    });
    await new Promise((resolve) => probeServer.listen(PORT + 1, "127.0.0.1", resolve));

    const probe = `
      var checks = [];
      checks.push(document.querySelector(".skill-list") ? "OK-skill-panel" : "FAIL-skill-panel");
      checks.push(document.querySelector('[data-action="lunge"]') ? "OK-skill-button" : "FAIL-skill-button");
      checks.push(document.querySelector(".battle-board") ? "OK-board" : "FAIL-board");
      checks.push(document.querySelectorAll(".tile").length === 80 ? "OK-tile-count" : "FAIL-tile-count");
      fetch("http://127.0.0.1:${PORT + 1}/result", { method: "POST", body: checks.join(" ") });
    `;
    // 先点击开始战斗，再探测
    const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")
      .replace("</body>", `<script>
        window.addEventListener("load", function () {
          setTimeout(function () {
            var start = document.getElementById("start-battle");
            if (start) start.click();
            setTimeout(function () {
              ${probe}
            }, 400);
          }, 300);
        });
      </script></body>`);
    const htmlServer = http.createServer((req, res) => {
      const url = req.url.split("?")[0];
      if (url === "/" || url === "/index.html") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
        return;
      }
      const file = path.join(__dirname, "..", url.slice(1));
      fs.readFile(file, (err, content) => {
        if (err) { res.writeHead(404).end("not found"); return; }
        const ext = path.extname(file);
        const types = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
        res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" }).end(content);
      });
    });
    await new Promise((resolve) => htmlServer.listen(PORT + 2, "127.0.0.1", resolve));

    await runEdge(`http://127.0.0.1:${PORT + 2}/`, path.join(SHOT_DIR, "probe-battle.png"));
    for (let i = 0; i < 24 && probeResult === null; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
    }
    htmlServer.close();
    probeServer.close();
    assert.ok(probeResult !== null, "探测脚本应回调结果");
    assert.ok(!probeResult.includes("FAIL"), `探测应全部通过，实际: ${probeResult}`);
    assert.ok(probeResult.includes("OK-skill-panel"), "应渲染招式面板");
    assert.ok(probeResult.includes("OK-tile-count"), "棋盘应为 80 格");
  } finally {
    server.close();
  }
});
