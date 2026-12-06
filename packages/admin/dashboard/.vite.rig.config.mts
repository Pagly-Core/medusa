// Scratch: the delivery rig's dashboard on :9973, proxying the API to :9972. Delete after use.
import inject from "@medusajs/admin-vite-plugin"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
const api = { target: "http://localhost:9972", changeOrigin: false }
export default defineConfig({
  plugins: [react(), inject({ sources: [] })],
  define: {
    __BASE__: JSON.stringify("/"),
    __BACKEND_URL__: JSON.stringify("http://localhost:9973"),
    __STOREFRONT_URL__: JSON.stringify("http://localhost:8972"),
    __AUTH_TYPE__: JSON.stringify("session"),
    __JWT_TOKEN_STORAGE_KEY__: JSON.stringify("medusa_auth_token"),
  },
  server: { port: 9973, strictPort: true, open: false, proxy: { "/admin": api, "/auth": api, "/static": api } },
})
