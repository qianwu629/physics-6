/** 库构建配置:把 src/index.ts(力学引擎 + 各独立子系统)打成单文件 ESM 包(类型声明由 tsc 单独产出) */
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/index.ts',
      formats: ['es'],
      fileName: () => 'index.js',
    },
    outDir: 'dist-lib',
    emptyOutDir: true,
    sourcemap: true,
  },
});
