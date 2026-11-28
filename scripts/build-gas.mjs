import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distGasDir = path.join(rootDir, 'dist-gas');
const assetsDir = path.join(distGasDir, 'assets');
const outIndexPath = path.join(rootDir, 'Index.html');
const partsDir = path.join(rootDir, 'gas-parts');

const FALLBACK_ICON_DATA_URI =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#063B7A"/><stop offset="100%" stop-color="#1685F8"/>' +
      '</linearGradient></defs>' +
      '<rect width="128" height="128" rx="28" fill="url(#g)"/>' +
      '<path d="M24 44c14-8 28-8 40 0v48c-12-8-26-8-40 0V44z" fill="#ffffff" opacity="0.95"/>' +
      '<path d="M104 44c-14-8-28-8-40 0v48c12-8 26-8 40 0V44z" fill="#FFC928" opacity="0.95"/>' +
      '<circle cx="64" cy="28" r="10" fill="#FFC928"/>' +
      '</svg>'
  );

function sanitizeJsForGasTemplate(jsCode) {
  return jsCode
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<\?/g, '\\x3c?');
}

function sanitizeCssForGasTemplate(cssCode) {
  return cssCode
    .replace(/<\/style/gi, '<\\/style')
    .replace(/<\?/g, '\\3c ?');
}

function splitStringSafely(str, maxBytes) {
  const chunks = [];
  let start = 0;
  while (start < str.length) {
    let end = Math.min(str.length, start + maxBytes);
    if (end < str.length) {
      while (end > start && str[end - 1] === '\\') {
        end--;
      }
      const code = str.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) {
        end--;
      }
    }
    chunks.push(str.slice(start, end));
    start = end;
  }
  return chunks;
}

function main() {
  console.log('[GAS Build] Memulai build single-bundle untuk Google Apps Script...');
  execSync('npx vite build --config vite.config.gas.ts', {
    cwd: rootDir,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
  });

  const rawHtmlPath = path.join(distGasDir, 'index.html');
  if (!fs.existsSync(rawHtmlPath)) {
    throw new Error('dist-gas/index.html tidak ditemukan setelah Vite build.');
  }

  let html = fs.readFileSync(rawHtmlPath, 'utf8');

  const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
  const cssFiles = assetFiles.filter((f) => f.endsWith('.css'));
  const jsFiles = assetFiles.filter((f) => f.endsWith('.js'));

  if (jsFiles.length === 0) {
    throw new Error('Bundle JS utama tidak ditemukan di dist-gas/assets.');
  }

  const combinedCss = sanitizeCssForGasTemplate(
    cssFiles.map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8')).join('\n')
  );
  const combinedJs = sanitizeJsForGasTemplate(
    jsFiles.map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8')).join('\n;\n')
  );

  html = html
    .replace(/<link[^>]*rel=["']manifest["'][^>]*>\s*/gi, '')
    .replace(/<link[^>]*rel=["']modulepreload["'][^>]*>\s*/gi, '')
    .replace(/<link[^>]*href=["'][^"']*\/assets\/[^"']+["'][^>]*>\s*/gi, '')
    .replace(/<link[^>]*href=["'][^"']*assets\/[^"']+["'][^>]*>\s*/gi, '')
    .replace(/<script[^>]*src=["'][^"']*assets\/[^"']+["'][^>]*><\/script>\s*/gi, '')
    .replace(/<script[^>]*id=["']vite-plugin-pwa:register-sw["'][^>]*><\/script>\s*/gi, '')
    .replace(/href=["']\/?pwa-icon\.svg["']/gi, () => `href="${FALLBACK_ICON_DATA_URI}"`);

  if (!/<title>.*<\/title>/i.test(html)) {
    html = html.replace('</head>', () => '  <title>SISTA ROMBEL</title>\n  </head>');
  }

  const gasBootScript = '<script type="text/javascript">window.__GAS_WEBAPP_URL__ = "<?= WEBAPP_URL ?>"; window.__GAS_INITIAL_PAGE__ = "<?= typeof INITIAL_PAGE !== \'undefined\' ? INITIAL_PAGE : \'\' ?>";</script>';
  const monolithicHtml = html
    .replace(
      '</head>',
      () => `    <style type="text/css">\n${combinedCss}\n    </style>\n  </head>`
    )
    .replace(
      '</body>',
      () => `    ${gasBootScript}\n    <script type="text/javascript">\n${combinedJs}\n    </script>\n  </body>`
    );

  fs.writeFileSync(outIndexPath, monolithicHtml, 'utf8');

  fs.mkdirSync(partsDir, { recursive: true });
  for (const oldFile of fs.readdirSync(partsDir)) {
    fs.unlinkSync(path.join(partsDir, oldFile));
  }

  const PART_LIMIT = 900 * 1024;
  const jsChunks = splitStringSafely(combinedJs, PART_LIMIT);

  fs.writeFileSync(
    path.join(partsDir, 'CSS.html'),
    `<style type="text/css">\n${combinedCss}\n</style>`,
    'utf8'
  );

  const partFilesMeta = [
    { name: 'CSS.html', gasName: 'CSS', sizeBytes: Buffer.byteLength(combinedCss, 'utf8') },
  ];

  let modularJsIncludesHtml = '';
  if (jsChunks.length === 1) {
    const fileName = 'JS_Part1.html';
    const wrapped = `<script type="text/javascript">\n${jsChunks[0]}\n</script>`;
    fs.writeFileSync(path.join(partsDir, fileName), wrapped, 'utf8');
    partFilesMeta.push({ name: fileName, gasName: 'JS_Part1', sizeBytes: Buffer.byteLength(wrapped, 'utf8') });
    modularJsIncludesHtml = `    <?!= include('JS_Part1'); ?>`;
  } else {
    const partTags = [];
    jsChunks.forEach((chunk, idx) => {
      const gasName = `JS_Part${idx + 1}`;
      const fileName = `${gasName}.html`;
      const wrapped = `<script type="text/plain" id="__gas_part_${idx + 1}">\n${chunk}\n</script>`;
      fs.writeFileSync(path.join(partsDir, fileName), wrapped, 'utf8');
      partFilesMeta.push({ name: fileName, gasName, sizeBytes: Buffer.byteLength(wrapped, 'utf8') });
      partTags.push(`    <?!= include('${gasName}'); ?>`);
    });

    modularJsIncludesHtml = [
      ...partTags,
      `    <script type="text/javascript">`,
      `      (function(){`,
      `        var code = [];`,
      `        for (var i = 1; i <= ${jsChunks.length}; i++) {`,
      `          var el = document.getElementById('__gas_part_' + i);`,
      `          if (el) { code.push(el.textContent || ''); el.parentNode && el.parentNode.removeChild(el); }`,
      `        }`,
      `        var s = document.createElement('script');`,
      `        s.type = 'text/javascript';`,
      `        s.text = code.join('');`,
      `        document.body.appendChild(s);`,
      `      })();`,
      `    </script>`,
    ].join('\n');
  }

  const modularIndexHtml = html
    .replace('</head>', () => `    <?!= include('CSS'); ?>\n  </head>`)
    .replace('</body>', () => `    ${gasBootScript}\n${modularJsIncludesHtml}\n  </body>`);

  fs.writeFileSync(path.join(partsDir, 'Index.html'), modularIndexHtml, 'utf8');

  const manifest = {
    generatedAt: new Date().toISOString(),
    monolithicBytes: fs.statSync(outIndexPath).size,
    cssBytes: Buffer.byteLength(combinedCss, 'utf8'),
    jsBytes: Buffer.byteLength(combinedJs, 'utf8'),
    jsPartCount: jsChunks.length,
    parts: [{ name: 'Index.html', gasName: 'Index', sizeBytes: Buffer.byteLength(modularIndexHtml, 'utf8') }, ...partFilesMeta],
  };
  fs.writeFileSync(path.join(partsDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  fs.rmSync(distGasDir, { recursive: true, force: true });

  console.log(`[GAS Build] Selesai!`);
  console.log(`  - Index.html (Tunggal): ${(manifest.monolithicBytes / 1024 / 1024).toFixed(2)} MB -> ${outIndexPath}`);
  console.log(`  - Modular parts (${manifest.parts.length} file): ${partsDir}`);
}

main();
