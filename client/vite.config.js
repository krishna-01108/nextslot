const proxy = {
  "/start": "http://localhost:7860",
  "/sessions": "http://localhost:7860",
};

export default {
  server: { port: 5173, host: true, allowedHosts: true, proxy },
  preview: { port: 5173, host: true, allowedHosts: true, proxy },
};