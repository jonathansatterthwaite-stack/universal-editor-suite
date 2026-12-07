import { defineConfig } from 'vite';
import solid from '@solidjs/vite-plugin';

export default defineConfig({
  plugins: [solid()],
  // Tauri's window loads this exact URL (src-tauri/tauri.conf.json → build.devUrl), so the host and port are fixed.
  server: { host: '127.0.0.1', port: 5173, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  // Keep Rust compiler errors visible when run by `tauri dev`.
  clearScreen: false,
});
