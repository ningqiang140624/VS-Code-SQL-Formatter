const esbuild = require('esbuild');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

async function main() {
  const ctx = await esbuild.context({
    entryPoints: ['src/extension.ts'],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    outfile: 'dist/extension.js',
    external: ['vscode'],
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    legalComments: 'eof',
    logLevel: 'warning',
    metafile: true,
  });
  if (watch) {
    await ctx.watch();
    console.log('[esbuild] watching...');
  } else {
    const result = await ctx.rebuild();
    await ctx.dispose();
    const out = Object.values(result.metafile.outputs)[0];
    if (out) {
      console.log(`[esbuild] dist/extension.js ${(out.bytes / 1024).toFixed(1)} KB (${production ? 'production' : 'development'})`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
