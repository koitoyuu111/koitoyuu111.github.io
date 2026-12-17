# koitoyuu / 嵌入式档案库

本工程独立运行，文章和媒体都在本目录中。构建与预览不会读取桌面的旧项目。网页由 Astro 静态生成。首页采用 Three.js 光盘阵列，设置与检索抽屉使用 Svelte。博客保留原始 Markdown、图片、FOC 课程和文章永久链接。

## 本地运行

本次测试使用 Node.js 24 和 pnpm 9.15.9。

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

开发时按标题、标签与摘要检索。用以下命令检查包含 Pagefind 全文索引的生产站点。

```powershell
pnpm build
pnpm preview --host 127.0.0.1 --port 4321
```

预览地址为 [http://127.0.0.1:4321/](http://127.0.0.1:4321/)。静态输出在 `dist/`，适配站点根路径。配置沿用原域名 `https://koitoyuu111.github.io`。

## 光盘阵列与阅读

[首页](http://127.0.0.1:4321/) 打开光盘阵列。旧的 `/rack/` 地址会重定向到首页。初次进入播放可跳过的 SVG 开场，按 Esc 或点击「跳过」即可结束。在浏览器开启「减少动态效果」时直接显示阵列。

- 鼠标在盒脊上停留片刻即可选中，光盘在原位抬起并标出编号。点击选中盘、点「抽出光盘阅读」或按 Enter 打开。快速掠过其他盘不会逐张打开。
- 滚轮、左右键或横向滑动切换同一排的光盘。↑ / ↓、Shift 加滚轮、点排号两边的箭头或上下滑动切换前后排。排号下方的分段线可直接跳到指定排。
- 阵列按「全部档案」和有文章的专栏分排，专栏之间允许交叉收录。每排在当前标签页记住选中的文章。Esc 从文章返回原排。光盘阵列按 Tab 切换纯画面，点击画面也可退出。
- 详情页默认静止，可点「开启微旋」。鼠标拖动光盘，松手回正。F 切换到全宽阅读，手机用底栏目录。
- / 或 Ctrl+K 搜索全站。FOC 页工具栏里的搜索按钮仍可检索课程章节。
- 终端抽屉提供主题、音效、按需播放的环境音、开机重播和站点导航。网络信息只在主动查询时发送请求。

## 内容与美术维护

- `pnpm run new-post -- "文章标题"` 创建 Markdown，文章放入 `src/content/posts/`。可通过 `archiveCode`、`discMotif`、`spineColor` 覆盖自动结果。旧文章的短标题和盘面映射在 `src/lib/library.ts`。
- `src/lib/optics.ts` 处理压缩几何、盘盒和盘片材质，`art.ts` 生成盘面和盘脊，`stage.ts` 管理相机、阵列、抽盘与按需渲染。模型来源见 [资源说明](THIRD_PARTY.md)。正常构建直接使用本地几何。
- `src/lib/carrier.ts` 建立阵列中的倒角、铰链和透明上沿。`discPlate.ts` 用旋转截面生成有开孔的盘体和压制环。`engraving.ts` 负责检视时的盖板、扣件与蚀刻。抽盘后可以拖动观察表面的反光变化。
- `src/lib/rackLight.ts` 使用 1280 × 1280 深度贴图计算桌面阵列的遮挡。以盘盒外轮廓投影，五点采样软化边缘。近景使用单独的投影平面。
- `src/lib/rackMotion.ts` 控制换排时的镜头、波峰、扫光和升降。玻璃主题在桌面端保留前后排，远处的盘面共用一张 1024 × 512 图集。各排盒脊共用另一张图集，盘盒批量绘制。高清盘面按需生成并保留最近三张，专栏、详情和未选主题的几何批次首次使用时才创建。静止时停止提交 3D 帧，屏幕绘制面积上限约 207 万像素。
- `public/foc-site/` 保留独立课程和仿真。主站只在浏览阵列、专栏和文章时初始化 3D 场景。
- `src/components/SecondaryProjects.json` 维护作品元数据，`src/content/friends/` 读取友链 JSON 及排序。旧项目没有实际友链项，构建时可看到空集合提示。
- 旧站的友链自动合并流程以示例保存在 `docs/friends-auto-merge.yml.example`，仍含原维护者条件，未启用。IndexNow 增量脚本可通过 `pnpm submit-indexnow-inc` 单独运行，使用原环境变量。默认构建不提交链接。
- Giscus 沿用原站关闭状态。若启用，配置 `PUBLIC_GISCUS_CATEGORY_ID` 并检查 `src/components/ArticleReader.ts` 的仓库设置。主题字体使用系统无衬线字体及 JetBrains Mono，机械音效为本地合成。公开发布前应核对原站音乐和媒体的使用权限。

## 回归测试

启动生产预览后，另开终端执行 `pnpm test`。测试使用 Playwright Core 和本机 Microsoft Edge 无头模式，不访问外部网络服务。可设 `ARCHIVE_URL` 指向不同的本地预览地址。运行 `pnpm type-check` 检查 TypeScript。

| 脚本 | 检查内容 |
| --- | --- |
| `tests/smoke.mjs` | 桌面与移动视口、选盘、阅读、主题、全宽模式、检索和抽屉，截图写入 `.tmp/` |
| `tests/content.mjs` | 站内文件链接、正文、公式、流程图、归档筛选、相册灯箱和课程配色 |
| `tests/interaction.mjs` | 开机跳过与重播、音频按需加载、画布持久化、点击选盘、FOC 快捷键、无 WebGL 回退与窄屏溢出 |
| `tests/rows.mjs` | 悬停选盘、逐排记忆、首尾循环、手势、材质切换和阅读返回 |
| `tests/glass-motion.mjs` | 固定换排时间点，对玻璃阵列上方三个区域做图像检查，覆盖上下换排和跨首尾中途反向 |

另行运行 `node tests/render-cost.mjs` 可检查首页的绘制调用、高清贴图上传数量以及静置与微旋时的帧提交。

[本次验收截图](docs/preview.md) 来自 Edge 软件渲染环境。未测量实体手机或独立显卡帧率。博客使用简化远景盒、正交投影、程序化材质和自绘盘面。
