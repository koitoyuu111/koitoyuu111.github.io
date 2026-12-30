// One queue for near-viewport lesson setup and math. No canvas context is
// allocated for an exercise until its panel approaches the scrolling area.
(function () {
  'use strict'
  const raf = window.requestAnimationFrame.bind(window)
  const waiting = new Map(), ready = new Set()
  let scheduled = false
  const observer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting) ready.add(e.target)
      else ready.delete(e.target)
    }
    schedule()
  }, {rootMargin:'420px 0px'}) : null
  function schedule() {
    if (!scheduled && ready.size && !document.hidden) {
      scheduled = true
      raf(run)
    }
  }
  function execute(target) {
    const task = waiting.get(target)
    if (!task) return
    for (const el of task.targets) {
      observer?.unobserve(el)
      ready.delete(el)
      waiting.delete(el)
    }
    try { task.init() } catch (err) { console.error('Course panel', target, err) }
  }
  function run() {
    scheduled = false
    if (document.hidden) return
    const end = performance.now() + 6
    for (const el of ready) {
      ready.delete(el)
      execute(el)
      if (performance.now() >= end) break
    }
    schedule()
  }
  function defer(targets, init) {
    if (!targets.length) return init()
    const task = {targets,init}
    for (const el of targets) {
      waiting.set(el, task)
      if (observer) observer.observe(el)
      else ready.add(el)
    }
    schedule()
  }
  window.deferLesson = (ids, init) => defer([].concat(ids).map(id => document.getElementById(id)).filter(Boolean), init)
  document.addEventListener('visibilitychange', schedule)
  window.addEventListener('beforeprint', () => {
    for (const el of waiting.keys()) execute(el)
  })

  // Keep course simulation at 30 Hz. Newly queued or deferred callbacks
  // belong to the next frame, even when a callback cancels another one.
  const frames = new Map()
  let running = false, last = -Infinity, seq = 0
  function wake() {
    if (!running && frames.size && !document.hidden) {
      running = true
      raf(flush)
    }
  }
  function flush(t) {
    if (!document.hidden && t - last >= 1000/30 - 1) {
      last = t
      const stop = seq, end = performance.now() + 8
      for (const [id,cb] of frames) {
        if (id > stop) break
        frames.delete(id)
        try { cb(t) } catch (err) { console.error(err) }
        if (performance.now() >= end) break
      }
    }
    running = false
    wake()
  }
  window.requestAnimationFrame = cb => { frames.set(++seq, cb); wake(); return seq }
  window.cancelAnimationFrame = id => frames.delete(id)
  document.addEventListener('visibilitychange', wake)
  let initialized = false
  window.__initLazyKatex = function () {
    if (initialized || typeof window.renderMathInElement !== 'function') return
    initialized = true
    const opts = {delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false}],throwOnError:false}
    function render(el) {
      if (!el.textContent.includes('$')) return
      // Split large containers at block boundaries, keeping inline math intact.
      if (el.children.length > 2 && el.textContent.length > 600 &&
          !Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.includes('$'))) {
        for (const child of el.children) render(child)
        return
      }
      defer([el], () => {
        window.renderMathInElement(el, opts)
        el.dataset.katexDone = '1'
      })
    }
    for (const section of document.querySelectorAll('section.chapter')) render(section)
  }
  window.__initLazyKatex()
})()
