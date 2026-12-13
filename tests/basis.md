# 基组与赝势清单

`src/basis.js` 收录 87 种元素（H 至 Rn，另含 U）的 272 组名称。每组给出基组、匹配的 PBE 赝势和基组文件名。软件只携带名称索引，运行计算时仍需 CP2K 数据文件。

## 数据来源

来自 [CP2K v2023.2](https://github.com/cp2k/cp2k/releases/tag/v2023.2) 的三份文件。生成脚本将 CRLF 统一为 LF，再校验 SHA-256。该版本的三个文件在发布标签与 `support/v2023.2` 分支中校验值一致。

| 文件 | 用途 |
| --- | --- |
| [BASIS_MOLOPT](https://raw.githubusercontent.com/cp2k/cp2k/v2023.2/data/BASIS_MOLOPT) | 常用 MOLOPT 和短程 SR 基组 |
| [BASIS_MOLOPT_UCL](https://raw.githubusercontent.com/cp2k/cp2k/v2023.2/data/BASIS_MOLOPT_UCL) | 补充基组，包括 Al、Zr 的 TZVP 与 TZV2P |
| [GTH_POTENTIALS](https://raw.githubusercontent.com/cp2k/cp2k/v2023.2/data/GTH_POTENTIALS) | GTH-PBE 赝势 |

## 匹配规则

- 逐个元素读取 GTH-PBE 默认别名对应的明确 `-qN` 名称，检查赝势电子组态各项之和等于 N。U 的 q14 条目没有默认别名，单独指定 `GTH-PBE-q14`。
- 只收录同一元素、相同 q 值且文件中明确列出的 DZVP、TZVP、TZV2P、TZV2PX 及其带 d 变体。切换基组时保留价电子数。
- 每个元素的首项为界面默认值。优先选择 DZVP。存在两种范围时，非金属优先普通基组，Cu 优先 SR。例如 O 为 `DZVP-MOLOPT-GTH-q6`，Al 为 `DZVP-MOLOPT-SR-GTH-q3`，Zr 为 `DZVP-MOLOPT-SR-GTH-q12`。
- 这些核对仅确认名称、数据源与价电子数。目标环境需要能读到对应文件，具体体系仍需测试基组、截断能、电子态和收敛性。

## 复核或重新生成

将三份原始文件保存在同一目录。从 `cp2k-studio` 目录使用 Node.js 执行以下命令，路径改为数据所在目录。第一条命令只校验，第二条会重建索引。

```powershell
node tests/build-basis.cjs 'C:\cp2k\data'
node tests/build-basis.cjs 'C:\cp2k\data' --write
```
