import {readFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {build, context} from 'esbuild';
import {compile} from '@tailwindcss/node';
import {Scanner} from '@tailwindcss/oxide';

// The same in-process compiler serves live previews and builds local assets.
// Only scan explicit component sources; never scan workspace or private JSON.
const tailwind = {
  name: 'component-tailwind',
  setup(builder) {
    builder.onLoad({filter: /\/(?:roadmap|surface)\.css$/}, async ({path}) => {
      const watchFiles = [path];
      const compiler = await compile(await readFile(path, 'utf8'), {
        base: dirname(path), from: path, shouldRewriteUrls: true,
        onDependency: file => watchFiles.push(file),
      });
      const scanner = new Scanner({sources: compiler.sources});
      const contents = compiler.build(scanner.scan());
      return {contents, loader: 'css', resolveDir: dirname(path), watchFiles: watchFiles.concat(scanner.files)};
    });
  },
};
const serve = process.argv.includes('--serve');
const site = import.meta.dirname;
const options = {
  entryPoints: [join(site, '../src/preview/roadmap.ts')], outdir: join(site, 'build'),
  plugins: [tailwind], bundle: true, target: 'es2022', loader: {'.woff2':'file'}, minify: !serve,
};
if (serve) {
  const preview = await context(options);
  await preview.serve({host:'127.0.0.1', port:4174, servedir:site});
  console.log('Roadmap · http://127.0.0.1:4174/');
} else await Promise.all([
  build(options),
  build({
    entryPoints: [join(site, '../src/surface.css')], outfile: join(site, '../bearing.css'),
    plugins: [tailwind], bundle: true, external: ['*.woff2'], target: 'es2022', minify: true,
  }),
]);
