import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.dirname(new URL(import.meta.url).pathname);
const distDir = path.join(root, 'dist');
const assetsDir = path.join(distDir, 'assets');
const publicDir = path.join(root, 'public');
fs.mkdirSync(assetsDir, { recursive: true });
if (fs.existsSync(publicDir)) {
  fs.cpSync(publicDir, distDir, { recursive: true });
}

const esbuildBin = path.join(root, 'node_modules', '.bin', 'esbuild');
execFileSync(
  esbuildBin,
  [
    path.join(root, 'src', 'main.tsx'),
    '--bundle',
    '--minify',
    '--sourcemap',
    '--format=esm',
    '--target=es2022',
    `--outdir=${assetsDir}`,
  ],
  { stdio: 'inherit' }
);

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Smoz Studio — Multi-Color Pattern & Halftone 3D Studio</title>
    <link rel="stylesheet" href="./assets/main.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./assets/main.js"></script>
  </body>
</html>
`;
fs.writeFileSync(path.join(distDir, 'index.html'), html, 'utf8');
fs.writeFileSync(path.join(distDir, '.nojekyll'), '', 'utf8');
console.log('Built production bundle to dist/');
