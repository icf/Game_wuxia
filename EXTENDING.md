# 扩展指南

本文说明如何往《江湖试剑》里添加**天赋（被动技能）**、**武学（主动技能）**、**武器（攻击方式）**。

引擎的设计原则：**内容写进数据表，规则写进钩子表**。绝大多数扩展不需要改动引擎的核心流程。

---

## 零、设计基调：不绑定

**英雄、武器、武学三者不预先绑定。**

- 任何英雄都可以装备**任何兵器**
- 任何武学都可以装在**任何人**身上
- 但武学与兵器之间有**适配性**（例如剑系武学配重刀就不合手）
- 不适配时**允许装备**，但会在界面上明确标注 ⚠，且该武学在战斗中无法施展，并给出具体原因

这样玩家可以自由尝试「用匕首放断岳」这类组合，引擎负责把后果说清楚，而不是悄悄替他做决定。

### 相关函数

| 函数 | 作用 |
|---|---|
| `E.skillFitsWeapon(skillId, weaponId)` | 该武学与该兵器是否合手 |
| `E.skillFitReason(skillId, weaponId)` | 不合手时的说明文案，合手时返回空串 |
| `E.skillBlockedReason(game, unit, skillId)` | 该招式当前无法施展的具体原因 |
| `E.allSkills()` | 全部武学 id |
| `E.getSkillOptions(game, heroId)` | 全部武学 + 每项的 `fits` / `fitReason` |

---

## 一、整体结构

```
engine.js
├── 数据表（加内容主要改这里）
│   ├── WEAPONS        武器：攻击方式、射程、移速、适配的武学类型
│   ├── SKILLS         武学：主动技能
│   ├── HEROES         英雄：属性、可选武器、可学天赋
│   ├── ENEMIES        敌人：属性与 AI 性格
│   ├── ACCESSORIES    饰品
│   └── MAPS           地图
├── 钩子表（加天赋的规则改这里）
│   ├── DAMAGE_BONUSES   额外伤害
│   └── EXTENSION_HOOKS  射程修改 / 命中后 / 移动后 / 援护后
└── 核心流程（一般不动）
    ├── applyDamage      伤害结算总入口
    ├── applySkillEffect 招式效果分发
    ├── canAttackTarget  目标合法性
    └── skillRangeFor    射程查询
```

---

## 二、添加武器

### 步骤

在 `WEAPONS` 里加一条：

```js
const WEAPONS = {
  // ...已有武器
  hookblade: {
    name: "雁翎钩", type: "hookblade",   // type 决定能配哪些武学
    speed: 1, power: 14, range: 2, move: 3,
    attackPattern: "line",               // adjacent | line | range
  },
};
```

### 字段说明

| 字段 | 含义 | 取值 |
|---|---|---|
| `name` | 显示名 | 字符串 |
| `type` | 兵器类型，**武学靠它适配** | 字符串 |
| `speed` | 速度修正 | 负数=减速（重兵），正数=加速 |
| `power` | 攻击力 | 数值 |
| `range` | 攻击距离 | 数值，`Infinity` 表示无限 |
| `move` | 移动格数 | 数值 |
| `attackPattern` | 攻击判定方式 | `adjacent`（相邻一格）/ `line`（直线两格起射）/ `range`（按 range 判定） |

### 之后要做的事

1. **给新的 type 加中文名**（用于适配提示文案），在 `WEAPON_TYPE_NAMES` 里补一条
2. **如果 type 是新类型**：在 `SKILLS` 里给想适配的武学加 `weapons: [..., "hookblade"]`
3. **如果 attackPattern 是新模式**：在 `attackLine` 与 `attackPreview` 里加分支

> 复用现有 `type`（`dagger / crossbow / heavy / staff / blade / darts`）能立刻配到已有武学。

---

## 三、添加武学（主动技能）

### 步骤

在 `SKILLS` 里加一条：

```js
const SKILLS = {
  // ...已有武学
  moon_cut: {
    name: "月轮斩", short: "月轮", cost: 1, qi: 1,
    type: "attack",           // attack | area | guard | move | ally
    damage: 19, range: 2,
    weapons: ["blade"],       // 适配的兵器 type，"any" 表示通用
    description: "月下横斩，可追击两格内的目标。",
    effect: "push",           // 效果标识，决定 applySkillEffect 走哪个分支
  },
};
```

### 字段说明

| 字段 | 含义 |
|---|---|
| `name` / `short` | 显示名 / 按钮上的短名 |
| `cost` | 消耗的行动点 |
| `qi` | 消耗的内力，0 表示不消耗 |
| `type` | `attack` 单体 / `area` 范围 / `guard` 防御 / `move` 移动 / `ally` 援护 |
| `damage` | 伤害设计值。**≥20 视为重招**（造成 2 点且吃护甲），<20 为轻招（固定 1 点） |
| `range` | 射程（`attack`/`area`/`ally` 必填） |
| `weapons` | 适配的兵器 `type` 数组，`["any"]` 表示通用 |
| `effect` | 效果标识，见下表 |

### effect 与实现

| effect | 行为 | 需要改引擎吗 |
|---|---|---|
| `break` | 破除目标 2 点护甲 | 否（已有） |
| `throw` | 投出兵器，需走回拾取 | 否 |
| `lunge` | 突进至目标身前 | 否 |
| `stagger` | 使目标迟滞 | 否 |
| `push` | 震退目标 | 否 |
| `sweep` | 击退范围内敌人 | 否 |
| `volley` | 连发（当前按单体处理） | 否 |

**如果需要新效果**，在 `applySkillEffect` 里加一个分支：

```js
if (effect === "your_new_effect") {
  // 施加你的效果
  return;
}
```

### 之后要做的事

1. **给英雄的招牌招式**（可选）：`HEROES` 的 `skills` 数组加上 `"moon_cut"`
2. **验证适配**：`node scripts/deep-audit.js` 会检查数据完整性

---

## 四、添加天赋（被动技能）

天赋分两种：**英雄天赋**（每个英雄独有，最多选 2 项）和**一级战斗天赋**（所有人通用，选 1 个）。

### 步骤 A：在英雄数据里声明

```js
const HEROES = [
  {
    id: "qin", name: "秦砚", /* ... */
    talents: [
      { id: "quake", name: "震地", desc: "断岳命中后震退目标一格。", effect: "quake" },
      // 新增：
      { id: "iron_wall", name: "铁壁", desc: "相邻队友受到的伤害 -1 点。", effect: "iron_wall" },
    ],
  },
];
```

### 步骤 B：实现效果

按效果类型选一种实现方式：

#### 方式 1：额外伤害 → 加进 `DAMAGE_BONUSES`

```js
const DAMAGE_BONUSES = [
  {
    id: "iron_wall",
    name: "铁壁",
    amount: 1,                              // 加几点
    when: (attacker, target, ctx) => hasTalent(target, "iron_wall", ctx.battle)
      && distance(target, attacker) <= 1,   // 条件
  },
];
```

`when` 的签名是 `(attacker, target, ctx) => boolean`，`ctx` 里含 `battle` 和 `skillId`。

> 这张表**同时**驱动伤害预览和实际结算，所以不会出现「界面显示加成、实际没加成」。

#### 方式 2：改变规则 → 加进 `EXTENSION_HOOKS`

```js
const EXTENSION_HOOKS = [
  {
    type: "afterSkill",     // rangeBonus | afterEffect | afterSkill | onMove | onGuard | onProtect
    talent: "iron_wall",
    skill: "moon_cut",      // 可选：限定某个武学
    skills: ["a", "b"],     // 可选：限定多个武学
    apply: (game, unit, ctx) => {
      // 修改状态；返回 true 表示生效
      ctx.target.exposed = true;
      return true;
    },
  },
];
```

| 钩子类型 | 触发时机 | ctx 内容 |
|---|---|---|
| `rangeBonus` | 查询射程时 | `{ battle, skillId }` |
| `afterEffect` | 招式效果生效前 | `{ battle, skillId, victim, effect }` |
| `afterSkill` | 招式命中后 | `{ battle, skillId, target, victims }` |
| `onMove` | 移动完成后 | `{ battle, skillId }` |
| `onGuard` | 进入防御姿态后 | `{ battle }` |
| `onProtect` | 施加援护后 | `{ battle, ally }` |

#### 方式 3：影响减伤 / 格挡 → 在 `applyDamage` 里判断

这类逻辑（减伤、格挡、闪避）必须进入 `applyDamage`，因为它要在伤害结算的**具体环节**生效：

```js
// 沉根：未移动时抵消一次攻击
if (hasTalent(target, "rooted", battle) && !target.movedThisTurn && target.rootGuardRound !== battle.round) {
  target.rootGuardRound = battle.round;
  battle.stats.hits += 1;
  pushLog(battle, `${target.name}沉根站稳，卸去这一击。`);
  recordFx(battle, { type: "blocked", targetId: target.id, attackerId: attacker.id });
  return { hit: true, damage: 0, blocked: true, chance: 100 };
}
```

### 之后要做的事

1. **更新描述里的数值**：文案必须与实现一致。当前量表下气血只有 2 点，所以「伤害 +1 点」实际意味着一击必杀，别写成「+4」。
2. **跑审计**：`node scripts/deep-audit.js` 会列出每个天赋的实现位置

---

## 五、添加敌人

```js
const ENEMIES = {
  assassin: {
    name: "夜行刺客", epithet: "暗袭", color: "#7a6b8f",
    maxHp: 40, armor: 0, speed: 9, ap: 2, move: 4, power: 14, range: 1,
    kind: "melee", weaponId: "dagger",
    ai: {
      aggression: 0.9,      // 激进程度，影响是否绕后
      prefersFlank: 0.9,    // 侧翼倾向
      guardsWhenLow: 0,     // 残血时防守的概率
      focusLowest: true,    // 是否优先收割残血
      keepDistance: 0,      // 远程单位保持的距离
      protector: false,     // 是否保护队友
    },
  },
};
```

然后在 `MAPS` 里摆放：

```js
ambush: {
  title: "林间伏击",
  terrain: [[3, 1], [5, 2]],
  heroes: [[1, 2], [1, 5]],
  enemies: [["assassin", 8, 2], ["bruiser", 7, 6]],
},
```

**记得把新地图加进 `ENCOUNTER_ORDER`**，否则它不在关卡流程里（审计脚本会报 WARN）。

---

## 六、自检清单

添加任何内容后：

```bash
# 1. 数据完整性审计
node scripts/deep-audit.js

# 2. 全量测试
node --test .\tests\engine.test.js .\tests\skills.test.js .\tests\ai.test.js .\tests\hooks.test.js .\tests\free-loadout.test.js .\tests\feedback.test.js .\tests\integration.test.js .\tests\dom.test.js .\tests\ui.test.js .\tests\presentation.test.js

# 3. 浏览器实测
node --test .\tests\browser.test.js
```

`deep-audit.js` 会检查：数据表字段完整性、兵器与武学的适配矩阵、天赋实现位置、数值自洽性、扩展接缝、硬编码耦合、单位状态字段。

---

## 六之二、卡牌系统

武学以卡牌形式进入战斗。要加一张新武学卡，除了 `SKILLS` 数据表之外还要确认：

| 事项 | 说明 |
|---|---|
| 牌库副本数 | `CARD_RULES.copiesPerSkill`（当前 3），每种已装备武学都会生成这么多张副本 |
| 开局手牌 | `CARD_RULES.openingHand`（当前 5） |
| 每回合抽牌 | `CARD_RULES.drawPerTurn`（当前 1） |
| 手牌上限 | `CARD_RULES.handLimit`（当前 5，只算武学牌） |
| 招式能否施展 | 必须**在手牌里**才可施展，`skillAllowed` 会检查 |

### 相关函数

| 函数 | 作用 |
|---|---|
| `E.buildDeck(battle, heroId)` | 生成该英雄的牌库 |
| `E.drawCard(battle, unit)` | 抽一张（牌库空时洗回弃牌堆） |
| `E.drawForTurn(battle, unit)` | 回合开始抽 1 张（同回合只抽一次） |
| `E.handOverLimit(unit)` | 手牌是否超限 |
| `E.discardCount(unit)` | 需舍弃几张 |
| `E.discardCard(game, unit, uid)` | 舍弃指定的一张 |
| `E.finishDiscard(game)` | 舍弃完成后推进回合 |
| `E.hasCardInHand(unit, skillId)` | 手牌里是否有某个武学 |

### 招式效果的影响

如果新招式的 effect 改变了「打出这张牌」的语义（比如不消耗手牌、或打出后回到手牌而不是弃牌堆），需要在 `performAttack` / `moveUnit` / `guard` / `protectAlly` 里的出牌处理处调整 —— 目前统一是「从手牌移除 → 进入弃牌堆」。

---

## 七、当前的设计约定

- **不绑定**：英雄、兵器、武学自由搭配；不合手的武学允许装备但无法施展，界面明确标注原因。
- **量表**：气血 2 点。普通攻击 1 点（无视护甲），重招 2 点（每点护甲抵消 1 点），暴击 2 点（无视护甲）。
- **破甲优先**：招式效果在伤害**之前**结算，所以断岳能先削护甲再打满 2 点。
- **护甲只挡重招**：普通攻击与暴击固定命中，护甲是「重招门槛」而非通用减伤。
- **速度档位**：≤3 速 1 行动点，≤6 速 2 行动点，>6 速 3 行动点。
- **招式上限**：每名英雄最多装备 4 招，天赋最多 2 项，一级战斗天赋 1 个。
- **预览与结算共用**：`previewAttack` 和 `applyDamage` 走同一份 `DAMAGE_BONUSES`，不会脱节。
- **卡牌制**：武学是手牌，开局抽 5 张、每回合抽 1 张、手牌上限 5 张（只算武学牌）。基础牌（移动/攻击）每回合必定在手，不占上限。行动点改为「本回合可打牌数」，由速度决定。敌方不用卡牌。
