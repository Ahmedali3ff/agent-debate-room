import { defineConfig } from 'vite';

// base './' makes the build work from any path, e.g. https://USER.github.io/agent-debate-room/
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 6000 } });
