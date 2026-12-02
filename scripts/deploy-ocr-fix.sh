#!/bin/bash
set -e
SERVER="root@8.134.124.64"
REMOTE_DIR="/data/the-word"
LOCAL="D:/Test/Person/Word-app"
TS=$(date +%Y%m%d-%H%M%S)

echo "[1/5] 备份线上数据库与 server.ts（$TS）..."
ssh -o StrictHostKeyChecking=no "$SERVER" "set -e
  cp -a $REMOTE_DIR/data/word_app.db $REMOTE_DIR/data/word_app.db.bak-$TS
  cp -a $REMOTE_DIR/server/server.ts $REMOTE_DIR/server/server.ts.bak-$TS"

echo "[2/5] 上传 server.ts..."
scp -o StrictHostKeyChecking=no "$LOCAL/server/server.ts" "$SERVER:$REMOTE_DIR/server/server.ts"

echo "[3/5] 重启 PM2..."
ssh -o StrictHostKeyChecking=no "$SERVER" "cd $REMOTE_DIR && pm2 restart the-word --update-env && pm2 save"

echo "[4/5] 验证基础接口..."
sleep 5
curl -s -o /dev/null -w "  health=%{http_code}\n" --max-time 20 http://8.134.124.64:3001/api/health
curl -s -o /dev/null -w "  root=%{http_code}\n" --max-time 20 http://8.134.124.64:3001/

echo "[5/5] 验证 OCR..."
node -e 'const fs=require("fs");fs.writeFileSync("/tmp/ocr-small.json",JSON.stringify({imageBase64:fs.readFileSync("D:/Test/Person/Word-app/build/icon.png").toString("base64")}))'
echo "  -- 小图（861KB）:"
curl -s --max-time 60 -X POST http://8.134.124.64:3001/api/ocr -H 'Content-Type: application/json' --data-binary @/tmp/ocr-small.json | head -c 400
echo ""
node -e 'const fs=require("fs");fs.writeFileSync("/tmp/ocr-big.json",JSON.stringify({imageBase64:"A".repeat(4.3*1024*1024)}))'
echo "  -- 超限图（4.3MB base64）:"
curl -s --max-time 60 -X POST http://8.134.124.64:3001/api/ocr -H 'Content-Type: application/json' --data-binary @/tmp/ocr-big.json | head -c 400
echo ""
echo "  -- PM2 最近日志:"
ssh -o StrictHostKeyChecking=no "$SERVER" "pm2 logs the-word --lines 20 --nostream 2>/dev/null | tail -30"
