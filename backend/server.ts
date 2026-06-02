import express from 'express';
import cors from 'cors';
import { createProxyMiddleware } from 'http-proxy-middleware';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 9901;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:9902';
const PROJECT_DIR = '/home/chimin/works/kaki-finder';

app.use(cors());
app.use(express.json());

app.get('/_sra/_api/scripts', (_req, res) => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'package.json'), 'utf-8'));
  res.json(pkg.scripts);
});

if (process.env.NODE_ENV === 'production') {
  const frontendDist = path.join(__dirname, '../../frontend/dist');
  app.use('/_sra', express.static(frontendDist));
  app.get('/_sra/*splat', (_req, res) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  });

  app.get('/', (req, res) => {
    if (req.accepts('html')) {
      return res.redirect(302, '/_sra/');
    }
    res.json({ message: 'API is running' });
  });
} else {
  app.use('/_sra', createProxyMiddleware({
    target: FRONTEND_URL,
    changeOrigin: true,
    ws: true,
    pathRewrite: { '^/': '/_sra/' }
  }));
}

app.get('/', (req, res) => {
  if (req.accepts('html')) {
    return res.redirect(302, '/_sra/');
  }
  res.json({ message: 'API is running' });
});

const HOST = process.env.HOST || '0.0.0.0';

app.listen(PORT, HOST, () => {
  console.log(`Server started on ${HOST}:${PORT}`);
});
