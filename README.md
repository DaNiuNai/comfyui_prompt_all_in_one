<h1 align="center">Prompt All in One for ComfyUI</h1>

<p align="center">用中文搜词，拖动标签排序，实时预览提示词。</p>

<p align="center">
  <a href="#安装与接线">安装与接线</a> ·
  <a href="#标签操作">标签操作</a> ·
  <a href="#中英翻译">中英翻译</a> ·
  <a href="#自定义词库">自定义词库</a>
</p>

![提示词全能编辑器，左侧编辑海边日落的提示词，右侧从环境词库选词](docs/images/editor.webp)

图中选中的 `ocean` 和 `waves` 可以一起拖动。右键禁用 `seashell` 后，标签仍然可见，输出文本会跳过它。

## 安装与接线

用 **ComfyUI Manager** 搜索 [`comfyui-prompt-all-in-one`](https://registry.comfy.org/nodes/comfyui_prompt_all_in_one)，安装后重启 ComfyUI 并刷新页面。

<details>
<summary>从 GitHub 源码安装</summary>

准备好 Node.js 24 和 npm，激活 ComfyUI 的 Python 环境，在 `ComfyUI/custom_nodes/` 目录中执行以下命令。

```sh
git clone https://github.com/DaNiuNai/comfyui_prompt_all_in_one.git
cd comfyui_prompt_all_in_one
python -m pip install -r requirements.txt
cd ui
npm ci
npm run build
```

构建完成后重启 ComfyUI 并刷新页面。

</details>

1. 搜索 `Prompt All in One` 或 `提示词全能编辑器`，按需添加 **正向** 和 **负向** 节点。
2. 把 `STRING` 输出接到 **CLIP 文本编码** 的 `text` 输入。下图仅展示提示词相关连线。
3. 点击节点上的 **打开提示词编辑器**。要切换编辑目标，点击另一个节点的同名按钮。

![上方正向和下方负向提示词分别经过 CLIP 文本编码，接入 K 采样器的正面条件和负面条件](docs/images/wiring.webp)

## 标签操作

| 常用操作 | 默认用法 |
| --- | --- |
| 添加标签 | 在底部输入框用逗号或换行分隔，按 <kbd>Enter</kbd> 添加 |
| 搜索词库 | 输入中文或英文，点选插入，再点一次移除匹配标签 |
| 编辑标签 | 双击改词，<kbd>Esc</kbd> 取消编辑，右键启用或禁用 |
| 调整权重 | 悬停后点 `+` 或 `−`，例如 `sunset` → `(sunset:1.2)` |
| 批量处理 | 从空白处框选，或按住 <kbd>Shift</kbd> 连选，再一起排序、翻译或删除 |
| 整段编辑 | 展开 **提示词文本**，按 <kbd>Ctrl</kbd> + <kbd>Enter</kbd> 或点击框外应用 |

正向和负向各有独立的收藏夹和最近 100 条历史。标签顺序、禁用状态和译文随工作流保存。

## 中英翻译

底部添加框支持中英文混输。默认开启自动翻译，使用阿里免费翻译（中文 → 英文）。

- **输入中文**，自动译成英文。点击标签下方的中文可恢复原文。
- **输入英文**，保留原文和权重。下方优先显示词库释义，缺失时再在线翻译。

点击「提示词文本」右侧的图标可**翻译全部提示词**。只想翻译部分标签时，先框选，再点批量工具栏的翻译按钮。

> 在线翻译会把待译文本发送给所选服务。只用本地词库时，请在 **设置 → 在线翻译** 中关闭自动翻译，并避免手动翻译。运行工作流不会触发翻译。

## 自定义词库

在插件的 [`prompt_all_in_one/data/`](prompt_all_in_one/data/) 目录新建 UTF-8 文件，或从原版 `group_tags/` 复制同名文件。保存后刷新页面。

| 可选文件 | 加载顺序 |
| --- | --- |
| `prepend.yaml` | 在内置词库或自定义词库之前加载 |
| `custom.yaml` | 替换内置词库。文件缺失或为空时保留内置词库 |
| `append.yaml` | 在末尾追加分类 |

例如，创建 `prepend.yaml`，把 **我的常用词 → 海岸** 放在词库首位。

```yaml
- name: 我的常用词
  groups:
    - name: 海岸
      tags:
        lighthouse: 灯塔
        sea mist: 海雾
        tidal pool: 潮池
```

![自定义词库示例，点击灯塔即可插入 lighthouse](docs/images/library.webp)

自定义词库对同一实例的所有用户可见。更新或重装前请单独备份。

<details>
<summary>数据存储与模型引用</summary>

- 历史、收藏、设置和翻译凭据按用户保存在 `ComfyUI/user/<用户 ID>/prompt_all_in_one/`。凭据为明文，请勿公开分享该目录。
- 编辑器可检查 LoRA、Embedding 和 Checkpoint 引用。使用 LoRA 时仍需连接 LoRA 加载器。

</details>

---

基于 [sd-webui-prompt-all-in-one](https://github.com/Physton/sd-webui-prompt-all-in-one) 移植。

[反馈问题](https://github.com/DaNiuNai/comfyui_prompt_all_in_one/issues) · [GPL-3.0-only](LICENSE) · [第三方许可](THIRD_PARTY_NOTICES.md)
