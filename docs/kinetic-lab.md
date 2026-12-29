# 机械展台

## 在站内查看

- 首页用鼠标停在盘脊上，观察夹爪定位。用检索框搜索 4310，再把焦点移到对应文章，观察后方阵列。
- 作品集里的「3D 检视」打开项目模型。项目文章左侧也提供入口，桌面端可以一边阅读一边操作。
- 拖动模型旋转，点击部件或按 Enter 轮换选中部件。方向键可调整视角，Esc 关闭面板。
- 打开光学读取器后，滚动正文会改变光头的位置。手机全屏面板通过进度滑杆同步正文。

模型以文章内容为基础。电机采用 24 槽、28 极，演示中电角度按机械角度的 14 倍计算。结构、波形、运动和材质均为可视化示意，不能用作加工图或实测性能数据。

## 更新模型

用 Node 和 Sculta 在项目根目录运行下列命令。普通站点构建直接引用已生成的 public/lab 文件。

~~~powershell
node tools/lab-pack.mjs
node tools/lab-pack.mjs C:/sculta/sculta.exe motor
~~~

第一条生成全套资源，第二条只更新电机。每个批次对应一个独立运动的部件组。导出器会读取 Sculta 的节点变换，合并共用几何的实例，并校验索引范围。src/lib/labMesh.ts 加载二进制顶点和索引，src/lib/instruments.ts 设置关节、投影、光照和交互。文章映射在 src/lib/units.ts 中。

## 验证

先运行 pnpm type-check 和 pnpm build，再用 pnpm preview --host 127.0.0.1 --port 4322 启动预览。另开 PowerShell 执行以下检查。

~~~powershell
$env:ARCHIVE_URL='http://127.0.0.1:4322'
node tests/lab.mjs
node tests/render-cost.mjs
node tests/standby.mjs
~~~

浏览器测试使用 Edge 和 SwiftShader，截图默认写入 .tmp。渲染检查关注绘制次数、贴图上传和停帧行为，实际帧率取决于用户设备。
