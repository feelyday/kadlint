import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/cli.ts', 'src/mcp.ts'],
  format: ['esm'],
  target: 'node18',
  platform: 'node',
  dts: true,
  clean: true,
  splitting: false,
  sourcemap: false,
});
