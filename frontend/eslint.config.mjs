import base from '../eslint.config.mjs';
import hooks from 'eslint-plugin-react-hooks';
import next from '@next/eslint-plugin-next';

export default [...base, {
  plugins: { 'react-hooks': hooks, '@next/next': next },
  rules: { ...hooks.configs.recommended.rules, ...next.configs.recommended.rules, ...next.configs['core-web-vitals'].rules },
}];
