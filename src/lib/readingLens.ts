function reduced(){
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function formulaLens(article:HTMLElement,signal:AbortSignal){
  const formulas=article.querySelectorAll<HTMLElement>('.katex-display, .katex:not(.katex-display .katex)')
  if(!formulas.length)return
  const lens=document.createElement('dialog')
  lens.className='formula-lens'
  lens.ariaLabel='公式检视'
  lens.innerHTML='<header>公式检视　/　MATH <button aria-label="缩小公式">−</button><button aria-label="放大公式">＋</button><button>关闭</button></header><div></div>'
  const target=lens.querySelector('div')!
  const [less,more,close]=lens.querySelectorAll('button')
  let size=1
  function resize(by:number){
    size=Math.max(1,Math.min(4,size+by))
    target.style.fontSize=size+'rem'
    less.disabled=size===1;more.disabled=size===4
  }
  less.onclick=()=>resize(-.25)
  more.onclick=()=>resize(.25)
  close.onclick=()=>lens.close()
  document.body.append(lens)
  signal.addEventListener('abort',()=>lens.remove(),{once:true})
  for(const formula of formulas){
    if(formula.closest('a,button'))continue
    formula.tabIndex=0
    formula.title='单击或按 Enter 放大公式'
    formula.setAttribute('aria-haspopup','dialog')
    const show=()=>{
      const copy=formula.cloneNode(true) as HTMLElement
      copy.removeAttribute('tabindex');copy.removeAttribute('title');copy.removeAttribute('aria-haspopup')
      target.replaceChildren(copy)
      resize(2-size)
      lens.showModal()
      target.scrollLeft=target.scrollTop=0
    }
    formula.addEventListener('click',()=>{if(!window.getSelection()?.toString())show()},{signal})
    formula.addEventListener('keydown',e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();show()}
    },{signal})
  }
}

export function archiveStamp(button:HTMLElement,signal:AbortSignal){
  document.querySelector('.archive-receipt')?.remove()
  const box=button.getBoundingClientRect()
  const receipt=document.createElement('a')
  receipt.className='archive-receipt'
  receipt.href='/atlas/#favorites'
  receipt.textContent='已收藏　/　查看档案 ↗'
  const disc=document.createElement('i')
  receipt.append(disc)
  document.body.append(receipt)
  if(!reduced()){
    const end=disc.getBoundingClientRect()
    disc.animate([{transform:'translate('+(box.x-end.x)+'px,'+(box.y-end.y)+'px) scale(1.7)'},{transform:'translate(-28px,-30px) rotate(190deg)'},{transform:'translate(0,0) rotate(360deg)'}],{duration:530,easing:'cubic-bezier(.25,.6,.28,1)'})
  }
  const timer=setTimeout(remove,3100)
  function remove(){
    clearTimeout(timer)
    receipt.remove()
    signal.removeEventListener('abort',remove)
  }
  signal.addEventListener('abort',remove,{once:true})
}
