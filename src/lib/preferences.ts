// Some embedded browsers throw even when looking up window.sessionStorage.
// After a failed write the in-memory value wins over a stale persisted one.
function safeStore(name:'localStorage'|'sessionStorage'){
 const values=new Map<string,string|null>()
 let blocked=false
 return {
  getItem(key:string){
   if(!blocked)try{
    const value=window[name].getItem(key)
    values.set(key,value)
    return value
   }catch{blocked=true}
   return values.get(key)??null
  },
  setItem(key:string,value:string){
   values.set(key,value)
   if(!blocked)try{window[name].setItem(key,value)}catch{blocked=true}
  },
  removeItem(key:string){
   values.set(key,null)
   if(!blocked)try{window[name].removeItem(key)}catch{blocked=true}
  }
 }
}
export const session=safeStore('sessionStorage')
export const preferences=safeStore('localStorage')
export const grades=['自动','高画质','均衡','节能']
export function grade(){
 const value=Number(preferences.getItem('rhine-quality'))
 return Number.isInteger(value)&&grades[value]?value:0
}
