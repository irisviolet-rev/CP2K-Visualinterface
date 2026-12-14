# CP2K Studio

<img src="assets/visual-interface-for-cp2k.svg" alt="Visual Interface for CP2K" width="520">

> **非官方工具 / Unofficial tool.** 本项目独立开发，并非 CP2K 官方发布。 CP2K Studio is an independent input builder, not an official CP2K release.

在浏览器里离线查看晶体和分子，设置 Quickstep 计算参数，实时预览并导出带有原子坐标的 CP2K 输入文件。

An offline visual input builder for CP2K Quickstep. Open **CP2K Studio.html** in a recent Edge or Chrome browser. The interface is in Chinese. Structure files stay on your device.

![CP2K Studio 显示金红石超胞和对应的 CP2K 输入](界面预览.png)

## 快速开始

1. 从 GitHub 选择 **Code → Download ZIP**，解压后打开 [CP2K Studio.html](CP2K%20Studio.html)。使用浏览器版无需安装依赖。Windows 用户也可以双击同目录下的可选启动器 `CP2K Studio.exe`。启动器未签名，源码在 [windows](windows/)。
2. 拖入结构文件，或从左上角的示例中选择金红石、晶体硅、苯、水。试用 [示例输入](示例输入/) 中的 `.cp2k.json` 可同时恢复结构和计算参数。
3. 在左侧选择计算类型，在中间检查模型和晶胞，在右侧预览输入。检查右下角提示后，点击 **导出 .inp**。使用 **Ctrl+S** 保存可编辑项目。

详细步骤和文件限制见 [中文使用说明](使用说明.md)。

## 功能

| 操作 | 支持范围 |
| --- | --- |
| 导入结构 | CIF、XYZ / extXYZ、POSCAR / CONTCAR、单帧 CAR、单分子或 P1 晶胞 XSD、部分 CP2K 输入 |
| 查看与编辑 | 三维旋转、两点测距和周期最近镜像、坐标编辑、晶胞与超胞、固定原子 |
| 设置任务 | ENERGY、ENERGY_FORCE、GEO_OPT、CELL_OPT、MD |
| 配置电子结构 | PBE、可选 D3(BJ)、MOLOPT 基组、GTH-PBE 赝势、OT 或对角化、k 点网格 |
| 导出 | CP2K 输入文件、extXYZ、JSON 项目和 PNG 视图 |

## 计算前请确认

本工具只生成输入文件。它不运行 CP2K，也不提交作业。模板以 [CP2K 2023.2](https://manual.cp2k.org/cp2k-2023_2-branch/index.html) 为目标，支持三维周期和孤立边界。导入已有的 `.inp` 只提取支持的结构和约束，原有计算设置不会自动继承。

工具内置[基组与赝势名称索引](tests/basis.md)。计算环境需另行提供所引用的数据文件。请核对晶胞、总电荷、自旋、基组、网格、k 点和收敛性。通过格式检查不代表计算一定能够收敛。

## 本地构建与测试

使用近期版本的 Node.js 在项目根目录运行以下命令。构建和单元测试只依赖 Node.js 内置模块。

```sh
node build.cjs
node --test tests/*.test.cjs
```

- [tests/verify-xml.py](tests/verify-xml.py) 可用 Python 和 [CP2K 官方 XML](https://manual.cp2k.org/cp2k-2023_2-branch/cp2k_input.xml) 核对输入段、关键字和类型。
- [tests/browser.cjs](tests/browser.cjs) 需要 Playwright 和 Microsoft Edge，测试导入、编辑、下载、回读和界面交互。
- Windows 启动器可使用 [windows/build.ps1](windows/build.ps1) 单独编译。

本项目为独立工具。Lucide 图标及相应许可保留在 [src/icons.js](src/icons.js) 和打包后的 HTML 中。


## Acknowledgments

Development assisted by OpenAI Codex.
