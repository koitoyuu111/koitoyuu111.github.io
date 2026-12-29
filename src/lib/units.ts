export const projects:Record<string,string>={
 '2026-foc-4310-bldc':'motor','2026-dianti-h':'balance','2026-dianti-d':'gimbal',
 '2026-mspm0g3507-robot':'rover','2025-gks-robot':'arm','bluetooth-controller':'pad',foc:'motor'
}
export const units:Record<string,[string,string,string]>={
 reader:['光学读取器','OPTICAL DRIVE','阅读进度控制光头位置'],
 motor:['4310 外转子','24S / 28P','转子每转一圈，电角度变化 14 周'],
 pcb:['驱动板','POWER BOARD','点选器件组，探针移动到对应区域'],
 balance:['滚球平衡车','TUBE / 250 mm','左右移动指针，改变直管的倾角'],
 gimbal:['双轴云台','VISION / K230','移动指针，镜头跟随目标'],
 rover:['差速小车','MSPM0G3507','左右移动指针，观察两侧轮速差'],
 arm:['机械臂','PICK & PLACE','移动指针定位，按住闭合夹爪'],
 pad:['蓝牙手柄','BLE CONTROL','移动指针拨动摇杆，按住测试按键']
}
