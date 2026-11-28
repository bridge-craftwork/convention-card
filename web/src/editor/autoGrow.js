// A textarea as tall as its text: a one-line value wraps as it is typed
// instead of scrolling out of sight in a short box (Rick, 2026-11-28: the
// card takes more than the box shows, set smaller or moved to another line).
const fit = el => {
  if (!el?.style) return
  el.style.height = 'auto'
  const border = el.offsetHeight - el.clientHeight
  el.style.height = `${el.scrollHeight + border}px`
}

export const vAutoGrow = {
  mounted(el) {
    el.__autoGrow = () => fit(el)
    el.addEventListener('input', el.__autoGrow)
    el.addEventListener('focus', el.__autoGrow)
    fit(el)
    // Laid out after mounting (a tab or panel opening): measure again
    requestAnimationFrame(() => fit(el))
  },
  updated: el => fit(el),
  beforeUnmount(el) {
    el.removeEventListener('input', el.__autoGrow)
    el.removeEventListener('focus', el.__autoGrow)
  },
}
