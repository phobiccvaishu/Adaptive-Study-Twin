/**
 * Renders build/icon.png (1024x1024) from an SVG, using Electron itself.
 *   npx electron scripts/makeIcon.cjs
 * The look matches the in-app logo: a serif "S" on the deep-green accent.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect x="100" y="100" width="824" height="824" rx="188" fill="#1e5e4a"/>
  <rect x="100" y="100" width="824" height="824" rx="188" fill="none" stroke="#174b3b" stroke-width="6"/>
  <text x="512" y="535" text-anchor="middle" dominant-baseline="central"
        font-family="Georgia, 'DejaVu Serif', 'Times New Roman', serif" font-weight="700" font-size="600" fill="#faf9f6">S</text>
  <rect x="380" y="790" width="264" height="14" rx="7" fill="#74be9e"/>
</svg>`;

app.whenReady().then(async () => {
  // Draw on a 1024x1024 canvas in the page, so the result does not depend on window or screen size.
  const win = new BrowserWindow({ width: 400, height: 300, show: false });
  await win.loadURL('data:text/html,<html><body></body></html>');
  const dataUrl = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
      c.getContext('2d').drawImage(img, 0, 0, 1024, 1024);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(${JSON.stringify(SVG)});
  })`);
  const out = path.join(__dirname, '..', 'build', 'icon.png');
  fs.writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log('wrote', out);
  app.quit();
});
