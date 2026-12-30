import {getCollection} from 'astro:content'

const specs:Record<string,string[]> = {
 '2026-dianti-h':['RL-2026-H','orbit','#27323a','电赛 H 题','移动滚球平衡车','2026 全国大学生电子设计竞赛','STM32F407  /  MaixCam2  /  DM4310'],
 '2026-foc-4310-bldc':['RL-2026-FOC','foc','#4c366b','4310 FOC 驱动','24V 4310 FOC 驱动系统','STSPIN32G4 · Koitoyuu Scope 3.1','STSPIN32G4  /  MT6835  /  SMO  /  Rust'],
 '2026-mspm0g3507-robot':['RL-2026-M0','pcb','#85352b','MSPM0G3507','双轮差速机器人','TI 平台移植与自制 PCB','MSPM0G3507  /  TwoSunday  /  PID'],
 '2026-dianti-d':['RL-2026-D','reticle','#354971','电赛 D 题','云台视觉追踪','2026 电赛校赛 · 圆弧协同控制','STM32F407  /  K230  /  CAN'],
 '2025-gks-robot':['RL-2025-GKS','hex','#795a2c','广东工科赛','排爆机器人系统','2025 广东工科赛','STM32F407  /  K230  /  AI 视觉'],
 'bluetooth-controller':['RL-2026-BT','signal','#31574c','蓝牙手柄','STM32 蓝牙手柄','自定义协议与无线通信','STM32F103  /  ADC  /  DMA'],
 foc:['RL-FOC-LAB','foc','#44395c','电机控制实验室','电机驱动与控制实验室','无刷电机原理与磁场定向控制','BLDC  /  PMSM  /  FOC  /  SVPWM'],
 'about-me':['RL-000-ME','seal','#413737','こいとゆう','关于我','好きこそものの上手なれ','嵌入式  /  机器视觉  /  个人档案']
}
export const getCode=(slug:string)=>specs[slug]?.[0]??'RL-'+Array.from(slug).reduce((s,c)=>Math.imul(s,31)+c.charCodeAt(0)|0,609).toString(36).replace('-','').toUpperCase()
const rules=[['FOC|电机','foc'],['PID|控制','orbit'],['视觉|K230','reticle'],['PCB|硬件','pcb'],['机器人','hex'],['通信|蓝牙','signal']]
export async function library(){
 const posts=(await getCollection('posts',({data})=>!data.draft)).sort((a,b)=>b.data.published.getTime()-a.data.published.getTime())
 const records=posts.map(({slug,data,body})=>{
   const spec=specs[slug], tags=data.tags??[]
   const custom=data as typeof data & {archiveCode?:string;discMotif?:string;spineColor?:string}
   return {slug,href:'/posts/'+slug+'/',title:data.title,revision:(data.updated??data.published).toISOString().slice(0,10),date:data.published.toISOString().slice(0,10),tags,
    label:spec?.[3]??data.title.slice(0,12),name:spec?.[4]??data.title,sub:spec?.[5]??data.category??'技术笔记',
    code:custom.archiveCode||getCode(slug),color:custom.spineColor||spec?.[2]||'#33444a',
    motif:custom.discMotif||spec?.[1]||rules.find(([p])=>new RegExp(p,'i').test(tags.join()))?.[1]||'seal',
    tech:spec?.[6]??tags.slice(0,3).join('  /  '),description:data.description||'',size:(body||'').replace(/\s/g,'').length}
 })
 const [code,motif,color,label,name,sub,tech]=specs.foc
 records.push({slug:'foc',href:'/foc/',title:name,name,revision:'2026-08-01',date:'2026-08-01',tags:['FOC','电机','BLDC','PMSM','磁场定向控制'],code,motif,color,label,sub,tech,description:'从六步换相与旋转磁场，到矢量控制、参数辨识和无位置传感器控制。含交互课程、波形分析与同步回放。',size:0})
 const order=Object.keys(specs)
 return records.sort((a,b)=>order.indexOf(a.slug)-order.indexOf(b.slug))
}
export type RecordInfo=Awaited<ReturnType<typeof library>>[number]
export const axes=[
 ['电赛系列','ELECTRONICS DESIGN','电赛|MSPM0'],
 ['嵌入式硬件与自制 PCB','HARDWARE','PCB|蓝牙'],
 ['机器视觉与自主机器人','MACHINE VISION','视觉|MaixCam|YOLO'],
 ['电机驱动与控制','ELECTRIC DRIVES','FOC|BLDC|PMSM'],
 ['硬件实拍影像库','PHOTOGRAPHY','']
]
