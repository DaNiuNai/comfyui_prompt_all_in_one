# comfyui-prompt-all-in-one

面向 ComfyUI 的提示词编辑、整理和翻译扩展。项目由
[`sd-webui-prompt-all-in-one`](https://github.com/Physton/sd-webui-prompt-all-in-one)
迁移而来，使用两个专用 `STRING` 节点和可拖动、可缩放的 React 悬浮编辑器代替 A1111 固定的正/负提示词输入框。

## 功能

- `Prompt All in One · Positive` 与 `Prompt All in One · Negative` 两个 V3 节点，原样输出 `STRING`。
- 标签拆分、直接编辑、拖拽排序、批量启用/禁用/删除、权重增减、括号包装、格式化和黑名单。
- 完整中英文分组提示词词库，支持搜索和一键插入。
- 正向、负向分别保存最近 100 条编辑历史，并提供独立收藏夹。
- 在线翻译、添加标签时自动翻译，以及点击译文下方的原文恢复标签。
- 检测 ComfyUI 已安装的 Checkpoint、LoRA 和 Embedding 引用。
- 简体中文和英文界面，适配 ComfyUI 明暗主题。
- 按 ComfyUI 用户隔离历史、收藏、设置和服务凭据。

## 安装

推荐通过 ComfyUI Manager 搜索 `comfyui-prompt-all-in-one` 安装。

手动开发安装：

```powershell
Set-Location E:\ComfyUI-Dev\custom_nodes
git clone https://github.com/DaNiuNai/comfyui_prompt_all_in_one.git
Set-Location .\comfyui_prompt_all_in_one
uv pip install --python ..\..\.venv\Scripts\python.exe -r requirements.txt
Set-Location .\ui
npm ci
npm run build
```

完成后重启 ComfyUI。发布包通常已经包含 `dist/`，只有直接从源码开发时才需要手动构建前端。

## 使用

1. 在工作流中添加正向或负向 Prompt All in One 节点。
2. 点击节点上的 `Open Prompt Editor` 打开悬浮编辑器；再次点击同一节点按钮可关闭窗口。
3. 在悬浮窗口编辑标签，将节点的 `STRING` 输出连接到对应的文本编码节点。普通画布选择不会切换目标，点击另一个提示词节点的按钮才会显式改绑。
4. 编辑框失焦、显式改绑或关闭窗口时会写入历史；连续相同内容不会重复保存。

节点上的标准多行文本框始终可直接编辑。悬浮窗口保存的禁用状态、译文和排序信息随工作流节点属性一起序列化，实际输出仍是普通字符串。窗口的位置、尺寸和开关状态保存在当前浏览器中，但重载后不会自动恢复目标节点。

### 编辑器操作

- 左侧编辑提示词，右侧切换词库、历史、收藏和设置。两侧独立滚动，窄窗口上下排列，可用标题栏按钮收起侧栏。
- 默认双击编辑、右键启用或禁用、悬停调节权重。标签的“…”菜单可执行更多操作。按 Esc 取消编辑。
- 点选复选框或在标签间的空白处拖动框选，按 Shift 连选，拖动已选标签可批量排序。标签区支持 Ctrl+A 全选和 Delete 删除。
- 添加框支持粘贴多行内容，Enter 添加，Shift+Enter 换行。展开提示词文本后，失焦或 Ctrl+Enter 应用修改。
- 词库支持跨分类搜索中英文，重复点选同一个词会移除所有匹配标签，包括带权重的项。
- 源语言为中文、目标语言为英文时，开启自动翻译后，用添加框输入英文会优先显示词库释义，词库外的英文会自动补充中文释义。节点仍输出英文。关闭自动翻译后也可手动单个或批量翻译。
- 旧工作流若使用了已移除的翻译服务，请在设置中重新选择。旧版导入入口和 AI 生成功能已移除。

### 自定义词库

把原版 `group_tags/` 中的自定义文件直接复制到下面的目录，与 `zh_CN.yaml` 和 `default.yaml` 放在一起。三个文件均可选，使用 UTF-8 编码。

```text
ComfyUI/custom_nodes/comfyui_prompt_all_in_one/prompt_all_in_one/data/
```

词库按以下顺序加载，分类保持文件中的顺序。

1. `prepend.yaml` 的分类排在最前面。
2. `custom.yaml` 包含有效分类时替换内置词库。文件不存在、为空或只有注释时，中文界面使用 `zh_CN.yaml`，英文界面使用 `default.yaml`。
3. `append.yaml` 的分类排在最后面。

如果只想把常用词放到最前面，创建一个 `prepend.yaml` 即可。

```yaml
- name: 我的常用词
  groups:
    - name: 光线
      color: "#78c6ab"
      tags:
        soft light: 柔光
        rim light: 轮廓光
```

保存后刷新 ComfyUI 页面即可生效。格式错误的文件会被跳过，具体文件名见 ComfyUI 控制台。三个文件由同一安装下的所有用户共享，更新或重装插件前请单独备份。

### LoRA 与模型检测

悬浮编辑器只检测 `<lora:name:weight>`、`embedding:name` 和 `checkpoint:name` 引用是否存在。ComfyUI 不会像 A1111 一样解析 `<lora:...>` 并自动加载模型；必须在工作流中使用 LoRA Loader 等对应节点。

## 数据与安全

用户数据位于：

```text
ComfyUI/user/<用户 ID>/prompt_all_in_one/
```

服务凭据仅保存在对应用户的服务端 JSON 中，接口只返回脱敏值，日志不会主动输出密钥。凭据目前没有额外加密，请依靠操作系统文件权限保护 ComfyUI 用户目录，并避免将该目录纳入版本控制或公开备份。

手动翻译和新增标签自动翻译会向所选第三方服务发送文本。可在设置中关闭自动翻译。普通工作流执行不会触发翻译请求。离线 mBART、运行时安装依赖、A1111 主题 CSS 和远程自更新不在迁移范围内。

## 开发与验证

前端命令在 `ui/` 中运行：

```powershell
npm ci
npm run typecheck
npm run lint
npm test -- --runInBand
npm run build
```

Python 命令在项目根目录运行：

```powershell
uv sync --extra dev
uv run ruff check .
uv run mypy
uv run pytest
```

`dist/` 是 Vite 生成目录，请勿手工修改。

## 许可证与来源

本项目使用 GPL-3.0-only。迁移的词库、翻译服务元数据和适配器保留原项目的 MIT 许可，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
