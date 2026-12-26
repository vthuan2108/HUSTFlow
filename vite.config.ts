import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), tailwindcss(), {
    name: 'hustflow-google-api',
    configureServer(server) {
      const env = loadEnv(mode, process.cwd(), ['GOOGLE_', 'FIREBASE_SERVICE_ACCOUNT_JSON']);
      Object.assign(process.env, env);
      server.middlewares.use('/api/google', async (req, res, next) => {
        try {
          const api = await server.ssrLoadModule('/api/google.ts');
          await api.default(req, res);
        } catch (error) { next(error); }
      });
    }
  }],
  server: { port: 3000, host: '0.0.0.0' }
}));
