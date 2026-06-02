import express from 'express';
import cors from 'cors';
import { createProxyMiddleware } from 'http-proxy-middleware';
import path from 'path';

const app = express();
const PORT = process.env.PORT || 3000;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

app.use(cors());
app.use(express.json());

app.use('/_sra', createProxyMiddleware({
  target: FRONTEND_URL,
  changeOrigin: true,
  ws: true,
  pathRewrite: {
    '^/_sra': ''
  }
}));

app.get('/_sra/_api', (_req, res) => {
  res.json({ message: 'API is running' });
});

if (process.env.NODE_ENV === 'production') {
  const frontendDist = path.join(__dirname, '../../frontend/dist');
  app.use('/_sra', express.static(frontendDist));
}

app.listen(PORT, () => {
  console.log(`Server started on port ${PORT}`);
});
