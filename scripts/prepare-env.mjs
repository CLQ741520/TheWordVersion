// 准备安装包内的环境变量文件。
// 默认：若项目根目录存在 .env，则复制到 build/env/.env，随安装包放入 resources/env。
// 公开构建：node scripts/prepare-env.mjs --public —— 不携带任何 .env，避免把
// 百度 OCR / 数据库密钥打进公开下载的安装包；用户可在应用数据目录自行放置 .env。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const source = path.join(root, '.env');
const targetDir = path.join(root, 'build', 'env');
const isPublic = process.argv.includes('--public') || process.env.ASYWL_PUBLIC_BUILD === '1';

fs.rmSync(targetDir, { recursive: true, force: true });
fs.mkdirSync(targetDir, { recursive: true });

if (isPublic) {
  console.log('公开构建：已跳过 .env，安装包不会携带 OCR / 数据库密钥');
} else if (fs.existsSync(source)) {
  fs.copyFileSync(source, path.join(targetDir, '.env'));
  console.log('已将 .env 打包进安装包资源（build/env/.env）');
} else {
  console.log('未找到 .env，安装包将不包含 OCR 密钥；用户可在应用数据目录自行放置 .env');
}
