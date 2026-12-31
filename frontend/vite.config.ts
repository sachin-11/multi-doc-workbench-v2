import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const proxy = {
  // Same-origin in the browser, so the backend needs no CORS setup.
  "/api": process.env.BACKEND_URL ?? "http://127.0.0.1:3000",
};

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
});
