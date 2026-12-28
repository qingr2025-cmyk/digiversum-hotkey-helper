# Digiversum 网页输入助手

[English](README.en.md) · [Deutsch](README.de.md)

这是一个 Microsoft Edge 扩展，只在 Digiversum 网页中响应 `1`。它按网页 DOM 顺序读取可见的 `.tf-aktuell` 和 `.tf-rest` 文字，再发送到当前练习页面。

## 安装

1. 解压 Release ZIP，双击 `Install-Helper.bat`。
2. Edge 会打开扩展管理页和扩展文件夹。启用“开发人员模式”，点“加载解压缩的扩展”，选择 `Digiversum-DOM-Helper`。首次需要手动加载一次。
3. 以后从桌面启动 `Start-Digiversum-Helper.bat`，打开 Digiversum 练习页。
4. 点击练习页面的目标区域，按 `1`。

扩展工具栏窗口可以调整字符间隔，范围 0–2000 毫秒，默认 60 毫秒。保存后 Edge 会重新加载扩展。

## GitHub Actions

推送到 `main` 会生成一个 Actions 快照，可在对应运行记录的 **Artifacts** 里下载，保留 90 天。推送新的 `v*` 标签会生成快照并把同一个 ZIP 附到中英双语 Release。

```powershell
git tag v1.2.1
git push origin v1.2.1
```

## 文件

- `Digiversum-DOM-Helper/`：Edge 扩展源文件。
- `Install-Helper.bat`：复制扩展并打开首次加载位置。
- `Start-Digiversum-Helper.bat`：打开 Digiversum 练习页面。
