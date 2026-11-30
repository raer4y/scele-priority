const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

async function main() {
  const rootDir = path.resolve(__dirname, '..');
  const svgPath = path.join(rootDir, 'logo.svg');
  const rawSvg = fs.readFileSync(svgPath, 'utf8');

  // Extract the inner paths of logo.svg (removing the outer svg tags and rect)
  const innerPaths = rawSvg
    .replace(/<svg[^>]*>/, '')
    .replace('</svg>', '')
    .replace('<rect width="1000" height="920" fill="#071930" />', '');

  // 1200x630 Beautiful Landscape OpenGraph Banner
  const ogSvg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">
  <defs>
    <!-- Background Gradient -->
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#051325" />
      <stop offset="50%" stop-color="#071930" />
      <stop offset="100%" stop-color="#0b2444" />
    </linearGradient>

    <!-- Ambient Glow behind icon -->
    <radialGradient id="ambientGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#156589" stop-opacity="0.45" />
      <stop offset="70%" stop-color="#071930" stop-opacity="0.1" />
      <stop offset="100%" stop-color="#071930" stop-opacity="0" />
    </radialGradient>

    <!-- Subtle Blue Accent Gradient for Title -->
    <linearGradient id="textGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="100%" stop-color="#b5d2e0" />
    </linearGradient>

    <!-- App Icon Squircle Clip -->
    <clipPath id="appIconClip">
      <rect width="210" height="210" rx="46" ry="46" />
    </clipPath>
  </defs>

  <!-- Base Canvas Background -->
  <rect width="1200" height="630" fill="url(#bgGrad)" />

  <!-- Ambient Glow Behind Icon -->
  <circle cx="255" cy="315" r="280" fill="url(#ambientGlow)" />

  <!-- Decorative Top-Right Subtle Watermark/Pattern -->
  <g opacity="0.04" stroke="#ffffff" stroke-width="1.5" fill="none">
    <circle cx="1150" cy="50" r="160" />
    <circle cx="1150" cy="50" r="280" />
    <circle cx="1150" cy="50" r="400" />
  </g>

  <!-- Content Container (Centered Vertically) -->
  <g transform="translate(110, 0)">
    <!-- 1. Left: Sleek App Icon Card (210x210) -->
    <g transform="translate(0, 210)">
      <!-- Soft Shadow -->
      <rect x="0" y="8" width="210" height="210" rx="46" ry="46" fill="#000000" opacity="0.4" />
      
      <!-- Icon Content Clipped -->
      <g clip-path="url(#appIconClip)">
        <rect width="210" height="210" fill="#071930" />
        <!-- Scaled Owl to fill squircle edge-to-edge -->
        <g transform="scale(0.228) translate(0, 0)">
          ${innerPaths}
        </g>
      </g>

      <!-- Glass Outline Border -->
      <rect width="210" height="210" rx="46" ry="46" fill="none" stroke="rgba(255, 255, 255, 0.16)" stroke-width="2" />
    </g>

    <!-- 2. Right: Typography & Highlights -->
    <g transform="translate(265, 0)">
      <!-- Top Pill Badge -->
      <g transform="translate(0, 182)">
        <rect width="215" height="34" rx="17" fill="rgba(21, 101, 137, 0.35)" stroke="rgba(104, 157, 182, 0.4)" stroke-width="1" />
        <text x="107" y="22" fill="#b5d2e0" font-size="13" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-weight="600" text-anchor="middle" letter-spacing="0.5">
          ✦ FASILKOM UI • ACADEMIC
        </text>
      </g>

      <!-- Main Title -->
      <text x="0" y="278" fill="url(#textGrad)" font-size="62" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-weight="800" letter-spacing="-1.5">
        SCELE Priority
      </text>

      <!-- Subtitle -->
      <text x="0" y="324" fill="#94a3b8" font-size="24" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-weight="500" letter-spacing="-0.3">
        Task Prioritizer &amp; Grade Viewer for Moodle
      </text>

      <!-- Feature Highlights Row -->
      <g transform="translate(0, 366)">
        <!-- Pill 1: Smart Priority -->
        <g transform="translate(0, 0)">
          <rect width="180" height="38" rx="10" fill="rgba(255, 255, 255, 0.06)" stroke="rgba(255, 255, 255, 0.1)" stroke-width="1" />
          <text x="90" y="24" fill="#f8fafc" font-size="14" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-weight="500" text-anchor="middle">
            ⚡ Smart Urgency
          </text>
        </g>

        <!-- Pill 2: Instant Grades -->
        <g transform="translate(192, 0)">
          <rect width="180" height="38" rx="10" fill="rgba(255, 255, 255, 0.06)" stroke="rgba(255, 255, 255, 0.1)" stroke-width="1" />
          <text x="90" y="24" fill="#f8fafc" font-size="14" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-weight="500" text-anchor="middle">
            📊 Grade Reports
          </text>
        </g>

        <!-- Pill 3: Calendar Sync -->
        <g transform="translate(384, 0)">
          <rect width="180" height="38" rx="10" fill="rgba(255, 255, 255, 0.06)" stroke="rgba(255, 255, 255, 0.1)" stroke-width="1" />
          <text x="90" y="24" fill="#f8fafc" font-size="14" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-weight="500" text-anchor="middle">
            📅 iCal Sync Feed
          </text>
        </g>
      </g>
    </g>
  </g>

  <!-- Bottom Subtle Line Accent -->
  <rect x="0" y="626" width="1200" height="4" fill="#156589" opacity="0.6" />
</svg>
`;

  // Render to PNG
  await sharp(Buffer.from(ogSvg))
    .png({ quality: 95 })
    .toFile(path.join(rootDir, 'public', 'og.png'));

  fs.copyFileSync(
    path.join(rootDir, 'public', 'og.png'),
    path.join(rootDir, 'src', 'app', 'opengraph-image.png')
  );

  console.log('Successfully generated landscape OpenGraph banner!');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
