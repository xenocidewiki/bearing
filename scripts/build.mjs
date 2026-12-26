import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { build, context } from 'esbuild';
import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';

// Only scan explicit component sources, never the workspace or private JSON.
const tailwind = {
  name: 'component-tailwind',
  setup(builder) {
    builder.onLoad({ filter: /\/(?:roadmap|surface)\.css$/ }, async ({ path }) => {
      const watchFiles = [path];
      const compiler = await compile(await readFile(path, 'utf8'), {
        base: dirname(path), from: path, shouldRewriteUrls: true,
        onDependency: file => watchFiles.push(file),
      });
      const scanner = new Scanner({ sources: compiler.sources });
      const contents = compiler.build(scanner.scan());
      return { contents, loader: 'css', resolveDir: dirname(path), watchFiles: watchFiles.concat(scanner.files) };
    });
  },
};

const serve = process.argv.includes('--serve');
const options = {
  bundle: true, target: 'es2022', loader: { '.woff2': 'file' }, minify: !serve, plugins: [tailwind],
};

async function copy(source, destination, names) {
  await mkdir(destination, { recursive: true });
  await Promise.all(names.map(name => copyFile(join(source, name), join(destination, name))));
}

async function bearing() {
  const outdir = 'dist/bearing';
  const doom = 'bearing/worlds/doom';
  await Promise.all([
    build({ ...options, entryPoints: { bearing: 'bearing/main.ts' }, outdir }),
    build({ ...options, entryPoints: ['bearing/surface.css'], outfile: `${outdir}/bearing.css`, assetNames: 'fonts/[name]' }),
    copy('bearing', outdir, ['index.html']),
    copy('common/models', outdir, ['tasks.schema.json']),
    copy('common/fonts', `${outdir}/fonts`, ['geist-OFL.txt', 'jetbrains-mono-OFL.txt', 'pixelify-sans-OFL.txt']),
    copy(doom, outdir, ['arcade.js']),
    // Keep the worker's corresponding source and notices with the offline build.
    copy(`${doom}/engine`, `${outdir}/engine`, [
      'build.mjs', 'worker.ts', 'tsconfig.json', 'doomgeneric-src.tar.gz', 'COPYING', 'THIRD-PARTY.txt',
    ]),
  ]);
}

async function roadmap() {
  const site = serve ? 'dist/preview' : 'dist/roadmap';
  const bundle = { ...options, entryPoints: { roadmap: 'roadmap/main.ts' }, outdir: `${site}/build` };
  await copy('roadmap', site, ['index.html']);
  if (!serve) return build(bundle);

  // Never serve the source tree, the installed app, or other local studies.
  if (existsSync('local/preview/compare.html')) await copy('local/preview', site, ['compare.html', 'compare.css']);
  const preview = await context(bundle);
  await preview.serve({ host: '127.0.0.1', port: 4174, servedir: site });
  console.log('Roadmap: http://127.0.0.1:4174/');
}

await Promise.all([roadmap(), !serve && !process.argv.includes('--roadmap') && bearing()]);
