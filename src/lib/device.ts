/** Whether the app runs from its own icon instead of a browser tab. */
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches

/** iPhone or iPad. An iPad says it is a Mac, but no Mac has a touch screen. */
export const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
