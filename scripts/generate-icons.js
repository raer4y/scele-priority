const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

async function main() {
  const rootDir = path.resolve(__dirname, '..');
  const svgPath = path.join(rootDir, 'logo.svg');
  const rawSvg = fs.readFileSync(svgPath, 'utf8');

  // 1. Keep the pure original full-rectangle SVG for the files
  fs.writeFileSync(path.join(rootDir, 'public', 'logo.svg'), rawSvg);
  fs.writeFileSync(path.join(rootDir, 'src', 'app', 'icon.svg'), rawSvg);

  const buffer = Buffer.from(rawSvg);

  // 2. Generate full-bleed edge-to-edge rectangular PNGs (background: #071930, NO transparency in corners)
  const bg = '#071930';

  // 512x512 Square Icons (full bleed)
  await sharp(buffer)
    .resize(512, 512, { fit: 'contain', background: bg })
    .flatten({ background: bg })
    .png()
    .toFile(path.join(rootDir, 'public', 'icon.png'));

  await sharp(buffer)
    .resize(512, 512, { fit: 'contain', background: bg })
    .flatten({ background: bg })
    .png()
    .toFile(path.join(rootDir, 'public', 'logo.png'));

  await sharp(buffer)
    .resize(512, 512, { fit: 'contain', background: bg })
    .flatten({ background: bg })
    .png()
    .toFile(path.join(rootDir, 'src', 'app', 'icon.png'));

  // 180x180 Apple Touch Icons (Apple HIG requires full rectangle with no transparency)
  await sharp(buffer)
    .resize(180, 180, { fit: 'contain', background: bg })
    .flatten({ background: bg })
    .png()
    .toFile(path.join(rootDir, 'public', 'apple-icon.png'));

  await sharp(buffer)
    .resize(180, 180, { fit: 'contain', background: bg })
    .flatten({ background: bg })
    .png()
    .toFile(path.join(rootDir, 'src', 'app', 'apple-icon.png'));

  // 1200x630 OpenGraph / Twitter Card preview banner (full rectangle)
  const owlResized = await sharp(buffer)
    .resize(500, 460, { fit: 'contain', background: bg })
    .toBuffer();

  await sharp({
    create: {
      width: 1200,
      height: 630,
      channels: 4,
      background: bg,
    },
  })
    .composite([
      {
        input: owlResized,
        top: 85,
        left: 350,
      },
    ])
    .png()
    .toFile(path.join(rootDir, 'public', 'og.png'));

  fs.copyFileSync(path.join(rootDir, 'public', 'og.png'), path.join(rootDir, 'src', 'app', 'opengraph-image.png'));

  console.log('Successfully generated full-rectangle icons and OG preview image!');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
