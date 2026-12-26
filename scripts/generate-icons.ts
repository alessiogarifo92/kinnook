// Renders public/icons/icon.svg to the PNG sizes of the manifest and iOS. Run `npm run icons` after editing the SVG.
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const dir = `${import.meta.dirname}/../public/icons`
const svg = readFileSync(`${dir}/icon.svg`, 'utf8')

// Android masks the maskable icon and iOS rounds its own, so those two stay square.
const icons = [
  { file: 'icon-192.png', size: 192, radius: '22%' },
  { file: 'icon-512.png', size: 512, radius: '22%' },
  { file: 'icon-maskable-512.png', size: 512, radius: '0' },
  { file: 'apple-touch-icon.png', size: 180, radius: '0' },
]

const browser = await chromium.launch()
const page = await browser.newPage()
for (const { file, size, radius } of icons) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:100vw;height:100vh;border-radius:${radius}}</style>${svg}`,
  )
  await page.screenshot({ path: `${dir}/${file}`, omitBackground: true })
}
await browser.close()
