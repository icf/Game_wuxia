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

function runEdge(url, screenshotPath, extraArgs = []) {
  const args = [
    "--headless",
    "--disable-gpu",
    "--no-sandbox",
    "--hide-scrollbars",
    `--user-data-dir=${PROFILE}`,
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
    proc.on("close", async () => {
      // Edge 退出后截图文件可能还在落盘，稍等一下再检查
      for (let attempt = 0; attempt < 20; attempt += 1) {
        if (fs.existsSync(screenshotPath) && fs.statSync(screenshotPath).size > 0) {
          resolve({ ok: true, out });
          return;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      reject(new Error(`截图未生成: ${out.slice(-300)}`));
    });
    proc.on("error", reject);
    setTimeout(() => { proc.kill(); }, 30000);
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
