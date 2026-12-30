// Articles retain their primary mark even when they also match another rack.
const projects:Record<string,string>={
 '2026-dianti-h':'rhodes','2026-dianti-d':'rhodes',
 '2026-mspm0g3507-robot':'blacksteel','bluetooth-controller':'blacksteel',
 '2025-gks-robot':'endfield'
}
const rows:Record<string,string>={0:'rhodes',1:'blacksteel',2:'endfield',3:'rhine',4:'penguin',liked:'penguin'}
export const sealFor=(slug:string)=>'/insignia/'+(projects[slug]??'rhine')+'.png'
export const rowSeal=(id:string)=>'/insignia/'+(rows[id]??'rhine')+'.png'
