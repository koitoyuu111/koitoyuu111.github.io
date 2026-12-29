# 3D 资源与开机动画

## 光盘博客

本工程中的光盘盒使用 [Rhine Music Database](https://github.com/Rhine-Music-Database/Rhine-Music-Database) 发布的模型部件。纸壳原始模型由 [LBEILC / RhineLabUI](https://github.com/LBEILC/RhineLabUI#开源许可) 作者自行建模，并明确列入 MIT 授权范围。网站随附[原始 MIT 许可与署名](public/rhine/LICENSE.txt)，发布后可在 `/rhine/LICENSE.txt` 阅读。

| 本地资源 | 上游来源及改动 |
|---|---|
| `tools/optics-parts.bin` | 取自 `Assets/models/archive-assembly.glb` 和 `Assets/models/glass/archive-assembly.glb`。仅抽取盒盖、骨架、刻线、垫圈和紧固件等几何，移除文字和原始图案，合并索引并量化顶点。 |
| `public/rhine/boot-tracks.json` | 取自 `Assets/animation/boot-tracks.json`，仅保留数字轨道并去除格式空白。 |

`src/components/Boot.astro` 的轻量 SVG 开场沿用部分开机轨迹和计时实现。署名见上述 MIT 许可。

`src/lib/rackMotion.ts` 参考 LBEILC / RhineLabUI 的 [motion.ts](https://github.com/LBEILC/RhineLabUI/blob/928aed6c01d8869254fd62e2a0fce872aeca475a/src/motion.ts) 和 [film-motion.ts](https://github.com/LBEILC/RhineLabUI/blob/928aed6c01d8869254fd62e2a0fce872aeca475a/src/film-motion.ts)，将阵列起伏、独立追光与镜头运动适配到博客的换排操作。Copyright © 2026 LBEILC，沿用上述 MIT 许可。

`tools/optics-pack.py` 可重新提取以上数据。`tools/split-shells.mjs` 从该文件移除旧版盒盖并重新编号，生成网页按需使用的 `tools/optics-parts-paper.bin` 和 `tools/optics-parts-glass.bin`。正常开发和构建无需联网获取模型。当前几何数据 SHA-256 为 `e349b8d9bd11d7e73e4314c518a174ed305a8b3730fd2cc778843566c82219eb`。

运行时使用 Three.js、自建材质着色器和简化的阵列几何。有关[上游来源和第三方许可](https://github.com/Rhine-Music-Database/Rhine-Music-Database/blob/main/NOTICE)，以各自声明为准。原作名称、标志及相关权利归各权利人所有，本站与原作及上述项目均无官方关联。
