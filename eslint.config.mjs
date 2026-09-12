import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      '@next/next/no-img-element': 'off',
      // Die Regel zielt auf pages/_document; im App Router ist der
      // Stylesheet-Link im Root-Layout der vorgesehene Weg.
      '@next/next/no-page-custom-font': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  // next-env.d.ts wird von Next generiert und nutzt absichtlich Triple-Slash.
  { ignores: ['.next/**', 'node_modules/**', 'worker/**', 'coverage/**', 'next-env.d.ts'] },
];

export default config;
