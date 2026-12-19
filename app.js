(function () {
  "use strict";
  const E = window.JianghuEngine;
  const Audio = window.JianghuAudio;
  const FX = window.JianghuFX;
  const app = document.getElementById("app");
  const game = E.createGame();
  let boardMode = null;
  let toastTimer = null;
  let undoStack = [];
  let confirmEndTurn = false;
  let enemyPresentationPlaying = false;
  const deathAnimationPlayed = new Set();
  // 待舍弃的手牌 uid（回合结束时玩家选择丢掉哪些牌）
  let discardSelection = [];
  // 已播放的战斗事件序号，用于去重：深拷贝快照里带着历史事件，
  // 靠序号判断哪些是新增的，避免回合结束时重复播放伤害动画
  let lastFxSeq = 0;

  const GLYPHS = { qin: "秦", yue: "岳", lan: "费", lan2: "兰", fei: "费" };

  function sfx(name) {
    Audio?.play(name);
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }

  function currentWeapon(hero) {
    return E.WEAPONS[game.loadouts[hero.id].weapon];
  }

  function weaponRule(weapon) {
    if (weapon.attackPattern === "adjacent") return "上下左右相邻一格";
    if (weapon.attackPattern === "line") return "直线两格起射 · 命中首个单位";
    return `攻击距离 ${weapon.range} 格`;
  }

  function heroSpeed(hero) {
    return E.speedForHero(hero, game.loadouts[hero.id]);
  }

  function toast(message) {
    let node = document.querySelector(".toast");
    if (!node) {
      node = document.createElement("div");
      node.className = "toast";
      document.body.appendChild(node);
    }
    node.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.remove(), 2300);
  }

  function header() {
    return `<header class="topbar">
      <div class="brand"><div class="brand-mark"><span>武</span></div><div class="brand-title">江湖试剑</div></div>
      <div class="top-meta"><span><i class="live-dot"></i>战斗原型</span><span class="top-meta-extra">四场演武 · 纯机制测试</span>
        <button type="button" id="toggle-sound" class="icon-button" aria-pressed="true" title="开关音效">音</button></div>
    </header>`;
  }

  function loadoutSummary() {
    return E.HEROES.map((hero) => {
      const weapon = currentWeapon(hero);
      const speed = heroSpeed(hero);
      const ap = E.actionPointsForSpeed(speed);
      const loadout = game.loadouts[hero.id];
      const skillNames = loadout.skills.map((id) => E.SKILLS[id]?.short || E.SKILLS[id]?.name).filter(Boolean);
      return `<div class="summary-line"><span class="portrait" style="width:29px;height:29px;flex-basis:29px;font-size:16px">${GLYPHS[hero.id]}</span>
        <span><strong>${escapeHtml(hero.name)}</strong><br><small>${escapeHtml(weapon.name)} · ${escapeHtml(skillNames.join("、") || "无招式")}</small></span><span class="speed-tag">${speed}速 · ${ap}行</span></div>`;
    }).join("");
  }

  // 兵器不与英雄绑定 —— 任何英雄可选任何兵器
  function weaponPicker(hero) {
    const loadout = game.loadouts[hero.id];
    const options = Object.entries(E.WEAPONS)
      .map(([id, weapon]) => `<option value="${id}" ${loadout.weapon === id ? "selected" : ""}>${escapeHtml(weapon.name)} · ${weaponRule(weapon)}</option>`)
      .join("");
    return `<div class="field"><label>兵器</label><select data-weapon-hero="${hero.id}">${options}</select></div>`;
  }

  function accessoryPicker(hero) {
    const loadout = game.loadouts[hero.id];
    const options = Object.entries(E.ACCESSORIES)
      .filter(([id]) => id !== "none")
      .map(([id, data]) => `<option value="${id}" ${loadout.accessory === id ? "selected" : ""}>${escapeHtml(data.name)}${data.armor ? ` · 护甲+${data.armor}` : ""}${data.qi ? ` · 内力+${data.qi}` : ""}${data.move ? ` · 移动+${data.move}` : ""}</option>`).join("");
    return `<div class="field"><label>饰品</label><select data-accessory-hero="${hero.id}">
      <option value="none" ${loadout.accessory === "none" ? "selected" : ""}>无</option>${options}
    </select></div>`;
  }

  // 武学不与英雄绑定 —— 任何武学都可装，但不合手时明确标注
  function skillPicker(hero) {
    const loadout = game.loadouts[hero.id];
    const chips = Object.entries(E.SKILLS).map(([id, skill]) => {
      const on = loadout.skills.includes(id);
      const full = loadout.skills.length >= 4 && !on;
      const fits = E.skillFitsWeapon(id, loadout.weapon);
      const reason = fits ? skill.description : E.skillFitReason(id, loadout.weapon);
      const label = fits ? skill.short || skill.name : `${skill.short || skill.name} ⚠`;
      return `<label class="skill-chip ${on ? "on" : ""} ${fits ? "" : "mismatch"}" title="${escapeHtml(reason)}">
        <input type="checkbox" data-skill-hero="${hero.id}" value="${id}" ${on ? "checked" : ""} ${full ? "disabled" : ""}>
        <i>${escapeHtml(label)}</i><span>${skill.cost}行动${skill.qi ? `·${skill.qi}内力` : ""}</span>
      </label>`;
    }).join("");
    const mismatched = loadout.skills
      .filter((id) => !E.skillFitsWeapon(id, loadout.weapon))
      .map((id) => E.SKILLS[id].name);
    const warn = mismatched.length
      ? `<div class="fit-warning">⚠ ${mismatched.map(escapeHtml).join("、")} 与当前兵器不合，战斗中无法施展</div>`
      : "";
    return `<div class="skills-row">${chips}</div>${warn}`;
  }

  function talentPicker(hero) {
    const loadout = game.loadouts[hero.id];
    const options = hero.talents.map((talent) => {
      const on = loadout.talents.includes(talent.id);
      const full = loadout.talents.length >= 2 && !on;
      return `<label class="talent-option">
        <input type="checkbox" data-talent-hero="${hero.id}" value="${talent.id}" ${on ? "checked" : ""} ${full ? "disabled" : ""}>
        <span class="talent-copy"><b>${escapeHtml(talent.name)}</b><small>${escapeHtml(talent.desc)}</small></span>
      </label>`;
    }).join("");
    return `<div class="talent-grid">${options}</div>`;
  }

  function setupScreen() {
    const total = E.ENCOUNTER_ORDER.length;
    const index = Math.max(0, E.ENCOUNTER_ORDER.indexOf(game.encounter));
    const current = E.MAPS[game.encounter];
    const nextEncounter = game.nextEncounter || game.encounter;
    const nextMap = E.MAPS[nextEncounter];
    const isFinal = index >= total - 1;
    const stageName = current?.title || "山道遭遇";
    const sideTitle = index > 0 ? `第 ${index + 1} 战` : "演武编队";
    const sideText = index > 0
      ? `整备完成后继续挑战${nextMap?.title || "下一场"}。`
      : "两名队员迎战山匪，熟悉移动与攻击。";
    const cta = index > 0 ? `整备完毕 · 前往${nextMap?.title || "下一场"}` : "开始演武";
    const roster = E.HEROES.map((hero) => {
      const speed = heroSpeed(hero);
      const weapon = currentWeapon(hero);
      const loadout = game.loadouts[hero.id];
      return `<article class="hero-card">
        <div class="hero-top"><div class="portrait">${GLYPHS[hero.id]}</div>
          <div class="hero-name"><h2>${escapeHtml(hero.name)}</h2><div>${escapeHtml(hero.epithet)}</div></div>
          <div class="hero-stats"><b>${speed} 速</b><small>${E.actionPointsForSpeed(speed)} 行动点 · 2 气血</small></div>
        </div>
        <div class="innate">兵器：${escapeHtml(weapon.name)} · 移动 ${weapon.move} 格 · ${weaponRule(weapon)}</div>
        <div class="form-row">${weaponPicker(hero)}${accessoryPicker(hero)}</div>
        <div class="talent-title">招式（最多 4 招）</div>
        ${skillPicker(hero)}
        <div class="talent-title">天赋（最多 2 项）</div>
        ${talentPicker(hero)}
        <div class="combat-talent-pick"><div class="talent-title">选择一级天赋</div><div class="combat-talent-grid">
          <label class="combat-talent-choice"><input type="radio" name="combat-talent-${hero.id}" value="" data-hero-id="${hero.id}" data-combat-talent ${loadout.combatTalent ? "" : "checked"}>
            <span><b>暂不选择</b><small>保留空位</small></span></label>
          ${E.COMBAT_TALENTS.map((talent) => `<label class="combat-talent-choice"><input type="radio" name="combat-talent-${hero.id}" value="${talent.id}" data-hero-id="${hero.id}" data-combat-talent ${loadout.combatTalent === talent.id ? "checked" : ""}>
            <span><small>${talent.tree}天赋树</small><b>${escapeHtml(talent.name)}</b><small>${escapeHtml(talent.description)}</small></span></label>`).join("")}
        </div></div>
      </article>`;
    }).join("");
    return `${header()}<main class="layout">
      <div class="section-head">
        <div><div class="eyebrow">COMBAT PROTOTYPE / 01</div><h1>${index > 0 ? "继续演武" : "出战整备"}</h1><p class="subtitle">两名队员 · 兵器、招式与天赋</p></div>
        <div class="combat-status">遭遇 ${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}</div>
      </div>
      <div class="setup-grid">
        <section class="roster">${roster}</section>
        <aside class="side-panel">
          <div class="eyebrow">TACTICAL PREVIEW</div><h2>${sideTitle}</h2><p>${sideText}</p>
          <div class="roster-summary">${loadoutSummary()}</div>
          <button class="primary full" id="start-battle">${cta} <span aria-hidden="true">→</span></button>
          <p class="footnote" style="text-align:left">本场：${stageName}${isFinal ? "" : ` · 下一战：${nextMap?.title || ""}`}</p>
          <div class="rule-note"><b>行动</b><br>每名队员按速度依次行动。移动和攻击各消耗 1 点行动；浅绿格为可移动范围，红棕格为攻击范围。</div>
          <div class="rule-note" style="margin-top:8px"><b>招式</b><br>重招造成 2 点伤害，轻招造成 1 点；护甲每点抵消 1 点伤害。群攻招式命中范围内所有敌人。</div>
          <div class="rule-note" style="margin-top:8px"><b>演武目标</b><br>连过山道遭遇、林间伏击、山道关隘，最后挑战会预告范围重击的寨主。</div>
        </aside>
      </div>
      <div class="footnote">离线本地原型 · 可直接浏览器打开</div>
    </main>`;
  }

  function activeHeroCharacter(unit) {
    return E.heroData(unit.heroId);
  }

  function drawPixelArt(canvas, unit, active) {
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, 64, 64);
    ctx.imageSmoothingEnabled = false;
    const pixel = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
    const colors = {
      skin: "#e1bd91", dark: "#262925", shadow: "#30372f", cloth: unit.color,
      trim: "#e5c376", boot: "#353c35", blade: "#cbd0c1", red: "#a6443e",
    };
    const enemy = unit.team === "enemy";
    const boss = unit.kind === "boss";
    const cloak = enemy ? colors.red : colors.cloth;
    if (boss) {
      pixel(20, 5, 24, 13, "#3d3935");
      pixel(17, 12, 30, 8, "#252826");
      pixel(21, 17, 22, 18, "#a99d83");
      pixel(25, 23, 4, 4, "#ce6650"); pixel(35, 23, 4, 4, "#ce6650");
      pixel(16, 31, 32, 20, "#7e4036");
      pixel(11, 34, 9, 21, "#6f3933"); pixel(44, 34, 9, 21, "#6f3933");
      pixel(20, 49, 10, 11, "#2e322e"); pixel(34, 49, 10, 11, "#2e322e");
      pixel(6, 28, 5, 32, "#373a36"); pixel(3, 25, 9, 8, "#bfc0b4");
      pixel(53, 27, 5, 34, "#373a36"); pixel(51, 24, 9, 8, "#bfc0b4");
      pixel(17, 38, 30, 5, "#dbb45e");
      return;
    }
    pixel(23, 7, 18, 7, enemy ? "#48332d" : "#202622");
    pixel(20, 11, 24, 13, colors.skin);
    pixel(19, 8, 26, 7, enemy ? "#563b32" : "#2c342f");
    pixel(20, 18, 24, 4, enemy ? "#563b32" : "#2c342f");
    pixel(27, 16, 3, 3, "#252825"); pixel(36, 16, 3, 3, "#252825");
    pixel(18, 23, 28, 22, cloak);
    pixel(13, 26, 8, 17, enemy ? "#873e36" : colors.shadow);
    pixel(43, 26, 8, 17, enemy ? "#873e36" : colors.shadow);
    pixel(23, 43, 8, 14, colors.boot); pixel(34, 43, 8, 14, colors.boot);
    pixel(19, 36, 26, 4, colors.trim);
    if (unit.heroId === "qin") {
      pixel(12, 26, 8, 18, "#8d573b"); pixel(44, 26, 8, 18, "#8d573b");
      pixel(51, 13, 5, 38, "#4d4537"); pixel(48, 9, 13, 9, "#abb1a2");
      pixel(49, 47, 10, 6, "#c4a35f");
    } else if (unit.heroId === "yue") {
      pixel(17, 10, 29, 4, "#8abe8f"); pixel(44, 22, 8, 22, "#78a87e");
      pixel(10, 22, 4, 30, "#c6d0c0"); pixel(8, 18, 7, 6, "#c6d0c0");
    } else if (unit.heroId === "lan") {
      pixel(13, 25, 9, 19, "#a77c39"); pixel(42, 25, 9, 19, "#a77c39");
      pixel(8, 4, 4, 55, "#453b2b"); pixel(5, 4, 10, 5, "#c5ad6b");
      pixel(52, 4, 4, 55, "#453b2b"); pixel(49, 4, 10, 5, "#c5ad6b");
    } else if (unit.heroId === "fei") {
      pixel(17, 7, 30, 7, "#405b6f"); pixel(46, 13, 7, 17, "#405b6f");
      pixel(10, 27, 4, 7, "#d6dbd3"); pixel(50, 30, 4, 7, "#d6dbd3");
    } else {
      pixel(17, 10, 30, 5, "#543e34");
      pixel(14, 26, 6, 18, "#794b38");
      pixel(49, 13, 5, 39, "#514839"); pixel(47, 10, 10, 6, "#c0c7b7");
    }
    if (active) {
      pixel(24, 2, 16, 3, "#e4bd66");
    }
  }

  function renderUnit(unit, activeId) {
    const newlyDead = !unit.alive && game.battle.deathEvents.some((event) => event.unitId === unit.id);
    const deathKey = `${game.battle.encounter}:${unit.id}`;
    const deathClass = newlyDead && !deathAnimationPlayed.has(deathKey) ? " death-fall" : " corpse-static";
    if (!unit.alive && newlyDead) deathAnimationPlayed.add(deathKey);
    const deadClass = unit.alive ? "" : ` dead${deathClass}`;
    const activeClass = unit.id === activeId ? " active-unit" : "";
    const bossClass = unit.kind === "boss" ? " boss" : "";
    // 寨主狂化后有明显的视觉标识
    const enrageClass = unit.enraged ? " enraged-unit" : "";
    const effects = [
      unit.blockNextPhysical ? { icon: "盾", name: "卸力：格挡下一次物理攻击", kind: "guard" } : null,
      unit.rooted ? { icon: "缠", name: "缠绕：本回合无法移动", kind: "root" } : null,
      unit.enraged ? { icon: "狂", name: "狂化：速度与招式提升", kind: "enrage" } : null,
    ].filter(Boolean);
    const effectLabel = effects.length ? ` · ${effects.map((effect) => effect.name).join(" · ")}` : "";
    return `<div class="unit ${unit.team}${bossClass}${deadClass}${activeClass}${enrageClass}${unit.rooted ? " rooted-unit" : ""}" style="--unit-color:${unit.color}" title="${escapeHtml(unit.name)} · ${unit.hp}/${unit.maxHp} 气血${effectLabel}">
      <canvas class="sprite" width="64" height="64" data-unit="${unit.id}" aria-hidden="true"></canvas>
      <span class="hp-mini"><i style="width:${Math.max(0, (unit.hp / unit.maxHp) * 100)}%"></i></span>
      <span class="unit-name">${escapeHtml(unit.name)}</span>
      ${effects.length ? `<span class="unit-effects">${effects.map((effect) => `<span class="unit-effect ${effect.kind}" role="img" aria-label="${effect.name}" title="${effect.name}">${effect.icon}</span>`).join("")}</span>` : ""}
    </div>`;
  }

  function boardModeTargets(battle, mode, actor) {
    if (!mode || mode.kind === "move") return [];
    // 护援类招式选择队友
    if (mode.kind === "ally") {
      const skill = mode.skillId ? E.SKILLS[mode.skillId] : null;
      const range = skill ? skill.range : 3;
      return E.livingUnits(battle, "hero")
        .filter((unit) => unit.id !== actor.id && E.distance(actor, unit) <= range)
        .map((unit) => E.positionKey(unit.x, unit.y));
    }
    if (mode.kind === "attack" && !mode.skillId) {
      return [...E.attackPreview(game, actor).targetIds]
        .map((id) => E.unitById(battle, id))
        .filter(Boolean)
        .map((unit) => E.positionKey(unit.x, unit.y));
    }
    const skill = mode.skillId ? E.SKILLS[mode.skillId] : null;
    if (!skill) return [];
    const range = E.skillRangeFor(game, actor, mode.skillId);
    // 群攻招式锁定范围内所有敌人；单体招式锁定射程内的敌人
    return E.livingUnits(battle, "enemy")
      .filter((unit) => E.distance(actor, unit) <= range)
      .map((unit) => E.positionKey(unit.x, unit.y));
  }

  function cellsInRange(actor, range) {
    const cells = new Set();
    for (let y = 0; y < E.ROWS; y += 1) {
      for (let x = 0; x < E.COLS; x += 1) {
        if (E.distance(actor, { x, y }) <= range) cells.add(E.positionKey(x, y));
      }
    }
    return cells;
  }

  function boardMarkup() {
    const battle = game.battle;
    const actor = E.activeUnit(battle);
    const warning = new Set(battle.units.filter((unit) => unit.warning).flatMap((unit) => unit.warning.cells));
    const reachable = new Set();
    const canMove = actor?.team === "hero" && actor.ap > 0;
    const showMovement = actor && canMove && (!boardMode || boardMode.kind === "move");
    if (showMovement) {
      const maxMove = boardMode?.skillId ? 4 : actor.move;
      E.getReachableCells(battle, actor, maxMove).forEach((cell) => reachable.add(E.positionKey(cell.x, cell.y)));
      if (actor.thrownWeapon) reachable.add(E.positionKey(actor.thrownWeapon.x, actor.thrownWeapon.y));
    }
    const skill = boardMode?.skillId ? E.SKILLS[boardMode.skillId] : null;
    const weaponPreview = boardMode?.kind === "attack" && !boardMode.skillId ? E.attackPreview(game, actor) : null;
    const skillRange = skill && actor ? E.skillRangeFor(game, actor, boardMode.skillId) : 0;
    // 招式模式：把整个射程范围都标出来，让玩家一眼看到「能打多远」
    const isSkillMode = boardMode?.kind === "attack" && !!skill && skillRange > 0;
    const skillArea = isSkillMode ? cellsInRange(actor, skillRange) : new Set();
    // 招式模式用专门的类，避免与普通攻击的 attack-range 混淆
    const rangeCells = weaponPreview
      ? weaponPreview.lineCells
      : (isSkillMode ? skillArea : new Set());
    const targetCells = new Set(boardModeTargets(battle, boardMode, actor));
    const impactCells = new Set([...(weaponPreview?.affectedIds || [])]
      .map((id) => E.unitById(battle, id))
      .filter(Boolean)
      .map((unit) => E.positionKey(unit.x, unit.y)));
    if (boardMode?.kind === "attack") {
      targetCells.forEach((key) => rangeCells.add(key));
      impactCells.forEach((key) => rangeCells.add(key));
    }
    let cells = "";
    for (let y = 0; y < E.ROWS; y += 1) {
      for (let x = 0; x < E.COLS; x += 1) {
        const key = E.positionKey(x, y);
        const terrain = battle.terrain.includes(key);
        const unit = battle.units.find((candidate) => candidate.x === x && candidate.y === y);
        const weapon = battle.units.find((candidate) => candidate.thrownWeapon && candidate.thrownWeapon.x === x && candidate.thrownWeapon.y === y);
        const isFriendlyFire = impactCells.has(key) && unit?.team === actor?.team && !!weaponPreview;
        // 招式模式：射程内但不是目标 → 淡色范围格；是目标 → 醒目可点击格
        const inSkillArea = skillArea.has(key);
        const isSkillTarget = inSkillArea && targetCells.has(key);
        const classes = [
          "tile",
          terrain ? "terrain" : "",
          reachable.has(key) ? "reachable" : "",
          inSkillArea ? "skill-area" : "",
          rangeCells.has(key) && !inSkillArea ? "attack-range" : "",
          impactCells.has(key) ? "attack-impact" : "",
          targetCells.has(key) ? "attackable" : "",
          isFriendlyFire ? "friendly-fire" : "",
          warning.has(key) ? "warning" : "",
        ].filter(Boolean).join(" ");
        const glyph = weapon ? `<span class="weapons-on-ground" title="落地兵器，走上去拾取">╱</span>` : "";
        const cellHint = isSkillTarget ? "可作为目标"
          : targetCells.has(key) ? "可攻击目标"
          : impactCells.has(key) ? "攻击会波及"
          : inSkillArea ? "招式射程内"
          : rangeCells.has(key) ? "攻击范围" : "";
        cells += `<button class="${classes}" data-cell-x="${x}" data-cell-y="${y}" aria-label="棋盘 ${x + 1},${y + 1}${cellHint ? `，${cellHint}` : ""}" ${terrain ? "disabled" : ""}>${unit ? renderUnit(unit, battle.activeId) : glyph}</button>`;
      }
    }
    return `<div class="battle-board" role="grid" aria-label="战斗棋盘">${cells}</div>`;
  }

  function nextOrderMarkup(battle) {
    return battle.order.slice(battle.turnIndex, battle.turnIndex + 7).map((id) => {
      const unit = E.unitById(battle, id);
      if (!unit) return "";
      const glyph = unit.heroId ? GLYPHS[unit.heroId] : unit.kind === "boss" ? "寨" : unit.kind === "ranged" ? "弩" : "匪";
      const side = unit.team === "hero" ? "我方" : "敌方";
      return `<span class="order-token ${id === battle.activeId ? "active" : ""}" title="${escapeHtml(unit.name)} · ${side}">${glyph}</span>`;
    }).join("");
  }

  function heroActivePanel(actor) {
    const loadout = actor.heroId ? game.loadouts[actor.heroId] : null;
    const weapon = loadout ? E.WEAPONS[loadout.weapon] : null;
    const hpPercent = Math.max(0, actor.hp / actor.maxHp * 100);
    const apTotal = E.actionPointsForSpeed(actor.speed);
    const effects = [
      actor.blockNextPhysical ? "卸力 · 可格挡下一次物理攻击" : "",
      actor.rooted ? "缠绕中 · 本回合无法移动" : "",
    ].filter(Boolean);
    const weaponLine = weapon
      ? `${escapeHtml(weapon.name)} · ${actor.move} 格移动 · ${weaponRule(weapon)}`
      : `${escapeHtml(actor.epithet || "")}`;
    return `<div class="active-info"><div class="portrait">${GLYPHS[actor.heroId] || "敌"}</div><div><strong>${escapeHtml(actor.name)} <span style="color:var(--gold)">· ${actor.speed} 速</span></strong><small>${weaponLine}</small>${effects.map((effect) => `<small class="combat-effect">${effect}</small>`).join("")}</div></div>
      <div class="meter-label"><span>气血</span><span>${actor.hp} / ${actor.maxHp}</span></div><div class="meter"><i style="width:${hpPercent}%"></i></div>
      <div class="ap-row">${Array.from({ length: apTotal }, (_, index) => `<i class="ap-pip ${index >= actor.ap ? "spent" : ""}"></i>`).join("")}<span class="ap-label">行动 ${actor.ap} / ${apTotal}</span></div>`;
  }

  function actionButton(id, icon, name, cost, mode, disabled = false, hint = "") {
    const selected = boardMode?.key === id;
    return `<button type="button" class="action-button ${selected ? "selected" : ""}" data-action="${id}" aria-pressed="${selected}" ${disabled ? "disabled" : ""} title="${escapeHtml(hint || name)}">
      <span class="action-icon">${icon}</span><span class="action-copy"><b>${escapeHtml(name)}</b><small>${escapeHtml(cost)}</small></span></button>`;
  }

  const SKILL_ICONS = {
    iron_break: "岳", heavy_throw: "掷", lunge: "刺", crescent: "斩", staff_sweep: "棍",
    dart_barrage: "蝗", pinning_dart: "钉", parry: "守", windstep: "踏", bodyguard: "护",
    palm_burst: "掌", cyclone_palm: "风",
  };

  function skillCostLabel(skill) {
    const parts = [`${skill.cost} 行动`];
    if (skill.qi) parts.push(`${skill.qi} 内力`);
    if (skill.damage) parts.push(`${skill.damage >= 20 ? "重" : "轻"}伤`);
    if (skill.range) parts.push(`${skill.range} 格`);
    return parts.join(" · ");
  }

  // 技能按钮的可用性说明：告诉玩家为什么不能放、当前能不能命中
  function skillAvailability(game, actor, skill) {
    const loadout = game.loadouts[actor.heroId];
    // 与兵器不合手 —— 明确告知这是硬性原因
    if (loadout && !E.skillFitsWeapon(skill.id, loadout.weapon)) {
      return { ok: false, reason: E.skillFitReason(skill.id, loadout.weapon) };
    }
    if (actor.ap < skill.cost) return { ok: false, reason: `需要 ${skill.cost} 点行动，当前只剩 ${actor.ap} 点` };
    if (actor.qi < skill.qi) return { ok: false, reason: `需要 ${skill.qi} 点内力，当前只剩 ${actor.qi} 点` };
    if (actor.thrownWeapon && skill.type === "attack") return { ok: false, reason: "兵器落地未拾回，无法出招" };
    if (skill.type === "attack" || skill.type === "area") {
      const range = E.skillRangeFor(game, actor, skill.id);
      const targets = E.livingUnits(game.battle, "enemy").filter((unit) => E.distance(actor, unit) <= range);
      if (!targets.length) {
        return {
          ok: true,
          warning: `射程 ${range} 格内暂无敌人`,
          hint: `${skill.name}：${skill.description}（当前射程 ${range} 格内没有敌人，仍可选择落点）`,
        };
      }
      return {
        ok: true,
        warning: `可命中 ${targets.length} 个目标`,
        hint: `${skill.name}：${skill.description}（射程 ${range} 格，当前可命中 ${targets.map((t) => t.name).join("、")}）`,
      };
    }
    return { ok: true, hint: `${skill.name}：${skill.description}` };
  }

  // 卡牌面板：基础卡（移动/攻击）+ 手牌（武学）
  function actionPanel(actor) {
    const hero = activeHeroCharacter(actor);
    // 敌方行动动画期间当前行动者可能不是英雄，此时没有整备信息
    const loadout = actor.heroId ? game.loadouts[actor.heroId] : null;
    if (!loadout) {
      return `${hero ? heroActivePanel(actor) : ""}
        <div class="meter-label"><span>敌方行动</span><span>${escapeHtml(actor.epithet || "")}</span></div>
        <div class="rule-note">${escapeHtml(actor.name)}正在行动……</div>`;
    }
    // 基础卡：每回合必定在手，不占手牌上限
    const basicCards = [
      { id: "move", icon: "↗", name: "移动", sub: actor.rooted ? "本回合受缠绕" : `${actor.move} 格`, kind: "move",
        disabled: actor.ap < 1 || actor.rooted,
        hint: actor.rooted ? "缠绕期间无法移动" : "选择高亮的可达格" },
      { id: "basic-attack", icon: "⚔", name: "普通攻击", sub: "1 牌", kind: "attack",
        disabled: actor.ap < 1 || !!actor.thrownWeapon,
        hint: "点击后选择攻击距离内的敌人" },
    ];
    const basicMarkup = basicCards.map((card) => {
      const selected = boardMode?.key === card.id;
      return `<button type="button" class="card basic-card ${selected ? "selected" : ""}" data-action="${card.id}"
        aria-pressed="${selected}" ${card.disabled ? "disabled" : ""} title="${escapeHtml(card.hint)}">
        <span class="card-glyph">${card.icon}</span>
        <span class="card-body"><b>${escapeHtml(card.name)}</b><small>${escapeHtml(card.sub)}</small></span>
      </button>`;
    }).join("");

    // 手牌：武学牌，来自抽牌堆
    const hand = actor.hand || [];
    const handLimit = E.CARD_RULES.handLimit;
    const over = hand.length > handLimit;
    const handMarkup = hand.length ? hand.map((card) => {
      const skill = E.SKILLS[card.skillId];
      if (!skill) return "";
      const status = skillAvailability(game, actor, skill);
      const selected = boardMode?.key === card.uid;
      const playable = status.ok && actor.ap >= skill.cost && actor.qi >= skill.qi;
      const title = status.reason ? `${status.reason}。${skill.description}` : (status.hint || skill.description);
      return `<button type="button" class="card skill-card ${selected ? "selected" : ""} ${playable ? "" : "unplayable"}"
        data-action="card:${card.uid}" aria-pressed="${selected}" title="${escapeHtml(title)}">
        <span class="card-glyph">${SKILL_ICONS[card.skillId] || "式"}</span>
        <span class="card-body"><b>${escapeHtml(skill.name)}</b><small>${escapeHtml(skillCostLabel(skill))}</small></span>
        ${status.warning ? `<span class="card-tag">${escapeHtml(status.warning)}</span>` : ""}
      </button>`;
    }).join("") : `<div class="hand-empty">手牌已空，等待抽牌</div>`;

    return `${hero ? heroActivePanel(actor) : ""}
      <div class="meter-label"><span>基础牌</span><span>每回合必定在手</span></div>
      <div class="card-row">${basicMarkup}</div>
      <div class="meter-label"><span>手牌</span><span class="${over ? "over-limit" : ""}">${hand.length} / ${handLimit}${over ? ` · 需舍弃 ${hand.length - handLimit}` : ""}</span></div>
      <div class="hand-row ${over ? "over" : ""}">${handMarkup}</div>
      ${actor.deck?.length !== undefined ? `<div class="deck-line">牌库 ${actor.deck.length} · 弃牌 ${actor.discard.length}</div>` : ""}`;
  }

  // 回合结束时的舍弃面板：手牌超限，由玩家选择丢掉哪些牌
  function discardPanelMarkup() {
    const pending = game.pendingDiscard;
    if (!pending) return "";
    const actor = E.unitById(game.battle, pending.unitId);
    if (!actor) return "";
    const need = E.discardCount(actor);
    const selected = new Set(discardSelection);
    const cards = (actor.hand || []).map((card) => {
      const skill = E.SKILLS[card.skillId];
      if (!skill) return "";
      const on = selected.has(card.uid);
      return `<button type="button" class="discard-card ${on ? "selected" : ""}" data-discard="${card.uid}">
        <span class="card-glyph">${SKILL_ICONS[card.skillId] || "式"}</span>
        <span class="card-body"><b>${escapeHtml(skill.name)}</b><small>${escapeHtml(skillCostLabel(skill))}</small></span>
      </button>`;
    }).join("");
    const ready = selected.size >= need;
    return `<section class="combat-panel discard-panel">
      <h3>舍弃手牌 · 还需 ${Math.max(0, need - selected.size)} 张</h3>
      <div class="discard-list">${cards}</div>
      <button class="primary full" id="confirm-discard" ${ready ? "" : "disabled"} style="margin-top:8px">确认舍弃</button>
      <p class="discard-hint">手牌上限 ${E.CARD_RULES.handLimit} 张。当前 ${actor.hand.length} 张，需舍弃 ${need} 张。</p>
    </section>`;
  }

  function teamPanel(battle) {
    return E.HEROES.map((hero) => {
      const unit = E.unitById(battle, hero.id);
      return `<div class="team-row ${unit.id === battle.activeId ? "active" : ""} ${unit.alive ? "" : "down"}">
        <div class="team-avatar">${GLYPHS[hero.id]}</div><div><strong>${escapeHtml(hero.name)}</strong><small>${unit.alive ? `${unit.ap} 行动 · ${unit.speed} 速` : "倒地"}</small></div>
        <div class="team-hp">${unit.hp}/${unit.maxHp}<i><b style="width:${Math.max(0, unit.hp / unit.maxHp * 100)}%"></b></i></div>
      </div>`;
    }).join("");
  }

  function logPanel(battle) {
    return battle.log.slice(0, 8).map((entry) => `<li>${escapeHtml(entry)}</li>`).join("");
  }

  function modeHint(actor) {
    if (!boardMode) return `浅绿格可直接移动；选择攻击后点击范围内敌人。剩余 <b>${actor.ap}</b> 点行动。`;
    if (boardMode.kind === "move") return `选择浅绿色可达格；${boardMode.skillId ? "轻功移动四格。" : `本次最多 ${actor.move} 格。`}`;
    // 敌方行动期间没有整备信息
    const loadout = actor.heroId ? game.loadouts[actor.heroId] : null;
    if (!loadout) return `${escapeHtml(actor.name)}正在行动……`;
    const weapon = E.WEAPONS[loadout.weapon];
    // 招式模式给出专属提示
    if (boardMode.skillId) {
      const skill = E.SKILLS[boardMode.skillId];
      if (!skill) return "点击范围内的敌人。";
      const range = E.skillRangeFor(game, actor, boardMode.skillId);
      const damage = skill.damage ? (skill.damage >= 20 ? "重招 2 点伤害" : "轻招 1 点伤害") : "";
      const extra = skill.type === "area" ? "命中范围内所有敌人。" : "";
      // 明确告诉玩家当前射程内有没有敌人
      const inRange = E.livingUnits(game.battle, "enemy").filter((unit) => E.distance(actor, unit) <= range);
      const targetHint = inRange.length
        ? `射程 ${range} 格内可命中 <b>${inRange.map((u) => escapeHtml(u.name)).join("、")}</b>。`
        : `射程 ${range} 格内暂无敌人（蓝灰色格为作用范围）。`;
      return `${escapeHtml(skill.name)} · ${escapeHtml(skill.description)} ${damage}。${targetHint}${extra}`;
    }
    if (boardMode.kind === "attack" && !boardMode.skillId) {
      const talent = loadout.combatTalent;
      return weapon.attackPattern === "line" && talent === "ranged_pierce"
        ? "弩沿上下左右贯穿整条射线；穿过障碍与单位，命中沿途所有人（包括队友）。目标需距你至少两格。"
        : weapon.attackPattern === "line"
        ? "弩沿上下左右射击，至少两格；地形、尸体和第一个单位会挡住弩箭，队友也会受伤。"
        : weapon.attackPattern === "adjacent"
          ? "匕首只能攻击上下左右相邻一格。"
          : "点击攻击范围内的敌人。";
    }
    const talent = loadout.combatTalent;
    const weaponType = weapon.type;
    if (talent === "melee_burst" && weaponType !== "crossbow" && weaponType !== "darts") return "点击攻击范围内的敌人；近战攻击有 50% 概率造成 2 点伤害。";
    if (talent === "melee_guard" && weaponType !== "crossbow" && weaponType !== "darts") return "点击攻击范围内的敌人；近战攻击后获得一次格挡，抵消下一次物理攻击。";
    if (talent === "ranged_root" && (weaponType === "crossbow" || weaponType === "darts")) return "点击攻击范围内的敌人；远程命中会使敌人下回合无法移动。";
    return "点击红棕范围内的敌人立即攻击，造成 1 点伤害。";
  }

  function battleScreen() {
    const battle = game.battle;
    const actor = E.activeUnit(battle);
    if (!actor) return `${header()}<main class="layout"><h1>战斗状态异常</h1><button id="return-setup" class="secondary">返回整备</button></main>`;
    const boss = battle.encounter === "boss";
    const bossUnit = battle.units.find((unit) => unit.kind === "boss");
    const total = E.ENCOUNTER_ORDER.length;
    const index = Math.max(0, E.ENCOUNTER_ORDER.indexOf(battle.encounter));
    const modeLabel = boardMode ? (boardMode.skillId ? E.SKILLS[boardMode.skillId].name : boardMode.kind === "move" ? "移动" : boardMode.kind === "attack" ? "攻击" : "护援") : "待命";
    const stageLabel = boss ? "BOSS ENCOUNTER" : "SKIRMISH";
    return `${header()}<main class="layout">
      <div class="section-head">
        <div class="combat-head"><div><div class="eyebrow">ROUND ${String(battle.round).padStart(2, "0")} / ${stageLabel}</div>
          <h1>${escapeHtml(battle.title)}</h1><p class="subtitle">${boss ? "观察预警，离开红色区域或打断蓄势。" : "逐个清除威胁，留意远程敌人与掩体。"}</p></div></div>
        <div class="combat-status">遭遇 <b>${String(index + 1).padStart(2, "0")}</b> / ${String(total).padStart(2, "0")}</div>
      </div>
      <div class="combat-layout">
        <section class="battle-column">
          <div class="battle-header"><div class="battle-title"><strong>${escapeHtml(battle.title)} · 战场</strong><span>10 × 8 格</span></div><div class="turn-order"><span class="turn-order-label">行动序列</span>${nextOrderMarkup(battle)}</div></div>
          <div class="battle-wrap">${boardMarkup()}</div>
          <div class="toolbar"><span class="toolbar-hint">操作：${modeLabel} · ${modeHint(actor)}</span><div><button id="cancel-mode" class="secondary" ${boardMode ? "" : "disabled"}>取消</button> <button id="end-turn" class="secondary">结束回合</button></div></div>
        </section>
        <aside class="battle-sidebar">
          ${discardPanelMarkup()}
          <section class="combat-panel"><h3>当前行动 · ${escapeHtml(actor.name)}</h3>${actionPanel(actor)}</section>
          ${boss ? `<section class="combat-panel"><h3>寨主气血</h3><div class="meter-label"><span>铁面寨主</span><span>${bossUnit.hp} / ${bossUnit.maxHp}</span></div><div class="meter"><i style="width:${Math.max(0, bossUnit.hp / bossUnit.maxHp * 100)}%;background:#dd725b"></i></div><div class="rule-note" style="margin-top:8px">${bossUnit.enraged ? "🔥 寨主已狂化：速度提升，重震范围扩大。" : bossUnit.warning ? "⚠ 红色区域预警中：寨主下次行动将重击。封步钉可打断蓄势。" : bossUnit.recovery > 0 ? "寨主正在收势，是进攻窗口。" : "寨主尚未蓄力。"}</div></section>` : ""}
          <section class="combat-panel"><h3>小队状态</h3><div class="combat-side-team">${teamPanel(battle)}</div></section>
          <section class="combat-panel"><h3>战斗记录</h3><ul class="log-list">${logPanel(battle)}</ul></section>
        </aside>
      </div>
    </main>${confirmEndTurn ? `<div class="modal-backdrop"><section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="end-turn-title"><h2 id="end-turn-title">结束 ${escapeHtml(actor.name)} 的回合？</h2><p>确认后，敌人将依次行动。</p><div><button id="cancel-end-turn" class="secondary">继续行动</button> <button id="confirm-end-turn" class="primary">确认结束</button></div></section></div>` : ""}`;
  }

  function resultScreen() {
    const isVictory = game.phase !== "defeat";
    const total = E.ENCOUNTER_ORDER.length;
    const index = Math.max(0, E.ENCOUNTER_ORDER.indexOf(game.encounter));
    const nextMap = E.MAPS[game.nextEncounter];
    const stageName = E.MAPS[game.encounter]?.title || "";
    const title = game.phase === "intermission" ? `${stageName}已肃清` : game.phase === "complete" ? "演武完成" : "队伍暂退";
    const sub = game.phase === "intermission"
      ? `两名队员守住阵线。继续挑战${nextMap?.title || "下一场"}。`
      : game.phase === "complete" ? "四场战斗全部结束。" : "本场挑战失败，可以立刻重试。";
    const stats = game.lastStats || {};
    const next = game.phase === "intermission";
    const retry = game.phase === "defeat";
    const clearedCount = game.cleared?.length || 0;
    return `${header()}<main class="layout"><section class="result-panel">
      <div class="result-icon">${isVictory ? "✓" : "↺"}</div><div class="eyebrow">${isVictory ? "ENCOUNTER CLEAR" : "TRY AGAIN"}</div>
      <h1>${title}</h1><p>${sub}</p>
      <div class="result-stats"><div><b>${stats.rounds || game.battle.round}</b><small>战斗回合</small></div><div><b>${stats.damage || 0}</b><small>造成伤害</small></div><div><b>${stats.actions || 0}</b><small>行动次数</small></div><div><b>${clearedCount} / ${total}</b><small>已通关关卡</small></div></div>
      <div class="result-actions">
        ${next ? `<button class="primary" id="continue-boss">战间整备 · 前往${escapeHtml(nextMap?.title || "下一场")}</button>` : ""}
        ${retry ? `<button class="primary" id="retry-battle">重试本场</button>` : ""}
        ${game.phase === "complete" ? `<button class="primary" id="retry-boss">再试一次寨主</button>` : ""}
        <button class="secondary" id="back-setup">返回整备</button>
      </div>
    </section></main>`;
  }

  function render() {
    if (game.phase === "combat") app.innerHTML = battleScreen();
    else if (["intermission", "complete", "defeat"].includes(game.phase)) app.innerHTML = resultScreen();
    else app.innerHTML = setupScreen();
    bindEvents();
    document.querySelectorAll(".sprite").forEach((canvas) => {
      const unit = E.unitById(game.battle, canvas.dataset.unit);
      if (unit) drawPixelArt(canvas, unit, unit.id === game.battle.activeId);
    });
    document.querySelectorAll(".unit.death-fall").forEach((unit) => {
      unit.addEventListener("animationend", () => {
        unit.classList.remove("death-fall");
        unit.classList.add("corpse-static");
      }, { once: true });
    });
  }

  function bindSetupEvents() {
    document.querySelectorAll("[data-combat-talent]").forEach((input) => input.addEventListener("change", () => {
      E.sanitizeLoadout(game, input.dataset.heroId, { combatTalent: input.value || null });
      render();
    }));
    document.querySelectorAll("[data-weapon-hero]").forEach((select) => select.addEventListener("change", () => {
      E.sanitizeLoadout(game, select.dataset.weaponHero, { weapon: select.value });
      render();
    }));
    document.querySelectorAll("[data-accessory-hero]").forEach((select) => select.addEventListener("change", () => {
      E.sanitizeLoadout(game, select.dataset.accessoryHero, { accessory: select.value });
      render();
    }));
    document.querySelectorAll("[data-skill-hero]").forEach((input) => input.addEventListener("change", () => {
      const heroId = input.dataset.skillHero;
      const loadout = game.loadouts[heroId];
      const next = input.checked
        ? [...loadout.skills, input.value].slice(0, 4)
        : loadout.skills.filter((id) => id !== input.value);
      E.sanitizeLoadout(game, heroId, { skills: next });
      render();
    }));
    document.querySelectorAll("[data-talent-hero]").forEach((input) => input.addEventListener("change", () => {
      const heroId = input.dataset.talentHero;
      const loadout = game.loadouts[heroId];
      const next = input.checked
        ? [...loadout.talents, input.value].slice(0, 2)
        : loadout.talents.filter((id) => id !== input.value);
      E.sanitizeLoadout(game, heroId, { talents: next });
      render();
    }));
    document.getElementById("start-battle")?.addEventListener("click", () => {
      boardMode = null;
      // nextEncounter 在整备阶段就是即将开打的关卡
      E.startEncounter(game, game.nextEncounter || game.encounter);
      sfx("select");
      render();
    });
  }

  function chooseMode(actionId) {
    const actor = E.activeUnit(game.battle);
    // 卡牌：data-action 形如 card:<uid>
    if (actionId.startsWith("card:")) {
      const uid = actionId.slice(5);
      const card = (actor.hand || []).find((c) => c.uid === uid);
      if (!card) return;
      const skill = E.SKILLS[card.skillId];
      if (!skill) return;
      if (skill.type === "guard") {
        boardMode = null;
        report(E.guard(game, card.skillId, uid));
        return;
      }
      const kind = skill.type === "move" ? "move" : skill.type === "ally" ? "ally" : "attack";
      boardMode = boardMode?.key === uid ? null : { key: uid, kind, skillId: card.skillId, cardUid: uid };
      render();
      return;
    }
    if (actionId === "basic-attack") boardMode = boardMode?.key === actionId ? null : { key: actionId, kind: "attack" };
    else if (actionId === "move") boardMode = boardMode?.key === actionId ? null : { key: actionId, kind: "move" };
    else if (actionId === "guard") {
      boardMode = null;
      report(E.guard(game));
      return;
    } else {
      const skill = E.SKILLS[actionId];
      if (!skill) return;
      if (skill.type === "guard") {
        boardMode = null;
        report(E.guard(game, actionId));
        return;
      }
      const kind = skill.type === "move" ? "move" : skill.type === "ally" ? "ally" : "attack";
      boardMode = boardMode?.key === actionId ? null : { key: actionId, kind, skillId: actionId };
    }
    render();
  }

  async function playActionAnimation(animation) {
    if (!animation) return;
    if (animation.type === "move") {
      sfx("move");
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const unit = document.querySelector(`.sprite[data-unit="${animation.unitId}"]`)?.closest(".unit");
      if (!unit) return;
      const next = unit.getBoundingClientRect();
      const dx = animation.from.left - next.left;
      const dy = animation.from.top - next.top;
      unit.style.transition = "none";
      unit.style.transform = `translate(${dx}px, ${dy}px)`;
      unit.offsetWidth;
      requestAnimationFrame(() => {
        unit.style.transition = "transform 240ms steps(5, end)";
        unit.style.transform = "";
      });
      await wait(280);
      window.setTimeout(() => {
        unit.style.transition = "";
        unit.style.transform = "";
      }, 280);
      return;
    }
    if (animation.type === "attack") {
      const attacker = document.querySelector(`.sprite[data-unit="${animation.attackerId}"]`)?.closest(".unit");
      const target = document.querySelector(`.sprite[data-unit="${animation.targetId}"]`)?.closest(".unit");
      if (!attacker || !target) return;
      const from = attacker.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      attacker.style.setProperty("--lunge-x", `${Math.sign(to.left - from.left) * 7}px`);
      attacker.style.setProperty("--lunge-y", `${Math.sign(to.top - from.top) * 5}px`);
      attacker.classList.add("attack-action");
      target.classList.add("hit-action");
      // 音效与打击感：按招式重量选择不同的表现
      const weight = animation.weight || "normal";
      if (weight === "critical") {
        sfx("critical");
        FX?.impact(animation.targetId, "critical");
        FX?.shake(1.2);
        FX?.flash(animation.targetId);
        FX?.damageNumber(animation.targetId, animation.damage ?? 1, "heavy");
      } else if (weight === "heavy") {
        sfx("heavy");
        FX?.impact(animation.targetId, "heavy");
        FX?.shake(1);
        FX?.flash(animation.targetId);
        FX?.damageNumber(animation.targetId, animation.damage ?? 2, "heavy");
      } else if (weight === "skill") {
        sfx("skill");
        FX?.impact(animation.targetId, "normal");
        FX?.shake(0.7);
        FX?.flash(animation.targetId);
        FX?.damageNumber(animation.targetId, animation.damage ?? 1, "normal");
      } else if (weight === "blocked") {
        sfx("guard");
        FX?.impact(animation.targetId, "blocked");
        FX?.damageNumber(animation.targetId, 0, "blocked");
      } else {
        sfx("slash");
        FX?.impact(animation.targetId, "normal");
        FX?.shake(0.5);
        FX?.flash(animation.targetId);
        FX?.damageNumber(animation.targetId, animation.damage ?? 1, "normal");
      }
      await wait(360);
      window.setTimeout(() => {
        attacker.classList.remove("attack-action");
        target.classList.remove("hit-action");
        attacker.style.removeProperty("--lunge-x");
        attacker.style.removeProperty("--lunge-y");
      }, 360);
    }
  }

  function report(result, animation = null, undoSnapshot = null, actorId = null) {
    if (!result?.ok) {
      toast(result?.message || "无法执行该动作。");
      return;
    }
    boardMode = null;
    if (undoSnapshot && game.phase === "combat" && game.battle.activeId === actorId) {
      undoStack.push({ snapshot: undoSnapshot, actorId });
    } else if (game.battle.activeId !== actorId || game.phase !== "combat") {
      undoStack = [];
    }
    // 取出一轮的表现事件，用于音效与特效
    const fxEvents = E.fxEventsSince(game.battle, lastFxSeq);
    fxEvents.forEach((event) => { lastFxSeq = Math.max(lastFxSeq, event.seq || 0); });
    const events = game.presentationEvents?.splice(0) || [];
    if (events.length) {
      playEnemyPresentation(events, animation, fxEvents);
      return;
    }
    render();
    applyFxEvents(fxEvents);
    playActionAnimation(animation);
  }

  // 播放战斗事件对应的音效与特效
  function applyFxEvents(fxEvents) {
    if (!fxEvents?.length) return;
    fxEvents.forEach((event) => {
      if (event.type === "blocked") {
        sfx("guard");
        FX?.impact(event.targetId, "blocked");
        FX?.damageNumber(event.targetId, 0, "blocked");
        return;
      }
      const kind = event.type === "heavy" ? "heavy" : "normal";
      sfx(kind === "heavy" ? "heavy" : "slash");
      FX?.impact(event.targetId, kind);
      FX?.flash(event.targetId);
      FX?.shake(kind === "heavy" ? 1 : 0.5);
      FX?.damageNumber(event.targetId, event.damage ?? 1, kind === "heavy" ? "heavy" : "normal");
    });
  }

  function wait(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  async function playEnemyPresentation(events, playerAnimation, playerFxEvents = []) {
    enemyPresentationPlaying = true;
    const finalBattle = game.battle;
    const finalPhase = game.phase;
    const finalOutcome = game.outcome;
    const finalStats = game.lastStats;
    game.battle = events[0].state;
    game.phase = "combat";
    game.outcome = null;
    render();
    document.querySelector(`.unit [data-unit="${events[0].unitId}"]`)?.closest(".unit")?.classList.add("enemy-thinking");
    if (playerAnimation) await playActionAnimation(playerAnimation);
    applyFxEvents(playerFxEvents);
    await wait(600);
    for (const event of events.slice(1)) {
      const previousUnit = event.type === "move"
        ? document.querySelector(`.sprite[data-unit="${event.unitId}"]`)?.closest(".unit")
        : null;
      const previousPosition = previousUnit?.getBoundingClientRect();
      // 该步骤产生的新表现事件（按序号去重，避免重播历史动画）
      const stepFx = E.fxEventsSince(event.state, lastFxSeq);
      stepFx.forEach((fx) => { lastFxSeq = Math.max(lastFxSeq, fx.seq || 0); });
      game.battle = event.state;
      game.phase = "combat";
      game.outcome = null;
      render();
      document.querySelector(`.unit [data-unit="${event.unitId}"]`)?.closest(".unit")?.classList.add("enemy-thinking");
      if (event.type === "move" && previousPosition) {
        await playActionAnimation({ type: "move", unitId: event.unitId, from: previousPosition });
      } else if (event.type === "attack") {
        const latest = event.state.log[0];
        const targetMatch = latest?.match(/攻击(.+?)，造成/);
        const target = event.state.units.find((unit) => unit.name === targetMatch?.[1]);
        if (target) await playActionAnimation({ type: "attack", attackerId: event.unitId, targetId: target.id });
      } else if (event.type === "warning") {
        sfx("warning");
      }
      applyFxEvents(stepFx);
      await wait(event.type === "move" ? 420 : 700);
    }
    game.battle = finalBattle;
    game.phase = finalPhase;
    game.outcome = finalOutcome;
    game.lastStats = finalStats;
    enemyPresentationPlaying = false;
    render();
  }

  function handleCellClick(button) {
    const x = Number(button.dataset.cellX);
    const y = Number(button.dataset.cellY);
    const battle = game.battle;
    const actor = E.activeUnit(battle);
    const target = battle.units.find((unit) => unit.alive && unit.x === x && unit.y === y);
    if (!boardMode) {
      const canMoveHere = actor?.team === "hero" && actor.ap > 0
        && E.getReachableCells(battle, actor, actor.move).some((cell) => cell.x === x && cell.y === y);
      if (canMoveHere) {
        const snapshot = JSON.stringify(battle);
        const unit = document.querySelector(`.sprite[data-unit="${actor.id}"]`)?.closest(".unit");
        const from = unit?.getBoundingClientRect();
        report(E.moveUnit(game, x, y), from ? { type: "move", unitId: actor.id, from } : null, snapshot, actor.id);
        return;
      }
      if (target) toast(`${target.name} · ${target.hp}/${target.maxHp} 气血${target.armor ? ` · 护甲 ${target.armor}` : ""}`);
      else toast("选择右侧动作后，再点击棋盘。");
      return;
    }
    if (boardMode.kind === "move") {
      const snapshot = JSON.stringify(battle);
      const unit = document.querySelector(`.sprite[data-unit="${actor.id}"]`)?.closest(".unit");
      const from = unit?.getBoundingClientRect();
      report(E.moveUnit(game, x, y, boardMode.skillId || null, boardMode.cardUid || null), from ? { type: "move", unitId: actor.id, from } : null, snapshot, actor.id);
      return;
    }
    if (!target) {
      toast(boardMode.kind === "ally" ? "请选择队友。" : "请选择有效目标。");
      return;
    }
    if (boardMode.kind === "ally") {
      report(E.protectAlly(game, target.id, boardMode.skillId, boardMode.cardUid || null));
      return;
    }
    if (E.canAttackTarget(game, actor, target, boardMode.skillId || null)) {
      const snapshot = JSON.stringify(battle);
      report(E.performAttack(game, target.id, boardMode.skillId || null, boardMode.cardUid || null), { type: "attack", attackerId: actor.id, targetId: target.id }, snapshot, actor.id);
    } else if (boardMode.skillId) {
      // 招式射程不足时给出具体数字，而不是含糊的「攻击线」
      const skill = E.SKILLS[boardMode.skillId];
      const range = E.skillRangeFor(game, actor, boardMode.skillId);
      const dist = E.distance(actor, target);
      toast(`「${skill.name}」射程 ${range} 格，${target.name} 距离 ${dist} 格，超出范围。`);
    } else {
      toast("目标不在兵器的有效攻击线上，或射线被阻挡。");
    }
  }

  function bindBattleEvents() {
    document.querySelectorAll("[data-cell-x]").forEach((button) => button.addEventListener("click", () => { if (!enemyPresentationPlaying) handleCellClick(button); }));
    document.getElementById("cancel-mode")?.addEventListener("click", () => { if (!enemyPresentationPlaying) { boardMode = null; render(); } });
    document.getElementById("end-turn")?.addEventListener("click", () => { if (!enemyPresentationPlaying) { confirmEndTurn = true; render(); } });
    document.getElementById("cancel-end-turn")?.addEventListener("click", () => { if (!enemyPresentationPlaying) { confirmEndTurn = false; render(); } });
    document.getElementById("confirm-end-turn")?.addEventListener("click", () => {
      if (enemyPresentationPlaying) return;
      confirmEndTurn = false;
      undoStack = [];
      const result = E.endTurn(game);
      // 手牌超限：进入舍弃阶段
      if (result?.needDiscard) {
        discardSelection = [];
        render();
        return;
      }
      report(result);
    });
    // 舍弃手牌：点击选中/取消
    document.querySelectorAll("[data-discard]").forEach((button) => button.addEventListener("click", () => {
      if (enemyPresentationPlaying) return;
      const uid = button.dataset.discard;
      if (discardSelection.includes(uid)) {
        discardSelection = discardSelection.filter((id) => id !== uid);
      } else {
        const actor = E.unitById(game.battle, game.pendingDiscard?.unitId);
        const need = actor ? E.discardCount(actor) : 0;
        if (discardSelection.length >= need) {
          toast(`只需舍弃 ${need} 张，已选够 ${discardSelection.length} 张`);
          return;
        }
        discardSelection.push(uid);
      }
      render();
    }));
    // 确认舍弃
    document.getElementById("confirm-discard")?.addEventListener("click", () => {
      if (enemyPresentationPlaying) return;
      const actor = E.unitById(game.battle, game.pendingDiscard?.unitId);
      if (!actor) return;
      discardSelection.forEach((uid) => E.discardCard(game, actor, uid));
      discardSelection = [];
      report(E.finishDiscard(game));
    });
    document.querySelector(".battle-wrap")?.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      if (enemyPresentationPlaying) return;
      if (!undoStack.length || undoStack.at(-1).actorId !== game.battle.activeId) {
        toast("当前回合没有可撤销的行动。");
        return;
      }
      game.battle = JSON.parse(undoStack.pop().snapshot);
      boardMode = null;
      confirmEndTurn = false;
      render();
    });
  }

  function bindResultEvents() {
    document.getElementById("continue-boss")?.addEventListener("click", () => {
      game.encounter = game.nextEncounter || game.encounter;
      game.phase = "setup";
      render();
    });
    document.getElementById("back-setup")?.addEventListener("click", () => {
      if (game.phase === "intermission" || game.phase === "complete") {
        game.encounter = game.nextEncounter || game.encounter;
      }
      boardMode = null;
      game.phase = "setup";
      render();
    });
    document.getElementById("retry-battle")?.addEventListener("click", () => { boardMode = null; E.startEncounter(game, game.encounter); render(); });
    document.getElementById("retry-boss")?.addEventListener("click", () => { boardMode = null; E.startEncounter(game, "boss"); render(); });
  }

  function bindEvents() {
    if (game.phase === "combat") bindBattleEvents();
    else if (["intermission", "complete", "defeat"].includes(game.phase)) bindResultEvents();
    else bindSetupEvents();
    // 音效开关
    document.getElementById("toggle-sound")?.addEventListener("click", (event) => {
      const button = event.currentTarget;
      const enabled = button.getAttribute("aria-pressed") !== "true";
      button.setAttribute("aria-pressed", enabled ? "true" : "false");
      button.textContent = enabled ? "音" : "静";
      button.classList.toggle("muted", !enabled);
      Audio?.setEnabled(enabled);
      if (enabled) sfx("select");
    });
  }

  app.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("[data-action]") : null;
    if (!button || enemyPresentationPlaying) return;
    event.preventDefault();
    // 不可用的招式也要给出原因，而不是静默无反应
    if (button.disabled) {
      const actor = E.activeUnit(game.battle);
      const actionId = button.dataset.action;
      // 卡牌按钮：从 uid 找到对应武学
      const skill = actionId.startsWith("card:")
        ? (() => {
          const uid = actionId.slice(5);
          const card = (actor?.hand || []).find((c) => c.uid === uid);
          return card ? E.SKILLS[card.skillId] : null;
        })()
        : E.SKILLS[actionId];
      if (actor && skill) {
        const status = skillAvailability(game, actor, skill);
        toast(status.reason || `「${skill.name}」当前不可用`);
      }
      return;
    }
    chooseMode(button.dataset.action);
  });

  render();
})();
