// Show the real course outline during the transition. Keep the simulation
// scripts in their original classic-script order, including shared globals.
(() => {
  const gate = window.frameElement?.closest('body.enter-lab')
  const scripts = document.getElementById('course-modules').content.querySelectorAll('script[src]')
  function mount() {
    document.documentElement.classList.remove('course-intro')
    for (const source of scripts) {
      const script = document.createElement('script')
      script.async = false
      script.src = source.getAttribute('src')
      document.body.appendChild(script)
    }
  }
  if (!gate) return mount()
  for (const source of scripts) {
    const link = document.createElement('link')
    link.rel = 'preload'
    link.as = 'script'
    link.href = source.getAttribute('src')
    document.head.appendChild(link)
  }
  gate.addEventListener('lab:revealed', mount, { once: true })
})()
