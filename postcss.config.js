
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

let tailwindPlugin = 'tailwindcss';
try {
  require.resolve('@tailwindcss/postcss');
  tailwindPlugin = '@tailwindcss/postcss';
} catch (e) {
  tailwindPlugin = 'tailwindcss';
}

export default {
  plugins: {
    [tailwindPlugin]: {},
    autoprefixer: {},
  },
};

