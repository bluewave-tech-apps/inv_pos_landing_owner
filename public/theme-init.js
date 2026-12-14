;(() => {
  try {
    const t = localStorage.getItem('bw-ui-theme')
    const d =
      t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.classList.toggle('dark', Boolean(d))
  } catch {}
})()
