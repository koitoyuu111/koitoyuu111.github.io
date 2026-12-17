# koitoyuu 实机预览

[打开光盘博客](http://127.0.0.1:4321/) · [打开示例文章](http://127.0.0.1:4321/posts/2026-dianti-h/)

以下为 Edge 无头浏览器实际运行页面，桌面 1440 × 900，移动视口 390 × 844。

## 首页渲染对照

在同一 1280 × 800 视口下，对改动前后的光盘博客分别记录初始画面，再切换到玻璃主题。统计每帧画布的 WebGL 绘制调用和提交的三角形，实例批次按实际实例数计入三角形数量。调用数量反映绘制工作量，无法直接推算硬件帧率。

| 项目 | 原光盘博客 | 优化后 |
| --- | ---: | ---: |
| 纸壳绘制调用 | 45 | 9 |
| 玻璃绘制调用 | 121 | 13 |
| 纸壳三角形 | 24,284 | 12,524 |
| 玻璃三角形 | 45,432 | 7,316 |
| 首次切到玻璃时累计上传的 1024 × 1024 盘面 | 7 | 1 |

## 实体纸壳

![光盘阵列](screens/rack.png)

![抽盘与文章](screens/paper.png)

## 孤星玻璃

![玻璃阵列](screens/glass.png)

![玻璃检视](screens/detail.png)

## 专栏、阅读与检索

![专栏俯视](screens/axis.png)

![全宽阅读](screens/wide.png)

![搜索](screens/search.png)

![终端抽屉](screens/drawer.png)

## 作品和专题

![作品](screens/works.png)

![FOC 交互学习站](screens/foc.png)

## 手机

![手机光盘检视](screens/mobile.png)
![手机文章](screens/mobile-post.png)
![手机目录](screens/mobile-toc.png)
