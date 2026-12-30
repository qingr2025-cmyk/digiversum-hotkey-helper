<p align="center">
  <img src="Digiversum-DOM-Helper/icons/icon-128.png" width="128" height="128" alt="Digiversum DOM Text Helper">
</p>

<h1 align="center">Digiversum DOM Text Helper</h1>

<p align="center">
  <a href="../../releases"><img src="https://img.shields.io/github/v/release/<your-username>/<repo-name>?color=0ea5e9" alt="Release"></a>
  <a href="manifest.json"><img src="https://img.shields.io/badge/manifest-v3-16a34a" alt="Manifest V3"></a>
  <a href="README.md"><img src="https://img.shields.io/badge/license-All%20Rights%20Reserved-64748b" alt="License"></a>
  <a href="https://app.digiversum.at"><img src="https://img.shields.io/badge/platform-Digiversum-3b82f6" alt="Platform"></a>
</p>

<p align="center">
  用于 Digiversum 学习平台的浏览器扩展，为打字练习与内置小游戏提供自动输入、自动结算与跨关卡连续运行。
</p>

<p align="center">
  <a href="README.md">中文</a> · <a href="README.en.md">English</a> · <a href="README.de.md">Deutsch</a>
</p>

> **文档说明**：本仓库以中文文档为原始版本。English 与 Deutsch 版本由 AI 翻译生成，仅供阅读参考；如存在语义差异，请以中文版本为准。

---

## 功能

### 自动输入
- **普通文本练习** — 自动打字、自动处理结算页、自动重试、自动进入新题
- **新键练习** — 自动识别目标符号，发送对应键位与修饰键
- **Wörterregen** — 自动打字，自动处理关卡结算
- **Duell** — 自动打字，自动进入下一局
- **Rennen** — 自动打字，自动进入下一局
- **Tresor knacken** — 记忆亮灯序列并自动重放
- **Blitzwissen** — 自动选分类、自动输入词条，支持内置词库与德语维基百科动态兜底

### 快捷键

| 按键 | 作用 |
|---|---|
| `1` | 输入当前段落 |
| `2` | 自动完成本练习的所有段 |
| `3` | 持续运行，自动通过结算页并进入下一题 / 下一局 / 下一关 |
| `空格` | 停止当前自动化 |

### 设置面板
- 字符间延迟（0–2000 毫秒）
- 键盘布局（德语 QWERTZ / 美式 QWERTY）
- 每个快捷键的启用 / 禁用开关
- 空格停止开关
- 最近操作日志（可复制、可清空）

---

## 安装

### Edge / Chrome / 其他 Chromium 浏览器

1. 前往 [Releases](../../releases) 下载最新版 `digiversum-helper-vX.Y.Z.zip`
2. 解压到固定目录
3. 打开 `edge://extensions`（Chrome 为 `chrome://extensions`）
4. 开启「开发人员模式」
5. 点击「加载解压缩的扩展」，选择解压后包含 `manifest.json` 的目录
6. 打开 `app.digiversum.at`，点击扩展图标进行配置

### 从源码安装

```bash
git clone https://github.com/<your-username>/<repo-name>.git
```

在扩展页面点击「加载解压缩的扩展」，选择包含 `manifest.json` 的目录。

---

## 使用

1. 打开 Digiversum 的练习页面或小游戏
2. 点击扩展图标，确认键盘布局为 **德语 QWERTZ**（默认值）
3. 按数字键启动自动化：
   - **普通练习**：`1` 打当前段，`2` 打全部，`3` 打完并进入下一题
   - **Wörterregen / Duell / Rennen / Tresor / Blitzwissen**：`3` 启动
4. 按 **空格** 停止运行
5. 在日志区域查看当前进展、已通过关卡数、出错信息

### 延迟参考

| 场景 | 建议值（毫秒） |
|---|---|
| 普通文本练习 | 40–60 |
| 新键练习 | 60 |
| Wörterregen | 20–40 |
| Duell / Rennen | 15–30 |
| Tresor | 80–120 |
| Blitzwissen | 10–25 |

延迟值以「每个字符间（毫秒）」设置为准。Duell / Rennen 存在 15 ms 的下限保护。

---

## 键盘布局

Digiversum 使用德语 QWERTZ 布局，与美式 QWERTY 的主要差异：

| 字符 | 德语 QWERTZ 物理键 | 美式 QWERTY 物理键 |
|---|---|---|
| `z` | `KeyY` | `KeyZ` |
| `y` | `KeyZ` | `KeyY` |

扩展依据设置派发 `KeyboardEvent.code`。默认布局为德语 QWERTZ，可在扩展面板切换。

---

## 日志

扩展弹窗底部显示「最近操作日志」，记录自动化的关键步骤。日志格式示例：

```text
18:39:26 [INFO] 开始 Tresor knacken 自动玩。
18:39:26 [INFO] 按空格开始新序列。
18:39:26 [INFO] k1 亮起：t=Q
18:39:27 [INFO] k2 亮起：t=M
18:39:28 [INFO] k3 亮起：t=S
18:39:29 [INFO] 重放序列（3 项）：k1(Q) → k2(M) → k3(S)
18:39:29 [INFO] 发送 "Q"
18:39:29 [INFO] 发送 "M"
18:39:29 [INFO] 发送 "S"
```

通过「复制日志」按钮可导出内容，用于反馈问题。

---

## 常见问题

### 按 3 无反应
- 确认扩展已启用
- 确认页面在扩展加载或更新后已刷新
- 确认设置面板中对应快捷键处于启用状态
- 在日志区域查看是否有报错信息

### 某个字符无法输入
- 检查设置面板中的键盘布局设置
- 德语 QWERTZ 下 `z` 与 `y` 的物理键位互换，需按实际布局选择

### 结算页未自动继续
- 扩展会派发 3 轮 × 3 次 `Enter`；全部失败时停止运行并输出错误
- 检查页面是否存在其他未关闭的对话框

### 账号安全
- 扩展仅在前端页面派发键盘事件，不修改请求内容，不读取账号数据
- 打字速率取决于延迟设置
- 建议延迟不低于 15 ms，且避免长时间无人值守运行

### 停用某个快捷键
打开设置面板，取消对应勾选后保存。

---

## 权限

`manifest.json` 中声明的权限：

| 权限 | 用途 |
|---|---|
| `storage` | 保存本地配置（延迟、快捷键开关、键盘布局、日志） |
| `https://app.digiversum.at/*` | 在 Digiversum 页面上注入自动输入脚本 |

未申请网络请求权限，不向任何服务器发送数据，不访问 Digiversum 以外的页面。

---

## 文件结构

```text
digiversum-helper/
├─ icons/
│  ├─ icon.svg
│  ├─ icon-16.png
│  ├─ icon-32.png
│  ├─ icon-48.png
│  └─ icon-128.png
├─ manifest.json    扩展清单（版本、权限、内容脚本）
├─ popup.html       设置面板 UI
├─ popup.js         设置面板逻辑
├─ content.js       注入页面的自动化核心逻辑
├─ README.md        中文说明
├─ README.en.md     English documentation
└─ README.de.md     Deutsche Dokumentation
```

---

## 更新日志

完整记录见 [Releases](../../releases) 页面。

### v1.2.0
- 新增 Rennen 自动玩
- 新增 Blitzwissen 自动玩，扩展 50+ 分类本地词库
- Blitzwissen 支持后台并行查询德语维基百科，0 命中时自动切换为维基词库
- 修复德语 QWERTZ 布局下 `z`/`y` 映射
- `dispatchLessonKey` 补充德语标点映射及 Backspace 支持
- 修复 `Insekten und Spinnen`、`Dinge im Garten`、`Österreichische Speisen` 等分类匹配问题

---

## 免责声明

本项目与 Digiversum 官方无任何关联，仅供个人学习与技术研究使用。

- 作者不对使用本扩展导致的任何后果负责
- 使用前请自行评估是否符合所在学校或机构的规范
- 如平台方要求下架，本项目将尽快配合移除

---

## 许可

本仓库未附加开源许可证，默认保留所有权利（All rights reserved）。

- 仅供个人学习、研究与自用
- 未经作者许可，请勿重新分发、二次修改后公开发布或用于商业用途
- 如需引用或复用部分代码，请先联系作者
# Digiversum DOM Text Helper

用于 [Digiversum](https://app.digiversum.at) 学习平台的浏览器扩展，为打字练习与配套小游戏提供自动输入、自动结算、跨关卡连续运行功能。

---

## 功能

### 自动输入
- **普通文本练习** — 自动打字、自动处理结算页、自动重试、自动进入新题
- **新键练习** — 自动识别目标符号，发送对应键位与修饰键
- **Wörterregen** — 自动打字，自动处理关卡结算
- **Duell** — 自动打字，自动进入下一局
- **Tresor knacken** — 记忆亮灯序列并自动重放

### 快捷键

| 按键 | 作用 |
|---|---|
| `1` | 输入当前段落 |
| `2` | 自动完成本练习的所有段 |
| `3` | 持续运行，自动通过结算页并进入下一题 |
| `空格` | 停止当前自动化 |

### 设置面板
- 字符间延迟（0–2000 毫秒）
- 键盘布局（德语 QWERTZ / 美式 QWERTY）
- 每个快捷键的启用 / 禁用开关
- 空格停止开关
- 最近操作日志（可复制、可清空）

---

## 安装

### Edge / Chrome / 其他 Chromium 浏览器

1. 前往 [Releases](../../releases) 下载最新版 `digiversum-helper-vX.Y.Z.zip`
2. 解压到固定目录
3. 打开 `edge://extensions`（Chrome 为 `chrome://extensions`）
4. 开启「开发人员模式」
5. 点击「加载解压缩的扩展」，选择解压后包含 `manifest.json` 的目录
6. 打开 `app.digiversum.at`，点击扩展图标进行配置

### 从源码安装

```bash
git clone https://github.com/<your-username>/digiversum-helper.git
```

在扩展页面点击「加载解压缩的扩展」，选择 `digiversum-helper/` 目录。

---

## 使用

1. 打开 Digiversum 的练习页面或小游戏
2. 点击扩展图标，确认键盘布局为 **德语 QWERTZ**（默认值）
3. 按数字键启动自动化：
   - **普通练习**：`1` 打当前段，`2` 打全部，`3` 打完并进入下一题
   - **Wörterregen / Duell / Tresor**：`3` 启动
4. 按 **空格** 停止运行
5. 在日志区域查看当前进展、已通过关卡数、出错信息

### 延迟参考

| 场景 | 建议值（毫秒） |
|---|---|
| 普通文本练习 | 40–60 |
| 新键练习 | 60 |
| Wörterregen | 20–40 |
| Duell | 15–30 |
| Tresor | 80–120 |

延迟值以「每个字符间（毫秒）」设置为准。Duell 存在 15 ms 的下限保护。

---

## 键盘布局

Digiversum 使用德语 QWERTZ 布局，与美式 QWERTY 的主要差异：

| 字符 | 德语 QWERTZ 物理键 | 美式 QWERTY 物理键 |
|---|---|---|
| `z` | `KeyY` | `KeyZ` |
| `y` | `KeyZ` | `KeyY` |

扩展依据设置派发 `KeyboardEvent.code`。默认布局为德语 QWERTZ，可在扩展面板切换。

---

## 日志

扩展弹窗底部显示「最近操作日志」，记录自动化的关键步骤。日志格式示例：

```text
18:39:26 [INFO] 开始 Tresor knacken 自动玩。
18:39:26 [INFO] 按空格开始新序列。
18:39:26 [INFO] k1 亮起：t=Q
18:39:27 [INFO] k2 亮起：t=M
18:39:28 [INFO] k3 亮起：t=S
18:39:29 [INFO] 重放序列（3 项）：k1(Q) → k2(M) → k3(S)
18:39:29 [INFO] 发送 "Q"
18:39:29 [INFO] 发送 "M"
18:39:29 [INFO] 发送 "S"
```

通过「复制日志」按钮可导出内容，用于反馈问题。

---

## 常见问题

### 按 3 无反应
- 确认扩展已启用
- 确认页面在扩展加载或更新后已刷新
- 确认设置面板中对应快捷键处于启用状态
- 在日志区域查看是否有报错信息

### 某个字符无法输入
- 检查设置面板中的键盘布局设置
- 德语 QWERTZ 下 `z` 与 `y` 的物理键位互换，需按实际布局选择

### 结算页未自动继续
- 扩展会派发 3 轮 × 3 次 `Enter`；全部失败时停止运行并输出错误
- 检查页面是否存在其他未关闭的对话框

### 账号安全
- 扩展仅在前端页面派发键盘事件，不修改请求内容，不读取账号数据
- 打字速率取决于延迟设置
- 建议延迟不低于 15 ms，且避免长时间无人值守运行

### 停用某个快捷键
打开设置面板，取消对应勾选后保存。

---

## 权限

`manifest.json` 中声明的权限：

| 权限 | 用途 |
|---|---|
| `storage` | 保存本地配置（延迟、快捷键开关、键盘布局、日志） |
| `https://app.digiversum.at/*` | 在 Digiversum 页面上注入自动输入脚本 |

未申请网络请求权限，不向任何服务器发送数据，不访问 Digiversum 以外的页面。

---

## 文件结构

```text
digiversum-helper/
├─ manifest.json    扩展清单（版本、权限、内容脚本）
├─ popup.html       设置面板 UI
├─ popup.js         设置面板逻辑
├─ content.js       注入页面的自动化核心逻辑
├─ LICENSE          许可证
├─ README.md        中文说明
├─ README.en.md     English documentation
└─ README.de.md     Deutsche Dokumentation
```

---


## 免责声明

本项目与 Digiversum 官方无任何关联，仅供个人学习与技术研究使用。

- 作者不对使用本扩展导致的任何后果负责
- 使用前请自行评估是否符合所在学校或机构的规范
- 如平台方要求下架，本项目将尽快配合移除

---

## 许可

本仓库未附加开源许可证，默认保留所有权利（All rights reserved）。

- 仅供个人学习、研究与自用
- 未经作者许可，请勿重新分发、二次修改后公开发布或用于商业用途
- 如需引用或复用部分代码，请先联系作者
