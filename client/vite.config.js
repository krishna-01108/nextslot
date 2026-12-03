export default {
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/start": "http://localhost:7860",
      "/sessions": "http://localhost:7860",
    },
  },
};