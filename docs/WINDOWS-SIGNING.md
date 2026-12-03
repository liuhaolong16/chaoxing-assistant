# Windows 产物签名（Authenticode）

## 这版做了什么

`scripts/build-launcher.mjs` 已接入可选签名：

1. 编译 `Launcher.exe` → 如果配置了证书，先签 `Launcher.exe`；
2. 打 `cxstudy-launcher-<版本>.zip`（里面装的是已签的 Launcher.exe）；
3. 编译 `cxstudy-setup-<版本>.exe` → 如果配置了证书，再签 setup.exe；
4. 每个文件签完都跑 `signtool verify /pa /v`，失败直接非 0 退出；
5. 重算并写 `dist/SHA256SUMS.txt`。

没配证书时**不会假装签过**：构建日志会明确写「签名: 跳过 → 未签名」，CI step 也会打
`::warning::`。未签名包可以安装，但 Windows SmartScreen 仍可能提示「未知发布者」。

## 本机怎么签

```powershell
$env:CXSTUDY_SIGN_PFX = "D:\certs\cxstudy-ov.pfx"
$env:CXSTUDY_SIGN_PFX_PASSWORD = "<PFX 密码>"
$env:CXSTUDY_TIMESTAMP_URL = "http://timestamp.digicert.com"
node scripts\build-launcher.mjs
```

也可以单独签一个已构建文件：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\sign-windows.ps1 `
  -FilePath dist\cxstudy-setup-0.24.5.exe `
  -PfxPath D:\certs\cxstudy-ov.pfx `
  -PfxPassword "<PFX 密码>"
```

`signtool.exe` 来自 Windows SDK（Windows Kits 10）；脚本会先在 PATH 找，再在
`Windows Kits\10\bin\**\x64\signtool.exe` 找，找不到直接报错，不会静默跳过。

## CI 怎么签

`.github/workflows/windows-launcher.yml` 在 `windows-latest` 上构建，并读取三个仓库 Secret：

| Secret | 内容 |
|---|---|
| `CXSTUDY_SIGN_PFX_BASE64` | PFX 文件的 Base64（不要直接存二进制） |
| `CXSTUDY_SIGN_PFX_PASSWORD` | PFX 密码 |
| `CXSTUDY_TIMESTAMP_URL` | 可选，默认 `http://timestamp.digicert.com` |

CI 只在 Secret 存在时把 PFX 写到 `RUNNER_TEMP`，构建结束在 `finally` 里删除；
没配就构建未签名包并打 warning，不会把「跳过」算成「签名通过」。

## 证书怎么选

- **OV 证书**：能消除「未知发布者」，但 SmartScreen 信誉要时间积累，新证书前期仍可能提示。
- **EV 证书**：通常能更快建立 SmartScreen 信誉，但需要硬件令牌/云 HSM，CI 里要用支持
  云签名的服务（如 Azure Trusted Signing），不能直接把 EV PFX 塞进 Secret。
- 时间戳必须加：否则证书过期后，已签文件会一起失效。

## 这版没做的

- 没有证书，所以**没有真的签出一个已签名包**；流程和入口已接好，证书由用户提供。
- 没有接 Azure Trusted Signing / 云 HSM；需要 EV 时再单开。
- 没有做安装包内所有 DLL 的递归签名；当前只签 `Launcher.exe` 与 `setup.exe` 两个会被
  Windows 直接执行的文件。


