import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 3066,
  },
  resolve: {
    tsconfigPaths: true,
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-router",
      "@tanstack/react-query",
      "@tanstack/react-table",
      "date-fns",
      "date-fns/locale",
      "framer-motion",
      "lucide-react",
      "radix-ui",
      "react-hook-form",
      "@hookform/resolvers/zod",
      "sonner",
      "zod",
      "zustand",
    ],
    exclude: [
      "pdf-lib",
      "@pdf-lib/fontkit",
      "arabic-persian-reshaper",
      "bidi-js",
    ],
  },
  plugins: [tailwindcss(), tanstackStart(), nitro(), viteReact()],
});
